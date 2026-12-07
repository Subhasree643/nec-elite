import { RowDataPacket } from 'mysql2/promise';
import { CONTEST_STATUS } from '@nec-elite/constants';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { NotFoundError, ValidationError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { sendBatchNotification } from '../notifications/notifications.service';
import { approvePendingStudents } from '../students/students.service';

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function fmtDate(val: Date | string | null): string | null {
  if (!val) return null;
  return val instanceof Date ? val.toISOString().slice(0, 10) : String(val).slice(0, 10);
}

async function logScheduleChangeInTx(
  conn: Parameters<typeof executeStatement>[0],
  params: {
    batchId: number;
    entityKind: 'COLLEGE_ITEM' | 'HOME_TASK' | 'ASSESSMENT' | 'BATCH_SCHEDULE';
    entityId: number;
    academicDayNumber: number | null;
    actionType: string;
    previousValue: Record<string, unknown> | null;
    newValue: Record<string, unknown> | null;
    changedById: number;
    reason: string;
  },
) {
  await executeStatement(
    conn,
    `INSERT INTO schedule_item_change_history
      (batch_id, entity_kind, entity_id, academic_day_number, action_type, previous_value_json, new_value_json, changed_by_id, reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      params.batchId,
      params.entityKind,
      params.entityId,
      params.academicDayNumber,
      params.actionType,
      params.previousValue ? JSON.stringify(params.previousValue) : null,
      params.newValue ? JSON.stringify(params.newValue) : null,
      params.changedById,
      params.reason.slice(0, 300),
    ],
  );
}

async function lookupCalendarDateForDay(
  conn: Parameters<typeof queryRows>[0],
  batchId: number,
  academicDayNumber: number,
): Promise<string> {
  const rows = await queryRows<RowDataPacket & { calendar_date: Date | string }>(
    conn,
    `SELECT calendar_date FROM batch_academic_calendar
     WHERE batch_id = ? AND academic_day_number = ? AND day_type = 'WORKING'
     LIMIT 1`,
    [batchId, academicDayNumber],
  );
  if (!rows[0]) {
    throw new ValidationError(
      `Academic Day ${academicDayNumber} is not mapped as a working day in batch calendar`,
    );
  }
  return fmtDate(rows[0].calendar_date)!;
}

export async function getBatchScheduleOverview(
  actor: RequestUser,
  batchId: number,
  filters: { departmentId?: number; academicDay?: number },
) {
  assertBatchScope(actor, batchId);
  const pool = getPool();

  const batchRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT b.*, d.code AS department_code, d.name AS department_name
     FROM batches b
     LEFT JOIN departments d ON d.id = b.department_id
     WHERE b.id = ? AND b.deleted_at IS NULL
     LIMIT 1`,
    [batchId],
  );
  const bRow = batchRows[0];
  if (!bRow) {
    throw new NotFoundError('Batch not found');
  }

  const deptRows = await queryRows<RowDataPacket & { id: number; code: string; name: string }>(
    pool,
    `SELECT d.id, d.code, d.name
     FROM batch_departments bd
     INNER JOIN departments d ON d.id = bd.department_id AND d.deleted_at IS NULL
     WHERE bd.batch_id = ?
     ORDER BY d.id ASC`,
    [batchId],
  );

  const calendarRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, batch_id, calendar_date, day_type, academic_day_number, week_number, label
     FROM batch_academic_calendar
     WHERE batch_id = ?
     ORDER BY calendar_date ASC`,
    [batchId],
  );

  const collegeConds = ['bcsi.batch_id = ?'];
  const collegeVals: unknown[] = [batchId];
  if (filters.departmentId) {
    collegeConds.push('bcsi.department_id = ?');
    collegeVals.push(filters.departmentId);
  }
  if (filters.academicDay) {
    collegeConds.push('bcsi.academic_day_number = ?');
    collegeVals.push(filters.academicDay);
  }

  const collegeRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT bcsi.*, d.code AS department_code, cc.course_name
     FROM batch_college_schedule_items bcsi
     INNER JOIN departments d ON d.id = bcsi.department_id
     LEFT JOIN curriculum_courses cc ON cc.id = bcsi.course_id
     WHERE ${collegeConds.join(' AND ')}
     ORDER BY bcsi.academic_day_number ASC, bcsi.department_id ASC, bcsi.slot_order ASC`,
    collegeVals,
  );

  const homeConds = ['hsp.batch_id = ?'];
  const homeVals: unknown[] = [batchId];
  if (filters.departmentId) {
    homeConds.push('hsp.department_id = ?');
    homeVals.push(filters.departmentId);
  }
  if (filters.academicDay) {
    homeConds.push('hsp.academic_day_number = ?');
    homeVals.push(filters.academicDay);
  }

  const homePlanRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT hsp.*, d.code AS department_code
     FROM home_study_plans hsp
     INNER JOIN departments d ON d.id = hsp.department_id
     WHERE ${homeConds.join(' AND ')}
     ORDER BY hsp.academic_day_number ASC, hsp.department_id ASC`,
    homeVals,
  );

  const planIds = homePlanRows.map((p) => Number(p.id));
  const homeTasksByPlan = new Map<number, Array<Record<string, unknown>>>();
  if (planIds.length > 0) {
    const ph = planIds.map(() => '?').join(',');
    const tRows = await queryRows<RowDataPacket>(
      pool,
      `SELECT * FROM home_study_tasks WHERE home_study_plan_id IN (${ph}) ORDER BY task_order ASC`,
      planIds,
    );
    for (const t of tRows) {
      const pid = Number(t.home_study_plan_id);
      const list = homeTasksByPlan.get(pid) ?? [];
      list.push({
        id: Number(t.id),
        homeStudyPlanId: pid,
        batchId: Number(t.batch_id),
        departmentId: Number(t.department_id),
        courseId: t.course_id ? Number(t.course_id) : null,
        academicDayNumber: Number(t.academic_day_number),
        taskOrder: Number(t.task_order),
        taskType: String(t.task_type),
        title: String(t.title),
        description: t.description ? String(t.description) : null,
        topicName: String(t.topic_name),
        durationMinutes: Number(t.duration_minutes),
        resources: safeJsonParse(t.resources_json, []),
        sourceTag: String(t.source_tag),
      });
      homeTasksByPlan.set(pid, list);
    }
  }

  const assessmentRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT a.*, d.code AS department_code
     FROM assessments a
     LEFT JOIN departments d ON d.id = a.department_id
     WHERE a.batch_id = ?
     ORDER BY a.academic_day_number ASC, a.id ASC`,
    [batchId],
  );

  const contestRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT c.*, b.name AS batch_name,
            COUNT(cq.id) AS question_count,
            SUM(CASE WHEN aq.difficulty = 'EASY' THEN 1 ELSE 0 END) AS easy_count,
            SUM(CASE WHEN aq.difficulty = 'MEDIUM' THEN 1 ELSE 0 END) AS medium_count,
            SUM(CASE WHEN aq.difficulty = 'HARD' THEN 1 ELSE 0 END) AS hard_count
     FROM contests c
     INNER JOIN batches b ON b.id = c.batch_id
     LEFT JOIN contest_questions cq ON cq.contest_id = c.id
     LEFT JOIN ai_questions aq ON aq.id = cq.question_id
     WHERE c.batch_id = ? AND c.deleted_at IS NULL
     GROUP BY c.id
     ORDER BY c.week_number ASC, c.start_time ASC`,
    [batchId],
  );

  const courseRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, canonical_key, primary_code, course_name, department_scope, days_label, duration_label,
            is_daily_recurring, online_courses, practice_resources, company_problems, assessment_details
     FROM curriculum_courses
     WHERE batch_id = ?
     ORDER BY id ASC`,
    [batchId],
  );

  const historyRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT h.*, u.full_name AS changed_by_name
     FROM schedule_item_change_history h
     INNER JOIN users u ON u.id = h.changed_by_id
     WHERE h.batch_id = ?
     ORDER BY h.created_at DESC, h.id DESC
     LIMIT 100`,
    [batchId],
  );

  return {
    batch: {
      id: Number(bRow.id),
      departmentId: bRow.department_id ? Number(bRow.department_id) : null,
      departmentCode:
        deptRows.length > 0 ? deptRows.map((d) => d.code).join(', ') : String(bRow.department_code ?? 'MULTI'),
      departmentName:
        deptRows.length > 0 ? deptRows.map((d) => d.name).join(', ') : String(bRow.department_name ?? ''),
      departments: deptRows.map((d) => ({ id: Number(d.id), code: d.code, name: d.name })),
      name: String(bRow.name),
      academicYear: String(bRow.academic_year),
      startDate: fmtDate(bRow.start_date)!,
      endDate: fmtDate(bRow.end_date),
      status: bRow.status,
      currentAcademicDay: Number(bRow.current_academic_day ?? 1),
      allowFutureTasks: Boolean(bRow.allow_future_tasks),
      scheduleApprovalStatus: String(bRow.schedule_approval_status ?? 'NONE'),
      version: Number(bRow.version),
      createdAt: new Date(bRow.created_at as Date).toISOString(),
    },
    calendar: calendarRows.map((c) => ({
      id: Number(c.id),
      batchId: Number(c.batch_id),
      calendarDate: fmtDate(c.calendar_date)!,
      dayType: c.day_type,
      academicDayNumber: c.academic_day_number !== null ? Number(c.academic_day_number) : null,
      weekNumber: Number(c.week_number),
      label: c.label ? String(c.label) : null,
    })),
    collegeItems: collegeRows.map((r) => ({
      id: Number(r.id),
      batchId: Number(r.batch_id),
      departmentId: Number(r.department_id),
      departmentCode: String(r.department_code),
      courseId: r.course_id ? Number(r.course_id) : null,
      courseName: r.course_name ? String(r.course_name) : null,
      academicDayNumber: Number(r.academic_day_number),
      scheduledDate: fmtDate(r.scheduled_date)!,
      startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
      endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
      durationMinutes: Number(r.duration_minutes),
      slotOrder: Number(r.slot_order),
      itemType: String(r.item_type),
      title: String(r.title),
      description: r.description ? String(r.description) : null,
      details: safeJsonParse(r.details_json, null),
      resources: safeJsonParse(r.resources_json, []),
      topics: safeJsonParse(r.topics_json, []),
      isSystemGenerated: Boolean(r.is_system_generated),
      sourceTag: String(r.source_tag),
      approvalStatus: String(r.approval_status),
    })),
    homePlans: homePlanRows.map((p) => ({
      id: Number(p.id),
      batchId: Number(p.batch_id),
      departmentId: Number(p.department_id),
      departmentCode: String(p.department_code),
      academicDayNumber: Number(p.academic_day_number),
      scheduledDate: fmtDate(p.scheduled_date)!,
      totalMinutes: Number(p.total_minutes),
      approvalStatus: String(p.approval_status),
      syllabusTopics: safeJsonParse(p.syllabus_topics_json, []),
      tasks: homeTasksByPlan.get(Number(p.id)) ?? [],
    })),
    assessments: assessmentRows.map((a) => ({
      id: Number(a.id),
      batchId: Number(a.batch_id),
      departmentId: a.department_id ? Number(a.department_id) : null,
      departmentCode: a.department_code ? String(a.department_code) : null,
      courseId: a.course_id ? Number(a.course_id) : null,
      assessmentKind: a.assessment_kind,
      title: String(a.title),
      description: a.description ? String(a.description) : null,
      academicDayNumber: Number(a.academic_day_number),
      scheduledDate: fmtDate(a.scheduled_date)!,
      durationMinutes: Number(a.duration_minutes),
      codingQuestionCount: Number(a.coding_question_count),
      mcqQuestionCount: Number(a.mcq_question_count),
      passingCriteria: a.passing_criteria ? String(a.passing_criteria) : null,
      passingPercent: Number(a.passing_percent),
      targetPercent: a.target_percent !== null ? Number(a.target_percent) : null,
      proctoringMode: a.proctoring_mode ? String(a.proctoring_mode) : null,
      topicsText: a.topics_text ? String(a.topics_text) : null,
      mockSource: a.mock_source ? String(a.mock_source) : null,
      status: String(a.status),
      validationStatus: String(a.validation_status ?? 'VALID'),
      validationIssues: safeJsonParse<string[] | null>(a.validation_issues_json, null),
    })),
    contests: contestRows.map((c) => ({
      id: Number(c.id),
      batchId: Number(c.batch_id),
      batchName: String(c.batch_name),
      weekNumber: c.week_number !== null ? Number(c.week_number) : null,
      academicDayStart: c.academic_day_start !== null ? Number(c.academic_day_start) : null,
      academicDayEnd: c.academic_day_end !== null ? Number(c.academic_day_end) : null,
      title: String(c.title),
      description: String(c.description),
      status: String(c.status),
      startTime: new Date(c.start_time as Date).toISOString(),
      endTime: new Date(c.end_time as Date).toISOString(),
      questionCount: Number(c.question_count ?? 0),
      easyCount: Number(c.easy_count ?? 0),
      mediumCount: Number(c.medium_count ?? 0),
      hardCount: Number(c.hard_count ?? 0),
      mcqCount: Number(c.mcq_count ?? 0),
      isAutoGenerated: Boolean(c.is_auto_generated),
      leaderboardPublishAt: c.leaderboard_publish_at
        ? new Date(c.leaderboard_publish_at as Date).toISOString()
        : null,
      validationStatus: String(c.validation_status ?? 'VALID'),
      validationIssues: safeJsonParse<string[] | null>(c.validation_issues_json, null),
      version: Number(c.version),
      createdAt: new Date(c.created_at as Date).toISOString(),
    })),
    courses: courseRows.map((c) => ({
      id: Number(c.id),
      canonicalKey: String(c.canonical_key),
      primaryCode: c.primary_code ? String(c.primary_code) : null,
      courseName: String(c.course_name),
      departmentScope: String(c.department_scope),
      daysLabel: String(c.days_label),
      durationLabel: String(c.duration_label),
      isDailyRecurring: Boolean(c.is_daily_recurring),
      onlineCourses: c.online_courses ? String(c.online_courses) : null,
      practiceResources: c.practice_resources ? String(c.practice_resources) : null,
      companyProblems: c.company_problems ? String(c.company_problems) : null,
      assessmentDetails: c.assessment_details ? String(c.assessment_details) : null,
    })),
    changeHistory: historyRows.map((h) => ({
      id: Number(h.id),
      batchId: Number(h.batch_id),
      entityKind: h.entity_kind,
      entityId: Number(h.entity_id),
      academicDayNumber: h.academic_day_number !== null ? Number(h.academic_day_number) : null,
      actionType: String(h.action_type),
      previousValue: safeJsonParse(h.previous_value_json, null),
      newValue: safeJsonParse(h.new_value_json, null),
      changedById: Number(h.changed_by_id),
      changedByName: String(h.changed_by_name),
      reason: String(h.reason),
      createdAt: new Date(h.created_at as Date).toISOString(),
    })),
  };
}

export async function editCollegeScheduleItem(
  actor: RequestUser,
  itemId: number,
  body: {
    title?: string;
    description?: string | null;
    startTime?: string | null;
    endTime?: string | null;
    durationMinutes?: number;
    slotOrder?: number;
    itemType?: string;
    resources?: Array<Record<string, unknown>>;
    reason: string;
  },
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM batch_college_schedule_items WHERE id = ? FOR UPDATE',
      [itemId],
    );
    const prev = rows[0];
    if (!prev) throw new NotFoundError('College schedule item not found');
    const batchId = Number(prev.batch_id);
    assertBatchScope(actor, batchId);

    const nextStart =
      body.startTime === null
        ? null
        : body.startTime
          ? `${body.startTime}:00`
          : prev.start_time
            ? String(prev.start_time)
            : null;
    const nextEnd =
      body.endTime === null
        ? null
        : body.endTime
          ? `${body.endTime}:00`
          : prev.end_time
            ? String(prev.end_time)
            : null;
    if (nextStart && nextEnd && nextStart >= nextEnd) {
      throw new ValidationError('endTime must be strictly after startTime');
    }

    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET title = COALESCE(?, title),
           description = COALESCE(?, description),
           start_time = ?,
           end_time = ?,
           duration_minutes = COALESCE(?, duration_minutes),
           slot_order = COALESCE(?, slot_order),
           item_type = COALESCE(?, item_type),
           resources_json = COALESCE(?, resources_json)
       WHERE id = ?`,
      [
        body.title ?? null,
        body.description === undefined ? null : body.description,
        nextStart,
        nextEnd,
        body.durationMinutes ?? null,
        body.slotOrder ?? null,
        body.itemType ?? null,
        body.resources ? JSON.stringify(body.resources) : null,
        itemId,
      ],
    );

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'COLLEGE_ITEM',
      entityId: itemId,
      academicDayNumber: Number(prev.academic_day_number),
      actionType: 'EDIT_COLLEGE_ITEM',
      previousValue: {
        title: prev.title,
        startTime: prev.start_time ? String(prev.start_time).slice(0, 5) : null,
        endTime: prev.end_time ? String(prev.end_time).slice(0, 5) : null,
        durationMinutes: Number(prev.duration_minutes),
        slotOrder: Number(prev.slot_order),
      },
      newValue: body as unknown as Record<string, unknown>,
      changedById: actor.id,
      reason: body.reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_COLLEGE_ITEM_EDITED',
      entityType: 'COLLEGE_SCHEDULE_ITEM',
      entityId: itemId,
      details: body,
      ipAddress,
    });

    return { updated: true };
  });
}

