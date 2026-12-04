import { RowDataPacket } from 'mysql2/promise';
import type {
  HolidayConfigDto,
  LearningActivityDto,
  ScheduleChangeHistoryDto,
  TimetableEntryDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { NotFoundError, VersionConflictError } from '../../utils/errors';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';
import { sendBatchNotification } from '../notifications/notifications.service';

interface HolidayRow extends RowDataPacket {
  id: number;
  batch_id: number;
  calendar_date: Date | string;
  is_holiday: number;
  label: string;
  created_at: Date;
}

interface TimetableRow extends RowDataPacket {
  id: number;
  batch_id: number;
  academic_day_number: number;
  scheduled_date: Date | string;
  title: string;
  notes: string | null;
  is_locked: number;
  version: number;
  updated_at: Date;
}

interface ActivityRow extends RowDataPacket {
  id: number;
  timetable_entry_id: number;
  title: string;
  description: string;
  activity_type: 'CONCEPT' | 'CODING_PRACTICE' | 'ASSESSMENT' | 'WORKSHOP';
  topic_name: string | null;
  duration_minutes: number;
  completed_by_me?: number;
}

interface ScheduleHistoryRow extends RowDataPacket {
  id: number;
  timetable_entry_id: number;
  batch_id: number;
  batch_name: string;
  academic_day_number: number;
  old_payload: string | Record<string, unknown>;
  new_payload: string | Record<string, unknown>;
  changed_by_id: number;
  changed_by_name: string;
  reason: string;
  created_at: Date;
}

function formatDateOnly(val: Date | string): string {
  return val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
}

export async function listBatchHolidays(user: RequestUser, batchId: number): Promise<HolidayConfigDto[]> {
  assertBatchScope(user, batchId);
  const pool = getPool();
  const rows = await queryRows<HolidayRow>(
    pool,
    'SELECT id, batch_id, calendar_date, is_holiday, label, created_at FROM batch_holidays WHERE batch_id = ? ORDER BY calendar_date ASC',
    [batchId],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    batchId: Number(r.batch_id),
    calendarDate: formatDateOnly(r.calendar_date),
    isHoliday: Boolean(r.is_holiday),
    label: r.label,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}

export async function upsertBatchHoliday(
  actor: RequestUser,
  batchId: number,
  body: { calendarDate: string; isHoliday: boolean; label: string },
  ipAddress: string | null,
): Promise<HolidayConfigDto> {
  assertBatchScope(actor, batchId);

  return withTransaction(async (conn) => {
    await executeStatement(
      conn,
      `INSERT INTO batch_holidays (batch_id, calendar_date, is_holiday, label, updated_by)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE is_holiday = VALUES(is_holiday), label = VALUES(label), updated_by = VALUES(updated_by)`,
      [batchId, body.calendarDate, body.isHoliday ? 1 : 0, body.label, actor.id],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_CALENDAR_UPDATED',
      entityType: 'BATCH_HOLIDAY',
      entityId: `${batchId}:${body.calendarDate}`,
      details: body,
      ipAddress,
    });

    const rows = await queryRows<HolidayRow>(
      conn,
      'SELECT * FROM batch_holidays WHERE batch_id = ? AND calendar_date = ?',
      [batchId, body.calendarDate],
    );
    const r = rows[0]!;
    return {
      id: Number(r.id),
      batchId: Number(r.batch_id),
      calendarDate: formatDateOnly(r.calendar_date),
      isHoliday: Boolean(r.is_holiday),
      label: r.label,
      createdAt: new Date(r.created_at).toISOString(),
    };
  });
}

export async function getBatchTimetable(
  batchId: number,
  studentId?: number | null,
): Promise<TimetableEntryDto[]> {
  const pool = getPool();
  const batchRows = await queryRows<
    RowDataPacket & { current_academic_day: number; allow_future_tasks: number }
  >(
    pool,
    'SELECT current_academic_day, allow_future_tasks FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [batchId],
  );
  const currentAcademicDay = Number(batchRows[0]?.current_academic_day ?? 1);
  const allowFutureTasks = Boolean(batchRows[0]?.allow_future_tasks);

  const entries = await queryRows<TimetableRow>(
    pool,
    `SELECT id, batch_id, academic_day_number, scheduled_date, title, notes, is_locked, version, updated_at
     FROM timetable_entries
     WHERE batch_id = ? AND deleted_at IS NULL
     ORDER BY academic_day_number ASC, id ASC`,
    [batchId],
  );

  if (entries.length === 0) return [];

  const visibleEntries =
    studentId && !allowFutureTasks
      ? entries.filter((e) => Number(e.academic_day_number) <= currentAcademicDay)
      : entries;

  if (visibleEntries.length === 0) return [];

  const entryIds = visibleEntries.map((e) => Number(e.id));
  const placeholders = entryIds.map(() => '?').join(',');

  const activities = await queryRows<ActivityRow>(
    pool,
    `SELECT la.id, la.timetable_entry_id, la.title, la.description, la.activity_type,
            t.name AS topic_name, la.duration_minutes,
            ${studentId ? 'IF(sap.id IS NOT NULL, 1, 0)' : '0'} AS completed_by_me
     FROM learning_activities la
     LEFT JOIN topics t ON t.id = la.topic_id
     ${studentId ? 'LEFT JOIN student_activity_progress sap ON sap.activity_id = la.id AND sap.student_id = ?' : ''}
     WHERE la.timetable_entry_id IN (${placeholders}) AND la.deleted_at IS NULL
     ORDER BY la.id ASC`,
    studentId ? [studentId, ...entryIds] : entryIds,
  );

  const actMap = new Map<number, LearningActivityDto[]>();
  for (const act of activities) {
    const list = actMap.get(Number(act.timetable_entry_id)) ?? [];
    list.push({
      id: Number(act.id),
      timetableEntryId: Number(act.timetable_entry_id),
      title: act.title,
      description: act.description,
      activityType: act.activity_type,
      topicName: act.topic_name,
      durationMinutes: Number(act.duration_minutes),
      completedByMe: Boolean(act.completed_by_me),
    });
    actMap.set(Number(act.timetable_entry_id), list);
  }

  return visibleEntries.map((e) => {
    const schedStr = formatDateOnly(e.scheduled_date);
    const isFutureDay = Number(e.academic_day_number) > currentAcademicDay;
    const effectiveLocked = studentId
      ? !allowFutureTasks && (Boolean(e.is_locked) || isFutureDay)
      : Boolean(e.is_locked);
    return {
      id: Number(e.id),
      batchId: Number(e.batch_id),
      academicDayNumber: Number(e.academic_day_number),
      scheduledDate: schedStr,
      title: e.title,
      notes: e.notes,
      isLocked: effectiveLocked,
      version: Number(e.version),
      activities: studentId && effectiveLocked ? [] : (actMap.get(Number(e.id)) ?? []),
      updatedAt: new Date(e.updated_at).toISOString(),
    };
  });
}

export async function createTimetableEntry(
  actor: RequestUser,
  body: {
    batchId: number;
    academicDayNumber: number;
    scheduledDate: string;
    title: string;
    notes?: string | null;
    isLocked: boolean;
  },
  ipAddress: string | null,
): Promise<TimetableEntryDto> {
  assertBatchScope(actor, body.batchId);

  return withTransaction(async (conn) => {
    const res = await executeStatement(
      conn,
      `INSERT INTO timetable_entries (batch_id, academic_day_number, scheduled_date, title, notes, is_locked)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        body.batchId,
        body.academicDayNumber,
        body.scheduledDate,
        body.title,
        body.notes ?? null,
        body.isLocked ? 1 : 0,
      ],
    );
    const id = Number(res.insertId);
    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'TIMETABLE_ENTRY_CREATED',
      entityType: 'TIMETABLE_ENTRY',
      entityId: id,
      details: body,
      ipAddress,
    });

    const rows = await queryRows<TimetableRow>(
      conn,
      'SELECT * FROM timetable_entries WHERE id = ?',
      [id],
    );
    const r = rows[0]!;
    return {
      id: Number(r.id),
      batchId: Number(r.batch_id),
      academicDayNumber: Number(r.academic_day_number),
      scheduledDate: formatDateOnly(r.scheduled_date),
      title: r.title,
      notes: r.notes,
      isLocked: Boolean(r.is_locked),
      version: Number(r.version),
      activities: [],
      updatedAt: new Date(r.updated_at).toISOString(),
    };
  });
}

export async function updateTimetableEntryWithHistory(
  actor: RequestUser,
  entryId: number,
  body: {
    scheduledDate?: string;
    title?: string;
    notes?: string | null;
    isLocked?: boolean;
    reason: string;
    version: number;
  },
  ipAddress: string | null,
): Promise<TimetableEntryDto> {
  return withTransaction(async (conn) => {
    const rows = await queryRows<TimetableRow>(
      conn,
      'SELECT * FROM timetable_entries WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [entryId],
    );
    const existing = rows[0];
    if (!existing) {
      throw new NotFoundError('Timetable entry not found');
    }

    assertBatchScope(actor, Number(existing.batch_id));

    const oldPayload = {
      scheduledDate: formatDateOnly(existing.scheduled_date),
      title: existing.title,
      notes: existing.notes,
      isLocked: Boolean(existing.is_locked),
    };

    const nextScheduledDate = body.scheduledDate ?? oldPayload.scheduledDate;
    const nextTitle = body.title ?? oldPayload.title;
    const nextNotes = body.notes === undefined ? oldPayload.notes : body.notes;
    const nextLocked = body.isLocked === undefined ? oldPayload.isLocked : body.isLocked;

    const updateRes = await executeStatement(
      conn,
      `UPDATE timetable_entries
       SET scheduled_date = ?, title = ?, notes = ?, is_locked = ?, version = version + 1
       WHERE id = ? AND version = ?`,
      [nextScheduledDate, nextTitle, nextNotes, nextLocked ? 1 : 0, entryId, body.version],
    );
    if (updateRes.affectedRows === 0) {
      throw new VersionConflictError('Timetable entry was modified concurrently');
    }

    const newPayload = {
      scheduledDate: nextScheduledDate,
      title: nextTitle,
      notes: nextNotes,
      isLocked: nextLocked,
    };

    await executeStatement(
      conn,
      `INSERT INTO schedule_change_history
        (timetable_entry_id, batch_id, academic_day_number, old_payload, new_payload, changed_by_id, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        entryId,
        existing.batch_id,
        existing.academic_day_number,
        JSON.stringify(oldPayload),
        JSON.stringify(newPayload),
        actor.id,
        body.reason,
      ],
    );

    await sendBatchNotification(conn, {
      batchId: Number(existing.batch_id),
      title: `Schedule Updated: Day ${existing.academic_day_number}`,
      message: `${nextTitle} (${nextScheduledDate}) updated. Reason: ${body.reason}`,
      category: 'SCHEDULE_CHANGE',
      createdById: actor.id,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'TIMETABLE_UPDATED',
      entityType: 'TIMETABLE_ENTRY',
      entityId: entryId,
      details: { oldPayload, newPayload, reason: body.reason },
      ipAddress,
    });

    const updatedRows = await queryRows<TimetableRow>(
      conn,
      'SELECT * FROM timetable_entries WHERE id = ?',
      [entryId],
    );
    const updated = updatedRows[0]!;
    return {
      id: Number(updated.id),
      batchId: Number(updated.batch_id),
      academicDayNumber: Number(updated.academic_day_number),
      scheduledDate: formatDateOnly(updated.scheduled_date),
      title: updated.title,
      notes: updated.notes,
      isLocked: Boolean(updated.is_locked),
      version: Number(updated.version),
      activities: [],
      updatedAt: new Date(updated.updated_at).toISOString(),
    };
  });
}

export async function createLearningActivity(
  actor: RequestUser,
  body: {
    timetableEntryId: number;
    title: string;
    description: string;
    activityType: string;
    topicId?: number | null;
    durationMinutes: number;
  },
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const entryRows = await queryRows<TimetableRow>(
      conn,
      'SELECT id, batch_id, scheduled_date FROM timetable_entries WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [body.timetableEntryId],
    );
    const entry = entryRows[0];
    if (!entry) {
      throw new NotFoundError('Timetable entry not found');
    }
    assertBatchScope(actor, Number(entry.batch_id));

    const res = await executeStatement(
      conn,
      `INSERT INTO learning_activities
        (timetable_entry_id, batch_id, scheduled_date, topic_id, title, description, activity_type, duration_minutes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.timetableEntryId,
        entry.batch_id,
        formatDateOnly(entry.scheduled_date),
        body.topicId ?? null,
        body.title,
        body.description,
        body.activityType,
        body.durationMinutes,
      ],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'LEARNING_ACTIVITY_CREATED',
      entityType: 'LEARNING_ACTIVITY',
      entityId: Number(res.insertId),
      details: body,
      ipAddress,
    });

    return { id: Number(res.insertId), ...body };
  });
}

export async function listScheduleHistory(user: RequestUser, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { createdAt: 'sch.created_at', id: 'sch.id' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['1=1'];
  const values: unknown[] = [];

  if (user.role === 'COORDINATOR') {
    if (user.assignedBatchIds.length === 0) {
      return { data: [], pagination: buildPaginationMeta(params.page, params.limit, 0) };
    }
    const placeholders = user.assignedBatchIds.map(() => '?').join(',');
    conditions.push(`sch.batch_id IN (${placeholders})`);
    values.push(...user.assignedBatchIds);
  }
  if (params.batchId) {
    assertBatchScope(user, params.batchId);
    conditions.push('sch.batch_id = ?');
    values.push(params.batchId);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM schedule_change_history sch WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<ScheduleHistoryRow>(
    pool,
    `SELECT sch.id, sch.timetable_entry_id, sch.batch_id, b.name AS batch_name,
            sch.academic_day_number, sch.old_payload, sch.new_payload,
            sch.changed_by_id, u.full_name AS changed_by_name, sch.reason, sch.created_at
     FROM schedule_change_history sch
     INNER JOIN batches b ON b.id = sch.batch_id
     INNER JOIN users u ON u.id = sch.changed_by_id
     WHERE ${where}
     ORDER BY sch.created_at DESC, sch.id DESC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  const data: ScheduleChangeHistoryDto[] = rows.map((r) => ({
    id: Number(r.id),
    timetableEntryId: Number(r.timetable_entry_id),
    batchId: Number(r.batch_id),
    batchName: r.batch_name,
    academicDayNumber: Number(r.academic_day_number),
    oldPayload:
      typeof r.old_payload === 'string'
        ? (JSON.parse(r.old_payload) as Record<string, unknown>)
        : r.old_payload,
    newPayload:
      typeof r.new_payload === 'string'
        ? (JSON.parse(r.new_payload) as Record<string, unknown>)
        : r.new_payload,
    changedById: Number(r.changed_by_id),
    changedByName: r.changed_by_name,
    reason: r.reason,
    createdAt: new Date(r.created_at).toISOString(),
  }));

  return { data, pagination: buildPaginationMeta(params.page, params.limit, totalRecords) };
}
