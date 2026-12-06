import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import * as XLSX from 'xlsx';
import type { StudentLoginActivitySessionDto } from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ForbiddenError } from '../../utils/errors';

/** Credible active interval cap (seconds) so idle open tabs do not inflate usage duration. */
const MAX_ACTIVE_HEARTBEAT_GAP_SECONDS = 120;
const RETENTION_HOURS = 48;

export async function purgeExpiredStudentLoginActivity(): Promise<{
  deletedEvents: number;
  deletedSessions: number;
}> {
  const pool = getPool();
  const evRes = await executeStatement(
    pool,
    'DELETE FROM student_activity_events WHERE occurred_at < DATE_SUB(NOW(), INTERVAL ? HOUR)',
    [RETENTION_HOURS],
  );
  const sesRes = await executeStatement(
    pool,
    'DELETE FROM student_login_sessions WHERE login_at < DATE_SUB(NOW(), INTERVAL ? HOUR) AND last_activity_at < DATE_SUB(NOW(), INTERVAL ? HOUR)',
    [RETENTION_HOURS, RETENTION_HOURS],
  );
  return {
    deletedEvents: evRes.affectedRows,
    deletedSessions: sesRes.affectedRows,
  };
}

export async function recordStudentLoginSessionInTx(
  conn: PoolConnection,
  params: {
    userId: number;
    studentId: number;
    ipAddress: string | null;
  },
): Promise<number> {
  const metaRows = await queryRows<
    RowDataPacket & { department_id: number; batch_id: number | null }
  >(
    conn,
    `SELECT s.department_id, sba.batch_id
     FROM students s
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE s.id = ? LIMIT 1`,
    [params.studentId],
  );
  const deptId = Number(metaRows[0]?.department_id ?? 1);
  const batchId = metaRows[0]?.batch_id ? Number(metaRows[0].batch_id) : null;

  // Mark prior unclosed sessions as disconnected at their last activity timestamp
  await executeStatement(
    conn,
    `UPDATE student_login_sessions
     SET is_active = 0,
         logout_at = COALESCE(logout_at, last_activity_at),
         close_reason = COALESCE(close_reason, 'DISCONNECTED')
     WHERE student_id = ? AND is_active = 1`,
    [params.studentId],
  );

  const sesRes = await executeStatement(
    conn,
    `INSERT INTO student_login_sessions
      (student_id, user_id, batch_id, department_id, login_at, last_activity_at, active_seconds, is_active, ip_address)
     VALUES (?, ?, ?, ?, NOW(), NOW(), 0, 1, ?)`,
    [params.studentId, params.userId, batchId, deptId, params.ipAddress],
  );
  const sessionId = Number(sesRes.insertId);

  await executeStatement(
    conn,
    `INSERT INTO student_activity_events
      (session_id, student_id, user_id, event_type, page_path, details)
     VALUES (?, ?, ?, 'LOGIN', '/login', 'Student signed in')`,
    [sessionId, params.studentId, params.userId],
  );

  return sessionId;
}

export async function closeStudentSessionOnLogout(
  userId: number,
  reason: 'LOGOUT' | 'DISCONNECTED' = 'LOGOUT',
): Promise<void> {
  const pool = getPool();
  const rows = await queryRows<
    RowDataPacket & { id: number; student_id: number; elapsed_sec: number }
  >(
    pool,
    `SELECT id, student_id, TIMESTAMPDIFF(SECOND, last_activity_at, NOW()) AS elapsed_sec
     FROM student_login_sessions
     WHERE user_id = ? AND is_active = 1
     ORDER BY id DESC LIMIT 1`,
    [userId],
  );
  const active = rows[0];
  if (!active) return;

  const extra = Math.min(
    MAX_ACTIVE_HEARTBEAT_GAP_SECONDS,
    Math.max(0, Number(active.elapsed_sec ?? 0)),
  );
  await executeStatement(
    pool,
    `UPDATE student_login_sessions
     SET active_seconds = active_seconds + ?,
         last_activity_at = NOW(),
         logout_at = NOW(),
         is_active = 0,
         close_reason = ?
     WHERE id = ?`,
    [extra, reason, active.id],
  );
  await executeStatement(
    pool,
    `INSERT INTO student_activity_events
      (session_id, student_id, user_id, event_type, page_path, details)
     VALUES (?, ?, ?, ?, '/logout', ?)`,
    [
      active.id,
      active.student_id,
      userId,
      reason === 'LOGOUT' ? 'LOGOUT' : 'DISCONNECTED',
      reason === 'LOGOUT' ? 'Explicit logout' : 'Session closed / network disconnect',
    ],
  );
}