export async function addCollegeScheduleItem(
  actor: RequestUser,
  batchId: number,
  body: {
    departmentId: number;
    academicDayNumber: number;
    startTime?: string | null;
    endTime?: string | null;
    durationMinutes: number;
    itemType: string;
    title: string;
    description?: string | null;
    reason: string;
  },
  ipAddress: string | null,
) {
  assertBatchScope(actor, batchId);
  return withTransaction(async (conn) => {
    const startT = body.startTime ? `${body.startTime}:00` : null;
    const endT = body.endTime ? `${body.endTime}:00` : null;
    if (startT && endT && startT >= endT) {
      throw new ValidationError('endTime must be strictly after startTime');
    }

    const scheduledDate = await lookupCalendarDateForDay(conn, batchId, body.academicDayNumber);
    const maxSlotRows = await queryRows<RowDataPacket & { max_slot: number }>(
      conn,
      `SELECT IFNULL(MAX(slot_order), 0) AS max_slot
       FROM batch_college_schedule_items
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [batchId, body.departmentId, body.academicDayNumber],
    );
    const nextSlot = Number(maxSlotRows[0]?.max_slot ?? 0) + 1;

    const batchRow = await queryRows<RowDataPacket & { schedule_approval_status: string }>(
      conn,
      'SELECT schedule_approval_status FROM batches WHERE id = ? LIMIT 1',
      [batchId],
    );
    const approvalStatus =
      batchRow[0]?.schedule_approval_status === 'PUBLISHED' ? 'PUBLISHED' : 'PENDING_APPROVAL';

    const res = await executeStatement(
      conn,
      `INSERT INTO batch_college_schedule_items
        (batch_id, department_id, academic_day_number, scheduled_date, start_time, end_time,
         duration_minutes, slot_order, item_type, title, description, resources_json, topics_json,
         is_system_generated, source_tag, approval_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', '[]', 0, 'SYLLABUS_DERIVED', ?)`,
      [
        batchId,
        body.departmentId,
        body.academicDayNumber,
        scheduledDate,
        startT,
        endT,
        body.durationMinutes,
        nextSlot,
        body.itemType,
        body.title,
        body.description ?? null,
        approvalStatus,
      ],
    );
    const newId = Number(res.insertId);

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'COLLEGE_ITEM',
      entityId: newId,
      academicDayNumber: body.academicDayNumber,
      actionType: 'ADD_COLLEGE_ITEM',
      previousValue: null,
      newValue: { title: body.title, academicDayNumber: body.academicDayNumber, scheduledDate },
      changedById: actor.id,
      reason: body.reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_COLLEGE_ITEM_ADDED',
      entityType: 'COLLEGE_SCHEDULE_ITEM',
      entityId: newId,
      details: body,
      ipAddress,
    });

    return { id: newId };
  });
}

