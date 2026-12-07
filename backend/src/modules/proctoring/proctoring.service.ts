import { RowDataPacket } from 'mysql2/promise';
import { ROLES } from '@nec-elite/constants';
import type { ProctoringEventDto, ProctoringSessionDto } from '@nec-elite/shared-types';
import { DbExecutor, executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';

const VIOLATION_FLAG_THRESHOLD = 3;
export const FULLSCREEN_TERMINATION_THRESHOLD = 3;

export async function assertStudentExamNotBlocked(
  executor: DbExecutor,
  studentId: number,
  target: { assessmentId?: number | null; contestId?: number | null },
): Promise<void> {
  if (target.assessmentId) {
    const blockedAttempt = await queryRows<RowDataPacket & { blocked_reason: string | null }>(
      executor,
      `SELECT blocked_reason
       FROM assessment_attempts
       WHERE assessment_id = ? AND student_id = ? AND (is_blocked = 1 OR attempt_status = 'TERMINATED_BLOCKED')
       LIMIT 1`,
      [target.assessmentId, studentId],
    );
    if (blockedAttempt[0]) {
      throw new ForbiddenError(
        blockedAttempt[0].blocked_reason
          ? `Assessment access permanently blocked: ${blockedAttempt[0].blocked_reason}. Contact an Administrator to reset this attempt.`
          : 'Assessment access permanently blocked due to fullscreen policy violations. Contact an Administrator to reset access.',
      );
    }
  }

  const col = target.assessmentId ? 'assessment_id' : 'contest_id';
  const targetId = target.assessmentId ?? target.contestId;
  if (!targetId) return;

  const terminatedRows = await queryRows<RowDataPacket & { terminated_reason: string | null }>(
    executor,
    `SELECT terminated_reason
     FROM proctoring_sessions
     WHERE student_id = ? AND ${col} = ? AND is_terminated = 1 AND reset_at IS NULL
     ORDER BY id DESC LIMIT 1`,
    [studentId, targetId],
  );
  if (terminatedRows[0]) {
    throw new ForbiddenError(
      terminatedRows[0].terminated_reason
        ? `Exam attempt permanently terminated & blocked: ${terminatedRows[0].terminated_reason}. Contact an Administrator to reset access.`
        : 'Exam attempt permanently terminated & blocked due to fullscreen exit policy. Contact an Administrator to reset access.',
    );
  }
}

const EVENT_SEVERITY: Record<string, 'INFO' | 'WARNING' | 'HIGH'> = {
  CAMERA_GRANTED: 'INFO',
  SESSION_ENDED: 'INFO',
  WINDOW_BLUR: 'WARNING',
  TAB_SWITCH: 'WARNING',
  CONTEXT_MENU_ATTEMPT: 'WARNING',
  FULLSCREEN_EXIT: 'WARNING',
  COPY_ATTEMPT: 'HIGH',
  PASTE_ATTEMPT: 'HIGH',
  CUT_ATTEMPT: 'HIGH',
  CAMERA_DENIED: 'HIGH',
  CAMERA_DISCONNECTED: 'HIGH',
};

const VIOLATION_EVENTS = new Set([
  'TAB_SWITCH',
  'WINDOW_BLUR',
  'COPY_ATTEMPT',
  'PASTE_ATTEMPT',
  'CUT_ATTEMPT',
  'CONTEXT_MENU_ATTEMPT',
  'FULLSCREEN_EXIT',
  'CAMERA_DENIED',
  'CAMERA_DISCONNECTED',
]);

export async function startProctoringSession(
  user: RequestUser,
  body: {
    assessmentId?: number | null;
    contestId?: number | null;
    consentAccepted: boolean;
    cameraStatus: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
  },
): Promise<{
  sessionId: number;
  flaggedForReview: boolean;
  fullscreenExitCount: number;
  isTerminated: boolean;
}> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required for proctored sessions');
  }
  const studentId = user.studentId;

  return withTransaction(async (conn) => {
    await assertStudentExamNotBlocked(conn, studentId, {
      assessmentId: body.assessmentId ?? null,
      contestId: body.contestId ?? null,
    });

    // Check if an un-ended session already exists for this exam
    const existingRows = await queryRows<
      RowDataPacket & {
        id: number;
        flagged_for_review: number;
        fullscreen_exit_count: number;
        is_terminated: number;
      }
    >(
      conn,
      `SELECT id, flagged_for_review, fullscreen_exit_count, is_terminated FROM proctoring_sessions
       WHERE student_id = ?
         AND ${body.assessmentId ? 'assessment_id = ?' : 'contest_id = ?'}
         AND ended_at IS NULL AND reset_at IS NULL
       ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [studentId, body.assessmentId ?? body.contestId],
    );

    if (existingRows[0]) {
      const sid = Number(existingRows[0].id);
      await executeStatement(
        conn,
        `UPDATE proctoring_sessions
         SET camera_status = ?, consent_accepted = ?, last_heartbeat_at = NOW()
         WHERE id = ?`,
        [body.cameraStatus, body.consentAccepted ? 1 : 0, sid],
      );
      return {
        sessionId: sid,
        flaggedForReview: Boolean(existingRows[0].flagged_for_review),
        fullscreenExitCount: Number(existingRows[0].fullscreen_exit_count ?? 0),
        isTerminated: Boolean(existingRows[0].is_terminated),
      };
    }

    const res = await executeStatement(
      conn,
      `INSERT INTO proctoring_sessions
        (student_id, user_id, batch_id, assessment_id, contest_id, camera_status, consent_accepted)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        studentId,
        user.id,
        user.batchId ?? null,
        body.assessmentId ?? null,
        body.contestId ?? null,
        body.cameraStatus,
        body.consentAccepted ? 1 : 0,
      ],
    );
    const sessionId = Number(res.insertId);

    const initEvent =
      body.cameraStatus === 'ACTIVE'
        ? 'CAMERA_GRANTED'
        : body.cameraStatus === 'DENIED'
          ? 'CAMERA_DENIED'
          : null;
    if (initEvent) {
      await executeStatement(
        conn,
        `INSERT INTO proctoring_events
          (proctoring_session_id, student_id, assessment_id, contest_id, event_type, severity, details)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          sessionId,
          studentId,
          body.assessmentId ?? null,
          body.contestId ?? null,
          initEvent,
          EVENT_SEVERITY[initEvent],
          body.cameraStatus === 'ACTIVE'
            ? 'Student consented and webcam initialized'
            : 'Camera permission denied or unavailable',
        ],
      );
    }

    return {
      sessionId,
      flaggedForReview: false,
      fullscreenExitCount: 0,
      isTerminated: false,
    };
  });
}

export async function recordProctoringEvent(
  user: RequestUser,
  sessionId: number,
  body: {
    eventType: ProctoringEventDto['eventType'];
    cameraStatus?: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
    details?: string | null;
  },
): Promise<{
  violationCount: number;
  tabSwitchCount: number;
  copyPasteCount: number;
  fullscreenExitCount: number;
  flaggedForReview: boolean;
  isTerminated: boolean;
  terminatedReason: string | null;
  warningMessage: string | null;
}> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }

  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM proctoring_sessions WHERE id = ? FOR UPDATE',
      [sessionId],
    );
    const session = rows[0];
    if (!session) throw new NotFoundError('Proctoring session not found');
    if (Number(session.student_id) !== user.studentId) {
      throw new ForbiddenError('Cannot log events for another student session');
    }

    if (Boolean(session.is_terminated) && !session.reset_at) {
      return {
        violationCount: Number(session.violation_count ?? 0),
        tabSwitchCount: Number(session.tab_switch_count ?? 0),
        copyPasteCount: Number(session.copy_paste_count ?? 0),
        fullscreenExitCount: Number(session.fullscreen_exit_count ?? 0),
        flaggedForReview: true,
        isTerminated: true,
        terminatedReason: session.terminated_reason
          ? String(session.terminated_reason)
          : 'Exceeded maximum fullscreen exit limit (3/3)',
        warningMessage:
          'Attempt permanently terminated after 3 fullscreen exits. Contact an Administrator to reset access.',
      };
    }

    const isViolation = VIOLATION_EVENTS.has(body.eventType);
    const isTabEvent = ['TAB_SWITCH', 'WINDOW_BLUR'].includes(body.eventType);
    const isFullscreenExit = body.eventType === 'FULLSCREEN_EXIT';
    const isCopyEvent = ['COPY_ATTEMPT', 'PASTE_ATTEMPT', 'CUT_ATTEMPT', 'CONTEXT_MENU_ATTEMPT'].includes(
      body.eventType,
    );

    const nextTab = Number(session.tab_switch_count) + (isTabEvent ? 1 : 0);
    const nextCopy = Number(session.copy_paste_count) + (isCopyEvent ? 1 : 0);
    const nextFullscreenExits = Number(session.fullscreen_exit_count ?? 0) + (isFullscreenExit ? 1 : 0);
    const nextViolations = Number(session.violation_count) + (isViolation ? 1 : 0);
    const shouldTerminate = isFullscreenExit && nextFullscreenExits >= FULLSCREEN_TERMINATION_THRESHOLD;
    const nextFlagged =
      shouldTerminate || nextViolations >= VIOLATION_FLAG_THRESHOLD
        ? 1
        : Number(session.flagged_for_review);
    const terminatedReason = shouldTerminate
      ? `Exceeded maximum fullscreen exit limit (${nextFullscreenExits}/${FULLSCREEN_TERMINATION_THRESHOLD})`
      : null;

    await executeStatement(
      conn,
      `UPDATE proctoring_sessions
       SET tab_switch_count = ?,
           copy_paste_count = ?,
           fullscreen_exit_count = ?,
           violation_count = ?,
           flagged_for_review = ?,
           is_terminated = CASE WHEN ? = 1 THEN 1 ELSE is_terminated END,
           terminated_reason = CASE WHEN ? = 1 THEN ? ELSE terminated_reason END,
           terminated_at = CASE WHEN ? = 1 THEN NOW() ELSE terminated_at END,
           ended_at = CASE WHEN ? = 1 THEN NOW() ELSE ended_at END,
           latest_snapshot_base64 = CASE WHEN ? = 1 THEN NULL ELSE latest_snapshot_base64 END,
           camera_status = COALESCE(?, camera_status),
           last_heartbeat_at = NOW()
       WHERE id = ?`,
      [
        nextTab,
        nextCopy,
        nextFullscreenExits,
        nextViolations,
        nextFlagged,
        shouldTerminate ? 1 : 0,
        shouldTerminate ? 1 : 0,
        terminatedReason,
        shouldTerminate ? 1 : 0,
        shouldTerminate ? 1 : 0,
        shouldTerminate ? 1 : 0,
        body.cameraStatus ?? null,
        sessionId,
      ],
    );

    await executeStatement(
      conn,
      `INSERT INTO proctoring_events
        (proctoring_session_id, student_id, assessment_id, contest_id, event_type, severity, details)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        sessionId,
        user.studentId,
        session.assessment_id ?? null,
        session.contest_id ?? null,
        body.eventType,
        shouldTerminate ? 'HIGH' : EVENT_SEVERITY[body.eventType] ?? 'INFO',
        body.details ??
          (isFullscreenExit
            ? `Fullscreen exit #${nextFullscreenExits} of ${FULLSCREEN_TERMINATION_THRESHOLD}`
            : null),
      ],
    );

    if (shouldTerminate && session.assessment_id) {
      await executeStatement(
        conn,
        `INSERT INTO assessment_attempts
          (assessment_id, student_id, mcq_answers_json, coding_answers_json, mcq_score, coding_score, total_score, max_score, percent_score, passed, is_blocked, blocked_reason, blocked_at, attempt_status)
         VALUES (?, ?, '{}', '[]', 0, 0, 0, 100, 0, 0, 1, ?, NOW(), 'TERMINATED_BLOCKED')
         ON DUPLICATE KEY UPDATE
           is_blocked = IF(attempt_status = 'SUBMITTED', is_blocked, 1),
           blocked_reason = IF(attempt_status = 'SUBMITTED', blocked_reason, VALUES(blocked_reason)),
           blocked_at = IF(attempt_status = 'SUBMITTED', blocked_at, NOW()),
           attempt_status = IF(attempt_status = 'SUBMITTED', attempt_status, 'TERMINATED_BLOCKED')`,
        [session.assessment_id, user.studentId, terminatedReason],
      );
    }

    let warningMessage: string | null = null;
    if (isFullscreenExit) {
      if (shouldTerminate) {
        warningMessage = `Attempt terminated (${nextFullscreenExits}/3 fullscreen exits). Access to this exam is now permanently blocked until an Administrator resets it.`;
      } else if (nextFullscreenExits === 2) {
        warningMessage =
          'Final Warning (2 of 3 fullscreen exits): Exiting fullscreen one more time will permanently terminate and block your exam.';
      } else {
        warningMessage = `Warning (${nextFullscreenExits} of 3): Fullscreen mode exited. Return to fullscreen immediately.`;
      }
    } else if (isTabEvent) {
      warningMessage = `Tab/window focus change recorded (${nextTab}). Keep focus inside the exam window.`;
    } else if (isCopyEvent) {
      warningMessage = `Clipboard/context-menu restriction triggered (${nextCopy}). Recorded for invigilator review.`;
    } else if (body.eventType === 'CAMERA_DISCONNECTED' || body.eventType === 'CAMERA_DENIED') {
      warningMessage = 'Webcam connection issue detected and reported to invigilator.';
    }

    return {
      violationCount: nextViolations,
      tabSwitchCount: nextTab,
      copyPasteCount: nextCopy,
      fullscreenExitCount: nextFullscreenExits,
      flaggedForReview: Boolean(nextFlagged),
      isTerminated: shouldTerminate,
      terminatedReason,
      warningMessage,
    };
  });
}