export async function recordStudentHeartbeat(
  user: RequestUser,
  body: { pagePath: string; eventType?: string; details?: string | null; isClosing?: boolean },
): Promise<{ sessionId: number; activeSeconds: number }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required for student activity tracking');
  }
  const studentId = user.studentId;

  return withTransaction(async (conn) => {
    const rows = await queryRows<
      RowDataPacket & { id: number; active_seconds: number; elapsed_sec: number }
    >(
      conn,
      `SELECT id, active_seconds, TIMESTAMPDIFF(SECOND, last_activity_at, NOW()) AS elapsed_sec
       FROM student_login_sessions
       WHERE student_id = ? AND is_active = 1
       ORDER BY id DESC LIMIT 1
       FOR UPDATE`,
      [studentId],
    );

    let sessionId: number;
    let totalActiveSeconds: number;

    const current = rows[0];
    if (!current || Number(current.elapsed_sec ?? 0) > 600) {
      // Stale open session (>10m silence -> close cleanly at last activity instead of counting idle time)
      if (current) {
        await executeStatement(
          conn,
          `UPDATE student_login_sessions
           SET is_active = 0, logout_at = last_activity_at, close_reason = 'IDLE_TIMEOUT'
           WHERE id = ?`,
          [current.id],
        );
      }
      if (body.isClosing && current) {
        return { sessionId: Number(current.id), activeSeconds: Number(current.active_seconds) };
      }
      const meta = await queryRows<RowDataPacket & { department_id: number; batch_id: number | null }>(
        conn,
        `SELECT s.department_id, sba.batch_id
         FROM students s
         LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
         WHERE s.id = ? LIMIT 1`,
        [studentId],
      );
      const res = await executeStatement(
        conn,
        `INSERT INTO student_login_sessions
          (student_id, user_id, batch_id, department_id, login_at, last_activity_at, active_seconds, is_active)
         VALUES (?, ?, ?, ?, NOW(), NOW(), 0, 1)`,
        [studentId, user.id, meta[0]?.batch_id ?? null, Number(meta[0]?.department_id ?? 1)],
      );
      sessionId = Number(res.insertId);
      totalActiveSeconds = 0;
    } else {
      sessionId = Number(current.id);
      const delta = Math.min(
        MAX_ACTIVE_HEARTBEAT_GAP_SECONDS,
        Math.max(0, Number(current.elapsed_sec ?? 0)),
      );
      totalActiveSeconds = Number(current.active_seconds) + delta;

      if (body.isClosing) {
        await executeStatement(
          conn,
          `UPDATE student_login_sessions
           SET active_seconds = ?, last_activity_at = NOW(), logout_at = NOW(), is_active = 0, close_reason = 'DISCONNECTED'
           WHERE id = ?`,
          [totalActiveSeconds, sessionId],
        );
      } else {
        await executeStatement(
          conn,
          `UPDATE student_login_sessions
           SET active_seconds = ?, last_activity_at = NOW()
           WHERE id = ?`,
          [totalActiveSeconds, sessionId],
        );
      }
    }

    const evType = body.eventType || (body.isClosing ? 'DISCONNECTED' : 'PAGE_ACTIVITY');
    await executeStatement(
      conn,
      `INSERT INTO student_activity_events
        (session_id, student_id, user_id, event_type, page_path, details)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [sessionId, studentId, user.id, evType.slice(0, 48), body.pagePath.slice(0, 140), body.details ?? null],
    );

    return { sessionId, activeSeconds: totalActiveSeconds };
  });
}

function formatDurationHuman(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

export async function listAdminStudentLoginActivity(filters: {
  batchId?: number;
  departmentId?: number;
  search?: string;
  date?: string;
}): Promise<{ sessions: StudentLoginActivitySessionDto[]; retentionHours: number }> {
  // Always enforce 48-hour cleanup before returning Admin login activity
  await purgeExpiredStudentLoginActivity();

  const pool = getPool();
  const conditions = [
    'sls.login_at >= DATE_SUB(NOW(), INTERVAL ? HOUR)',
    'u.deleted_at IS NULL',
    's.deleted_at IS NULL',
  ];
  const values: unknown[] = [RETENTION_HOURS];

  if (filters.batchId) {
    conditions.push('sls.batch_id = ?');
    values.push(filters.batchId);
  }
  if (filters.departmentId) {
    conditions.push('sls.department_id = ?');
    values.push(filters.departmentId);
  }
  if (filters.date && /^\d{4}-\d{2}-\d{2}$/.test(filters.date)) {
    conditions.push('DATE(sls.login_at) = ?');
    values.push(filters.date);
  }
  if (filters.search && filters.search.trim()) {
    const like = `%${filters.search.trim()}%`;
    conditions.push('(s.roll_number LIKE ? OR u.full_name LIKE ? OR u.email LIKE ?)');
    values.push(like, like, like);
  }

  const sessionRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT sls.*,
            s.roll_number,
            u.full_name AS student_name,
            u.email,
            d.code AS department_code,
            b.name AS batch_name
     FROM student_login_sessions sls
     INNER JOIN students s ON s.id = sls.student_id
     INNER JOIN users u ON u.id = sls.user_id
     INNER JOIN departments d ON d.id = sls.department_id
     LEFT JOIN batches b ON b.id = sls.batch_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY sls.login_at DESC, sls.id DESC
     LIMIT 300`,
    values,
  );

  if (sessionRows.length === 0) {
    return { sessions: [], retentionHours: RETENTION_HOURS };
  }

  const sessionIds = sessionRows.map((r) => Number(r.id));
  const ph = sessionIds.map(() => '?').join(',');
  const eventRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT * FROM student_activity_events
     WHERE session_id IN (${ph}) AND occurred_at >= DATE_SUB(NOW(), INTERVAL ? HOUR)
     ORDER BY occurred_at ASC, id ASC`,
    [...sessionIds, RETENTION_HOURS],
  );

  const eventsBySession = new Map<number, StudentLoginActivitySessionDto['events']>();
  const pagesBySession = new Map<number, Set<string>>();
  for (const ev of eventRows) {
    const sid = Number(ev.session_id);
    const list = eventsBySession.get(sid) ?? [];
    list.push({
      id: Number(ev.id),
      eventType: String(ev.event_type),
      pagePath: String(ev.page_path),
      details: ev.details ? String(ev.details) : null,
      occurredAt: new Date(ev.occurred_at as Date).toISOString(),
    });
    eventsBySession.set(sid, list);

    if (!pagesBySession.has(sid)) pagesBySession.set(sid, new Set());
    pagesBySession.get(sid)!.add(String(ev.page_path));
  }

  // Compute daily totals across multiple sessions for the same student on the same date
  const dailyDurationMap = new Map<string, number>();
  const dailyCountMap = new Map<string, number>();
  for (const r of sessionRows) {
    const dStr = new Date(r.login_at as Date).toISOString().slice(0, 10);
    const key = `${r.student_id}::${dStr}`;
    dailyDurationMap.set(key, (dailyDurationMap.get(key) ?? 0) + Number(r.active_seconds ?? 0));
    dailyCountMap.set(key, (dailyCountMap.get(key) ?? 0) + 1);
  }

  const sessions: StudentLoginActivitySessionDto[] = sessionRows.map((r) => {
    const loginDt = new Date(r.login_at as Date);
    const dateKey = loginDt.toISOString().slice(0, 10);
    const key = `${r.student_id}::${dateKey}`;
    const sid = Number(r.id);

    return {
      sessionId: sid,
      studentId: Number(r.student_id),
      rollNumber: String(r.roll_number),
      studentName: String(r.student_name),
      email: String(r.email),
      departmentCode: String(r.department_code),
      batchName: r.batch_name ? String(r.batch_name) : null,
      loginDate: dateKey,
      loginTime: loginDt.toISOString(),
      logoutTime: r.logout_at ? new Date(r.logout_at as Date).toISOString() : null,
      sessionDurationSeconds: Number(r.active_seconds ?? 0),
      dailyUsageSeconds: dailyDurationMap.get(key) ?? Number(r.active_seconds ?? 0),
      sessionsCountForDay: dailyCountMap.get(key) ?? 1,
      lastActivityTime: new Date(r.last_activity_at as Date).toISOString(),
      isActive: Boolean(r.is_active),
      closeReason: r.close_reason ? String(r.close_reason) : null,
      pagesAccessed: Array.from(pagesBySession.get(sid) ?? []),
      events: eventsBySession.get(sid) ?? [],
    };
  });

  return { sessions, retentionHours: RETENTION_HOURS };
}

export async function exportAdminLoginActivityExcelBuffer(filters: {
  batchId?: number;
  departmentId?: number;
  search?: string;
  date?: string;
}): Promise<Buffer> {
  const { sessions } = await listAdminStudentLoginActivity(filters);

  const sheetRows = sessions.map((s) => ({
    'Student ID': s.rollNumber,
    'Student Name': s.studentName,
    Email: s.email,
    Department: s.departmentCode,
    Batch: s.batchName ?? 'Unassigned',
    'Login Date': s.loginDate,
    'Login Time': new Date(s.loginTime).toLocaleTimeString(),
    'Logout Time': s.logoutTime ? new Date(s.logoutTime).toLocaleTimeString() : 'Active / Disconnected',
    'Session Duration': formatDurationHuman(s.sessionDurationSeconds),
    'Daily Usage Duration': formatDurationHuman(s.dailyUsageSeconds),
    'Last Activity Time': new Date(s.lastActivityTime).toLocaleString(),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    sheetRows.length > 0
      ? sheetRows
      : [
          {
            'Student ID': '',
            'Student Name': 'No login activity within last 48 hours',
            Email: '',
            Department: '',
            Batch: '',
            'Login Date': '',
            'Login Time': '',
            'Logout Time': '',
            'Session Duration': '',
            'Daily Usage Duration': '',
            'Last Activity Time': '',
          },
        ],
  );
  XLSX.utils.book_append_sheet(wb, ws, 'Student Login Activity (48h)');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