export async function deleteCollegeScheduleItem(
  actor: RequestUser,
  itemId: number,
  reason: string,
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM batch_college_schedule_items WHERE id = ? FOR UPDATE',
      [itemId],
    );
    const prev = rows[0];
    if (!prev) throw new NotFoundError('College schedule item not found');
    const batchId = Number(prev.batch_id);
    assertBatchScope(actor, batchId);

    await executeStatement(conn, 'DELETE FROM batch_college_schedule_items WHERE id = ?', [itemId]);
    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'COLLEGE_ITEM',
      entityId: itemId,
      academicDayNumber: Number(prev.academic_day_number),
      actionType: 'REMOVE_COLLEGE_ITEM',
      previousValue: {
        title: prev.title,
        academicDayNumber: Number(prev.academic_day_number),
        startTime: prev.start_time ? String(prev.start_time).slice(0, 5) : null,
      },
      newValue: null,
      changedById: actor.id,
      reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_COLLEGE_ITEM_REMOVED',
      entityType: 'COLLEGE_SCHEDULE_ITEM',
      entityId: itemId,
      details: { reason },
      ipAddress,
    });

    return { deleted: true };
  });
}

export async function moveCollegeScheduleItem(
  actor: RequestUser,
  itemId: number,
  targetDayNumber: number,
  reason: string,
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM batch_college_schedule_items WHERE id = ? FOR UPDATE',
      [itemId],
    );
    const prev = rows[0];
    if (!prev) throw new NotFoundError('College schedule item not found');
    const batchId = Number(prev.batch_id);
    assertBatchScope(actor, batchId);

    const newDate = await lookupCalendarDateForDay(conn, batchId, targetDayNumber);
    const maxSlotRows = await queryRows<RowDataPacket & { max_slot: number }>(
      conn,
      `SELECT IFNULL(MAX(slot_order), 0) AS max_slot
       FROM batch_college_schedule_items
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [batchId, prev.department_id, targetDayNumber],
    );
    const nextSlot = Number(maxSlotRows[0]?.max_slot ?? 0) + 1;

    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET academic_day_number = ?, scheduled_date = ?, slot_order = ?
       WHERE id = ?`,
      [targetDayNumber, newDate, nextSlot, itemId],
    );

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'COLLEGE_ITEM',
      entityId: itemId,
      academicDayNumber: targetDayNumber,
      actionType: 'MOVE_COLLEGE_ITEM',
      previousValue: {
        title: prev.title,
        academicDayNumber: Number(prev.academic_day_number),
        scheduledDate: fmtDate(prev.scheduled_date),
      },
      newValue: {
        title: prev.title,
        academicDayNumber: targetDayNumber,
        scheduledDate: newDate,
      },
      changedById: actor.id,
      reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_COLLEGE_ITEM_MOVED',
      entityType: 'COLLEGE_SCHEDULE_ITEM',
      entityId: itemId,
      details: { targetDayNumber, reason },
      ipAddress,
    });

    return { moved: true };
  });
}