export async function uploadProctoringSnapshot(
  user: RequestUser,
  sessionId: number,
  body: {
    cameraStatus: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
    snapshotBase64?: string | null;
  },
): Promise<{ updated: boolean }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const rows = await queryRows<
    RowDataPacket & { student_id: number; ended_at: Date | null; consent_accepted: number }
  >(
    pool,
    'SELECT student_id, ended_at, consent_accepted FROM proctoring_sessions WHERE id = ? LIMIT 1',
    [sessionId],
  );
  const ses = rows[0];
  if (!ses) throw new NotFoundError('Proctoring session not found');
  if (Number(ses.student_id) !== user.studentId) {
    throw new ForbiddenError('Unauthorized snapshot update');
  }
  if (ses.ended_at !== null) {
    return { updated: false };
  }

  // Only keep the latest live frame while session is active & consented (no archived video)
  const safeSnap =
    ses.consent_accepted && body.cameraStatus === 'ACTIVE' && body.snapshotBase64
      ? body.snapshotBase64
      : null;

  await executeStatement(
    pool,
    `UPDATE proctoring_sessions
     SET camera_status = ?, latest_snapshot_base64 = ?, last_heartbeat_at = NOW()
     WHERE id = ?`,
    [body.cameraStatus, safeSnap, sessionId],
  );
  return { updated: true };
}