export async function swapScheduleDays(
  actor: RequestUser,
  batchId: number,
  body: { departmentId: number; dayA: number; dayB: number; reason: string },
  ipAddress: string | null,
) {
  assertBatchScope(actor, batchId);
  if (body.dayA === body.dayB) {
    throw new ValidationError('Select two distinct academic days to swap');
  }

  return withTransaction(async (conn) => {
    const dateA = await lookupCalendarDateForDay(conn, batchId, body.dayA);
    const dateB = await lookupCalendarDateForDay(conn, batchId, body.dayB);

    const tempDay = 999999;

    // 1. Atomically swap college schedule items between Day A and Day B (preserving resources & topics)
    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET academic_day_number = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [tempDay, batchId, body.departmentId, body.dayA],
    );
    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET academic_day_number = ?, scheduled_date = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [body.dayA, dateA, batchId, body.departmentId, body.dayB],
    );
    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET academic_day_number = ?, scheduled_date = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [body.dayB, dateB, batchId, body.departmentId, tempDay],
    );

    // 2. Keep corresponding Home Study Plans & Tasks synchronized with their college topics!
    await executeStatement(
      conn,
      `UPDATE home_study_plans
       SET academic_day_number = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [tempDay, batchId, body.departmentId, body.dayA],
    );
    await executeStatement(
      conn,
      `UPDATE home_study_plans
       SET academic_day_number = ?, scheduled_date = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [body.dayA, dateA, batchId, body.departmentId, body.dayB],
    );
    await executeStatement(
      conn,
      `UPDATE home_study_plans
       SET academic_day_number = ?, scheduled_date = ?
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?`,
      [body.dayB, dateB, batchId, body.departmentId, tempDay],
    );

    await executeStatement(
      conn,
      `UPDATE home_study_tasks hst
       INNER JOIN home_study_plans hsp ON hsp.id = hst.home_study_plan_id
       SET hst.academic_day_number = hsp.academic_day_number
       WHERE hsp.batch_id = ? AND hsp.department_id = ? AND hsp.academic_day_number IN (?, ?)`,
      [batchId, body.departmentId, body.dayA, body.dayB],
    );

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'BATCH_SCHEDULE',
      entityId: batchId,
      academicDayNumber: body.dayA,
      actionType: 'SWAP_ACADEMIC_DAYS',
      previousValue: { departmentId: body.departmentId, dayA: body.dayA, dateA, dayB: body.dayB, dateB },
      newValue: { departmentId: body.departmentId, swappedDayAWithDayB: true, dayA: body.dayA, dayB: body.dayB },
      changedById: actor.id,
      reason: body.reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_DAYS_SWAPPED',
      entityType: 'BATCH',
      entityId: batchId,
      details: body,
      ipAddress,
    });

    return { swapped: true };
  });
}

export async function editHomeStudyTask(
  actor: RequestUser,
  taskId: number,
  body: {
    title?: string;
    description?: string | null;
    durationMinutes?: number;
    taskType?: string;
    reason: string;
  },
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM home_study_tasks WHERE id = ? FOR UPDATE',
      [taskId],
    );
    const prev = rows[0];
    if (!prev) throw new NotFoundError('Home study task not found');
    const batchId = Number(prev.batch_id);
    assertBatchScope(actor, batchId);

    await executeStatement(
      conn,
      `UPDATE home_study_tasks
       SET title = COALESCE(?, title),
           description = COALESCE(?, description),
           duration_minutes = COALESCE(?, duration_minutes),
           task_type = COALESCE(?, task_type)
       WHERE id = ?`,
      [
        body.title ?? null,
        body.description === undefined ? null : body.description,
        body.durationMinutes ?? null,
        body.taskType ?? null,
        taskId,
      ],
    );

    // Recompute parent home plan total minutes
    await executeStatement(
      conn,
      `UPDATE home_study_plans hsp
       SET total_minutes = (
         SELECT IFNULL(SUM(duration_minutes), 0) FROM home_study_tasks WHERE home_study_plan_id = hsp.id
       )
       WHERE hsp.id = ?`,
      [prev.home_study_plan_id],
    );

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'HOME_TASK',
      entityId: taskId,
      academicDayNumber: Number(prev.academic_day_number),
      actionType: 'EDIT_HOME_STUDY_TASK',
      previousValue: {
        title: prev.title,
        durationMinutes: Number(prev.duration_minutes),
        taskType: prev.task_type,
      },
      newValue: body as unknown as Record<string, unknown>,
      changedById: actor.id,
      reason: body.reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'SCHEDULE_HOME_TASK_EDITED',
      entityType: 'HOME_STUDY_TASK',
      entityId: taskId,
      details: body,
      ipAddress,
    });

    return { updated: true };
  });
}