export async function endProctoringSession(
  user: RequestUser,
  sessionId: number,
): Promise<{ ended: boolean }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const rows = await queryRows<RowDataPacket & { student_id: number; assessment_id: number | null; contest_id: number | null }>(
    pool,
    'SELECT student_id, assessment_id, contest_id FROM proctoring_sessions WHERE id = ? LIMIT 1',
    [sessionId],
  );
  const ses = rows[0];
  if (!ses) throw new NotFoundError('Proctoring session not found');
  if (Number(ses.student_id) !== user.studentId) {
    throw new ForbiddenError('Unauthorized proctoring session close');
  }

  // Explicitly wipe ephemeral snapshot on end so no camera media is retained post-assessment
  await executeStatement(
    pool,
    `UPDATE proctoring_sessions
     SET ended_at = NOW(), latest_snapshot_base64 = NULL, last_heartbeat_at = NOW()
     WHERE id = ?`,
    [sessionId],
  );
  await executeStatement(
    pool,
    `INSERT INTO proctoring_events
      (proctoring_session_id, student_id, assessment_id, contest_id, event_type, severity, details)
     VALUES (?, ?, ?, ?, 'SESSION_ENDED', 'INFO', 'Proctoring session closed cleanly')`,
    [sessionId, user.studentId, ses.assessment_id ?? null, ses.contest_id ?? null],
  );
  return { ended: true };
}

export async function listInvigilationSessions(
  actor: RequestUser,
  filters: { batchId?: number; activeOnly?: boolean },
): Promise<ProctoringSessionDto[]> {
  if (filters.batchId) {
    assertBatchScope(actor, filters.batchId);
  }
  const pool = getPool();
  const conditions = ['1=1'];
  const values: unknown[] = [];

  if (actor.role === ROLES.COORDINATOR) {
    if (actor.assignedBatchIds.length === 0) return [];
    const ph = actor.assignedBatchIds.map(() => '?').join(',');
    conditions.push(`ps.batch_id IN (${ph})`);
    values.push(...actor.assignedBatchIds);
  }
  if (filters.batchId) {
    conditions.push('ps.batch_id = ?');
    values.push(filters.batchId);
  }
  if (filters.activeOnly) {
    conditions.push('ps.ended_at IS NULL');
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT ps.*,
            s.roll_number,
            u.full_name AS student_name,
            d.code AS department_code,
            b.name AS batch_name,
            COALESCE(a.title, c.title, 'Exam Session') AS exam_title,
            aa.submitted_at AS assess_submitted_at
     FROM proctoring_sessions ps
     INNER JOIN students s ON s.id = ps.student_id
     INNER JOIN users u ON u.id = ps.user_id
     INNER JOIN departments d ON d.id = s.department_id
     LEFT JOIN batches b ON b.id = ps.batch_id
     LEFT JOIN assessments a ON a.id = ps.assessment_id
     LEFT JOIN contests c ON c.id = ps.contest_id
     LEFT JOIN assessment_attempts aa ON aa.assessment_id = ps.assessment_id AND aa.student_id = ps.student_id
     WHERE ${conditions.join(' AND ')}
     ORDER BY ps.ended_at IS NULL DESC, ps.flagged_for_review DESC, ps.last_heartbeat_at DESC
     LIMIT 120`,
    values,
  );

  return rows.map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    rollNumber: String(r.roll_number),
    studentName: String(r.student_name),
    departmentCode: String(r.department_code),
    batchName: r.batch_name ? String(r.batch_name) : null,
    assessmentId: r.assessment_id ? Number(r.assessment_id) : null,
    contestId: r.contest_id ? Number(r.contest_id) : null,
    examTitle: String(r.exam_title),
    examStatus: r.assess_submitted_at
      ? 'SUBMITTED'
      : r.ended_at
        ? 'ENDED'
        : 'IN_PROGRESS',
    cameraStatus: r.camera_status,
    consentAccepted: Boolean(r.consent_accepted),
    latestSnapshotBase64: r.ended_at === null && r.latest_snapshot_base64 ? String(r.latest_snapshot_base64) : null,
    tabSwitchCount: Number(r.tab_switch_count ?? 0),
    copyPasteCount: Number(r.copy_paste_count ?? 0),
    fullscreenExitCount: Number(r.fullscreen_exit_count ?? 0),
    violationCount: Number(r.violation_count ?? 0),
    flaggedForReview: Boolean(r.flagged_for_review),
    isTerminated: Boolean(r.is_terminated),
    terminatedReason: r.terminated_reason ? String(r.terminated_reason) : null,
    terminatedAt: r.terminated_at ? new Date(r.terminated_at as Date).toISOString() : null,
    resetAt: r.reset_at ? new Date(r.reset_at as Date).toISOString() : null,
    resetReason: r.reset_reason ? String(r.reset_reason) : null,
    startedAt: new Date(r.started_at as Date).toISOString(),
    lastHeartbeatAt: new Date(r.last_heartbeat_at as Date).toISOString(),
    endedAt: r.ended_at ? new Date(r.ended_at as Date).toISOString() : null,
    submittedAt: r.assess_submitted_at ? new Date(r.assess_submitted_at as Date).toISOString() : null,
  }));
}

export async function getInvigilationSessionEvents(
  actor: RequestUser,
  sessionId: number,
): Promise<ProctoringEventDto[]> {
  const pool = getPool();
  const sesRows = await queryRows<RowDataPacket & { batch_id: number | null }>(
    pool,
    'SELECT batch_id FROM proctoring_sessions WHERE id = ? LIMIT 1',
    [sessionId],
  );
  if (!sesRows[0]) throw new NotFoundError('Proctoring session not found');
  if (sesRows[0].batch_id) {
    assertBatchScope(actor, Number(sesRows[0].batch_id));
  }

  const evRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT * FROM proctoring_events WHERE proctoring_session_id = ? ORDER BY occurred_at DESC LIMIT 100`,
    [sessionId],
  );
  return evRows.map((e) => ({
    id: Number(e.id),
    proctoringSessionId: Number(e.proctoring_session_id),
    eventType: String(e.event_type),
    severity: e.severity,
    details: e.details ? String(e.details) : null,
    occurredAt: new Date(e.occurred_at as Date).toISOString(),
  }));
}