export async function rescheduleAssessment(
  actor: RequestUser,
  assessmentId: number,
  body: {
    academicDayNumber: number;
    durationMinutes?: number;
    proctoringMode?: string | null;
    reason: string;
  },
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM assessments WHERE id = ? FOR UPDATE',
      [assessmentId],
    );
    const prev = rows[0];
    if (!prev) throw new NotFoundError('Assessment not found');
    const batchId = Number(prev.batch_id);
    assertBatchScope(actor, batchId);

    const nextDate = await lookupCalendarDateForDay(conn, batchId, body.academicDayNumber);
    await executeStatement(
      conn,
      `UPDATE assessments
       SET academic_day_number = ?,
           scheduled_date = ?,
           duration_minutes = COALESCE(?, duration_minutes),
           proctoring_mode = COALESCE(?, proctoring_mode)
       WHERE id = ?`,
      [
        body.academicDayNumber,
        nextDate,
        body.durationMinutes ?? null,
        body.proctoringMode === undefined ? null : body.proctoringMode,
        assessmentId,
      ],
    );

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'ASSESSMENT',
      entityId: assessmentId,
      academicDayNumber: body.academicDayNumber,
      actionType: 'RESCHEDULE_ASSESSMENT',
      previousValue: {
        academicDayNumber: Number(prev.academic_day_number),
        scheduledDate: fmtDate(prev.scheduled_date),
        durationMinutes: Number(prev.duration_minutes),
      },
      newValue: {
        academicDayNumber: body.academicDayNumber,
        scheduledDate: nextDate,
        durationMinutes: body.durationMinutes ?? Number(prev.duration_minutes),
      },
      changedById: actor.id,
      reason: body.reason,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'ASSESSMENT_RESCHEDULED',
      entityType: 'ASSESSMENT',
      entityId: assessmentId,
      details: body,
      ipAddress,
    });

    return { rescheduled: true };
  });
}

export async function approveAndPublishBatchSchedule(
  actor: RequestUser,
  batchId: number,
  body: { reason?: string; approveContestsToo?: boolean; activatePendingStudentsToo?: boolean },
  ipAddress: string | null,
): Promise<{
  published: boolean;
  publishedContestsCount: number;
  activatedStudentsCount: number;
  flaggedAssessmentsCount: number;
}> {
  assertBatchScope(actor, batchId);

  const result = await withTransaction(async (conn) => {
    const batchRows = await queryRows<RowDataPacket & { schedule_approval_status: string; name: string }>(
      conn,
      'SELECT id, name, schedule_approval_status FROM batches WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [batchId],
    );
    const batch = batchRows[0];
    if (!batch) throw new NotFoundError('Batch not found');

    const flaggedRows = await queryRows<RowDataPacket & { cnt: number }>(
      conn,
      "SELECT COUNT(*) AS cnt FROM assessments WHERE batch_id = ? AND validation_status = 'FLAGGED'",
      [batchId],
    );
    const flaggedAssessmentsCount = Number(flaggedRows[0]?.cnt ?? 0);

    await executeStatement(
      conn,
      `UPDATE batch_college_schedule_items
       SET approval_status = 'PUBLISHED'
       WHERE batch_id = ? AND approval_status IN ('PENDING_APPROVAL', 'APPROVED')`,
      [batchId],
    );
    await executeStatement(
      conn,
      `UPDATE home_study_plans
       SET approval_status = 'PUBLISHED'
       WHERE batch_id = ? AND approval_status IN ('PENDING_APPROVAL', 'APPROVED')`,
      [batchId],
    );
    // Do NOT silently publish invalid/flagged assessments!
    await executeStatement(
      conn,
      `UPDATE assessments
       SET status = 'PUBLISHED'
       WHERE batch_id = ? AND validation_status = 'VALID' AND status IN ('PENDING_APPROVAL', 'APPROVED', 'SCHEDULED')`,
      [batchId],
    );

    let publishedContestsCount = 0;
    if (body.approveContestsToo !== false) {
      const contestRes = await executeStatement(
        conn,
        `UPDATE contests
         SET status = ?, approved_by_id = ?, approved_at = NOW(), version = version + 1
         WHERE batch_id = ? AND deleted_at IS NULL AND validation_status = 'VALID'
           AND status IN ('PENDING_APPROVAL', 'APPROVED')`,
        [CONTEST_STATUS.PUBLISHED, actor.id, batchId],
      );
      publishedContestsCount = contestRes.affectedRows;
    }

    await executeStatement(
      conn,
      `UPDATE batches
       SET schedule_approval_status = 'PUBLISHED',
           schedule_approved_by = ?,
           schedule_approved_at = NOW(),
           schedule_published_at = NOW(),
           version = version + 1
       WHERE id = ?`,
      [actor.id, batchId],
    );

    await sendBatchNotification(conn, {
      batchId,
      title: `Academic Schedule Published (${batch.name})`,
      message:
        'Your batch In-College Schedule, 5–6 Hour Home Study Plan, Aptitude Assessments, and Sunday Contests are approved. Activities unlock strictly on their scheduled calendar dates.',
      category: 'MASTER_TIMETABLE',
      createdById: actor.id,
    });

    await logScheduleChangeInTx(conn, {
      batchId,
      entityKind: 'BATCH_SCHEDULE',
      entityId: batchId,
      academicDayNumber: null,
      actionType: 'APPROVE_AND_PUBLISH_SCHEDULE',
      previousValue: { scheduleApprovalStatus: batch.schedule_approval_status },
      newValue: {
        scheduleApprovalStatus: 'PUBLISHED',
        publishedContestsCount,
        flaggedAssessmentsCount,
      },
      changedById: actor.id,
      reason: body.reason ?? 'Approved & published full batch schedule',
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_SCHEDULE_APPROVED_PUBLISHED',
      entityType: 'BATCH',
      entityId: batchId,
      details: { publishedContestsCount, flaggedAssessmentsCount },
      ipAddress,
    });

    return { published: true, publishedContestsCount, flaggedAssessmentsCount };
  });

  let activatedStudentsCount = 0;
  if (body.activatePendingStudentsToo !== false) {
    const actRes = await approvePendingStudents(actor, { batchId }, ipAddress);
    activatedStudentsCount = actRes.activatedCount;
  }

  return {
    ...result,
    activatedStudentsCount,
  };
}