export async function resetStudentAssessmentAttempt(
  actor: RequestUser,
  assessmentId: number,
  studentId: number,
  reason: string,
  ipAddress: string | null,
): Promise<{ reset: boolean }> {
  return withTransaction(async (conn) => {
    await executeStatement(
      conn,
      `UPDATE proctoring_sessions
       SET reset_by_id = ?, reset_at = NOW(), reset_reason = ?
       WHERE assessment_id = ? AND student_id = ? AND is_terminated = 1 AND reset_at IS NULL`,
      [actor.id, reason, assessmentId, studentId],
    );

    const res = await executeStatement(
      conn,
      `DELETE FROM assessment_attempts
       WHERE assessment_id = ? AND student_id = ? AND (is_blocked = 1 OR attempt_status = 'TERMINATED_BLOCKED')`,
      [assessmentId, studentId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'ASSESSMENT_ATTEMPT_BLOCK_RESET',
      entityType: 'ASSESSMENT_ATTEMPT',
      entityId: `${assessmentId}:${studentId}`,
      details: { assessmentId, studentId, reason, clearedBlockedAttempt: res.affectedRows > 0 },
      ipAddress,
    });

    return { reset: true };
  });
}

export async function resetStudentContestLock(
  actor: RequestUser,
  contestId: number,
  studentId: number,
  reason: string,
  ipAddress: string | null,
): Promise<{ reset: boolean }> {
  return withTransaction(async (conn) => {
    await executeStatement(
      conn,
      `UPDATE proctoring_sessions
       SET reset_by_id = ?, reset_at = NOW(), reset_reason = ?
       WHERE contest_id = ? AND student_id = ? AND is_terminated = 1 AND reset_at IS NULL`,
      [actor.id, reason, contestId, studentId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CONTEST_TERMINATION_LOCK_RESET',
      entityType: 'CONTEST',
      entityId: `${contestId}:${studentId}`,
      details: { contestId, studentId, reason },
      ipAddress,
    });

    return { reset: true };
  });
}
