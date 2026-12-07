import { RowDataPacket } from 'mysql2/promise';
import type {
  CollegeScheduleItemDetailsDto,
  CollegeScheduleItemDto,
  DailyAptitudeQuizDto,
  HomeStudyPlanDto,
  HomeStudyTaskDto,
  ResourceLinkDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { updateStreakInTx } from '../submissions/submissions.service';
import { getStudentRegisteredElectiveCodes } from './electives.service';
import { getStudentRoadmapControl } from './study-plan.service';

function matchesStudentElectiveScope(
  electiveCourseCode: unknown,
  registeredCodes: Set<string>,
): boolean {
  if (!electiveCourseCode || typeof electiveCourseCode !== 'string' || !electiveCourseCode.trim()) {
    return true;
  }
  const code = electiveCourseCode.trim().toUpperCase();
  if (code.startsWith('FALLBACK::')) {
    const target = code.slice('FALLBACK::'.length);
    return !registeredCodes.has(target);
  }
  return registeredCodes.has(code);
}

function safeParseJson<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

async function getStudentBatchAndDept(studentId: number): Promise<{ batchId: number; departmentId: number } | null> {
  const rows = await queryRows<RowDataPacket & { batch_id: number; department_id: number }>(
    getPool(),
    `SELECT sba.batch_id, s.department_id
     FROM students s
     INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE s.id = ? AND s.deleted_at IS NULL
     LIMIT 1`,
    [studentId],
  );
  if (!rows[0]) return null;
  return { batchId: Number(rows[0].batch_id), departmentId: Number(rows[0].department_id) };
}

export async function getStudentCollegeSchedule(
  user: RequestUser,
  rawQuery: { academicDay?: unknown; status?: unknown },
): Promise<{
  items: CollegeScheduleItemDto[];
  meta: { currentAcademicDay: number; allowFutureTasks: boolean; hiddenFutureDaysCount: number };
}> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchAndDept(user.studentId);
  const control = await getStudentRoadmapControl(pool, user.studentId);

  if (!membership) {
    return {
      items: [],
      meta: { ...control, hiddenFutureDaysCount: 0 },
    };
  }

  const registeredElectives = await getStudentRegisteredElectiveCodes(
    pool,
    membership.batchId,
    user.studentId,
  );

  const hiddenRows = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    `SELECT COUNT(DISTINCT academic_day_number) AS cnt
     FROM batch_college_schedule_items
     WHERE batch_id = ? AND department_id = ?
       AND (
         approval_status NOT IN ('APPROVED', 'PUBLISHED')
         OR (? = 0 AND (scheduled_date > ? OR academic_day_number > ?))
       )`,
    [
      membership.batchId,
      membership.departmentId,
      control.allowFutureTasks ? 1 : 0,
      control.todayDateStr,
      control.currentAcademicDay,
    ],
  );
  const hiddenFutureDaysCount = Number(hiddenRows[0]?.cnt ?? 0);

  // Condition 1: Must be APPROVED / PUBLISHED; Condition 2: Scheduled calendar date in batch timezone must have arrived (unless allowFutureTasks)
  const conditions = [
    'bcsi.batch_id = ?',
    'bcsi.department_id = ?',
    "bcsi.approval_status IN ('APPROVED', 'PUBLISHED')",
  ];
  const values: unknown[] = [membership.batchId, membership.departmentId];

  if (!control.allowFutureTasks) {
    conditions.push('bcsi.scheduled_date <= ?');
    values.push(control.todayDateStr);
    conditions.push('bcsi.academic_day_number <= ?');
    values.push(control.currentAcademicDay);
  }
  const reqDay = Number(rawQuery.academicDay);
  if (Number.isInteger(reqDay) && reqDay > 0) {
    conditions.push('bcsi.academic_day_number = ?');
    values.push(reqDay);
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT bcsi.*,
            sctp.status AS progress_status,
            sctp.completed_at AS progress_completed_at
     FROM batch_college_schedule_items bcsi
     LEFT JOIN student_college_task_progress sctp
       ON sctp.schedule_item_id = bcsi.id AND sctp.student_id = ?
     WHERE ${conditions.join(' AND ')}
     ORDER BY bcsi.academic_day_number ASC, bcsi.slot_order ASC`,
    [user.studentId, ...values],
  );

  let items: CollegeScheduleItemDto[] = rows
    .filter((r) => matchesStudentElectiveScope(r.elective_course_code, registeredElectives))
    .map((r) => ({
    id: Number(r.id),
    batchId: Number(r.batch_id),
    departmentId: Number(r.department_id),
    courseId: r.course_id ? Number(r.course_id) : null,
    academicDayNumber: Number(r.academic_day_number),
    scheduledDate:
      r.scheduled_date instanceof Date
        ? r.scheduled_date.toISOString().slice(0, 10)
        : String(r.scheduled_date).slice(0, 10),
    startTime: r.start_time ? String(r.start_time).slice(0, 5) : null,
    endTime: r.end_time ? String(r.end_time).slice(0, 5) : null,
    durationMinutes: Number(r.duration_minutes),
    slotOrder: Number(r.slot_order),
    itemType: String(r.item_type),
    title: String(r.title),
    description: r.description ? String(r.description) : null,
    details: safeParseJson<CollegeScheduleItemDetailsDto | null>(r.details_json, null),
    resources: safeParseJson<ResourceLinkDto[]>(r.resources_json, []),
    topics: safeParseJson<string[]>(r.topics_json, []),
    isSystemGenerated: Boolean(r.is_system_generated),
    sourceTag: String(r.source_tag),
    status: r.progress_status === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
    completedAt: r.progress_completed_at
      ? new Date(r.progress_completed_at as Date).toISOString()
      : null,
  }));

  if (rawQuery.status === 'PENDING' || rawQuery.status === 'COMPLETED') {
    items = items.filter((i) => i.status === rawQuery.status);
  }

  return {
    items,
    meta: { ...control, hiddenFutureDaysCount },
  };
}

export async function toggleCollegeTaskProgress(
  user: RequestUser,
  scheduleItemId: number,
  status: 'PENDING' | 'COMPLETED',
): Promise<{ scheduleItemId: number; status: 'PENDING' | 'COMPLETED' }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const membership = await getStudentBatchAndDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  return withTransaction(async (conn) => {
    const itemRows = await queryRows<
      RowDataPacket & {
        batch_id: number;
        department_id: number;
        academic_day_number: number;
        scheduled_date: Date | string;
        approval_status: string;
      }
    >(
      conn,
      'SELECT id, batch_id, department_id, academic_day_number, scheduled_date, approval_status FROM batch_college_schedule_items WHERE id = ? LIMIT 1',
      [scheduleItemId],
    );
    const item = itemRows[0];
    if (!item) {
      throw new NotFoundError('College schedule item not found');
    }
    if (
      Number(item.batch_id) !== membership.batchId ||
      Number(item.department_id) !== membership.departmentId
    ) {
      throw new ForbiddenError('This schedule item does not belong to your batch and department');
    }
    if (!['APPROVED', 'PUBLISHED'].includes(String(item.approval_status))) {
      throw new ForbiddenError('This schedule has not been approved yet');
    }

    const control = await getStudentRoadmapControl(conn, user.studentId!);
    const schedStr =
      item.scheduled_date instanceof Date
        ? item.scheduled_date.toISOString().slice(0, 10)
        : String(item.scheduled_date).slice(0, 10);
    if (
      !control.allowFutureTasks &&
      (schedStr > control.todayDateStr || Number(item.academic_day_number) > control.currentAcademicDay)
    ) {
      throw new ForbiddenError('Future day schedule items are locked until their scheduled date arrives');
    }

    if (status === 'COMPLETED') {
      await executeStatement(
        conn,
        `INSERT INTO student_college_task_progress (student_id, schedule_item_id, status)
         VALUES (?, ?, 'COMPLETED')
         ON DUPLICATE KEY UPDATE status = 'COMPLETED', completed_at = NOW()`,
        [user.studentId, scheduleItemId],
      );
      await updateStreakInTx(conn, user.studentId!);
    } else {
      await executeStatement(
        conn,
        'DELETE FROM student_college_task_progress WHERE student_id = ? AND schedule_item_id = ?',
        [user.studentId, scheduleItemId],
      );
    }

    return { scheduleItemId, status };
  });
}

export async function getStudentHomeStudyPlan(
  user: RequestUser,
  rawQuery: { academicDay?: unknown },
): Promise<{
  plans: HomeStudyPlanDto[];
  meta: { currentAcademicDay: number; allowFutureTasks: boolean };
}> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchAndDept(user.studentId);
  const control = await getStudentRoadmapControl(pool, user.studentId);

  if (!membership) {
    return { plans: [], meta: control };
  }

  const conditions = [
    'batch_id = ?',
    'department_id = ?',
    "approval_status IN ('APPROVED', 'PUBLISHED')",
  ];
  const values: unknown[] = [membership.batchId, membership.departmentId];
  if (!control.allowFutureTasks) {
    conditions.push('scheduled_date <= ?');
    values.push(control.todayDateStr);
    conditions.push('academic_day_number <= ?');
    values.push(control.currentAcademicDay);
  }
  const reqDay = Number(rawQuery.academicDay);
  if (Number.isInteger(reqDay) && reqDay > 0) {
    conditions.push('academic_day_number = ?');
    values.push(reqDay);
  }

  const planRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT * FROM home_study_plans
     WHERE ${conditions.join(' AND ')}
     ORDER BY academic_day_number ASC`,
    values,
  );
  if (planRows.length === 0) {
    return { plans: [], meta: control };
  }

  const planIds = planRows.map((p) => Number(p.id));
  const ph = planIds.map(() => '?').join(',');
  const registeredElectives = await getStudentRegisteredElectiveCodes(
    pool,
    membership.batchId,
    user.studentId,
  );
  const taskRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT hst.*,
            shtp.status AS progress_status,
            shtp.completed_at AS progress_completed_at
     FROM home_study_tasks hst
     LEFT JOIN student_home_task_progress shtp
       ON shtp.home_task_id = hst.id AND shtp.student_id = ?
     WHERE hst.home_study_plan_id IN (${ph})
     ORDER BY hst.task_order ASC`,
    [user.studentId, ...planIds],
  );

  const tasksByPlanId = new Map<number, HomeStudyTaskDto[]>();
  for (const t of taskRows) {
    if (!matchesStudentElectiveScope(t.elective_course_code, registeredElectives)) {
      continue;
    }
    const pid = Number(t.home_study_plan_id);
    const list = tasksByPlanId.get(pid) ?? [];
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
      resources: safeParseJson<ResourceLinkDto[]>(t.resources_json, []),
      sourceTag: String(t.source_tag),
      status: t.progress_status === 'COMPLETED' ? 'COMPLETED' : 'PENDING',
      completedAt: t.progress_completed_at
        ? new Date(t.progress_completed_at as Date).toISOString()
        : null,
    });
    tasksByPlanId.set(pid, list);
  }

    const plans: HomeStudyPlanDto[] = planRows.map((p) => {
      const scopedTasks = tasksByPlanId.get(Number(p.id)) ?? [];
      const computedMinutes = scopedTasks.reduce((s, tk) => s + Number(tk.durationMinutes ?? 0), 0);
      return {
        id: Number(p.id),
        batchId: Number(p.batch_id),
        departmentId: Number(p.department_id),
        academicDayNumber: Number(p.academic_day_number),
        scheduledDate:
          p.scheduled_date instanceof Date
            ? p.scheduled_date.toISOString().slice(0, 10)
            : String(p.scheduled_date).slice(0, 10),
        totalMinutes: scopedTasks.length > 0 ? computedMinutes : Number(p.total_minutes),
        syllabusTopics: safeParseJson<string[]>(p.syllabus_topics_json, []),
        tasks: scopedTasks,
      };
    });

  return { plans, meta: control };
}

export async function toggleHomeStudyTaskProgress(
  user: RequestUser,
  homeTaskId: number,
  status: 'PENDING' | 'COMPLETED',
): Promise<{ homeTaskId: number; status: 'PENDING' | 'COMPLETED' }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const membership = await getStudentBatchAndDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  return withTransaction(async (conn) => {
    const taskRows = await queryRows<
      RowDataPacket & {
        batch_id: number;
        department_id: number;
        academic_day_number: number;
        scheduled_date: Date | string;
        approval_status: string;
      }
    >(
      conn,
      `SELECT hst.id, hst.batch_id, hst.department_id, hst.academic_day_number,
              hsp.scheduled_date, hsp.approval_status
       FROM home_study_tasks hst
       INNER JOIN home_study_plans hsp ON hsp.id = hst.home_study_plan_id
       WHERE hst.id = ? LIMIT 1`,
      [homeTaskId],
    );
    const task = taskRows[0];
    if (!task) {
      throw new NotFoundError('Home study task not found');
    }
    if (
      Number(task.batch_id) !== membership.batchId ||
      Number(task.department_id) !== membership.departmentId
    ) {
      throw new ForbiddenError('This home study task does not belong to your batch and department');
    }
    if (!['APPROVED', 'PUBLISHED'].includes(String(task.approval_status))) {
      throw new ForbiddenError('This home study plan has not been approved yet');
    }

    const control = await getStudentRoadmapControl(conn, user.studentId!);
    const schedStr =
      task.scheduled_date instanceof Date
        ? task.scheduled_date.toISOString().slice(0, 10)
        : String(task.scheduled_date).slice(0, 10);
    if (
      !control.allowFutureTasks &&
      (schedStr > control.todayDateStr || Number(task.academic_day_number) > control.currentAcademicDay)
    ) {
      throw new ForbiddenError('Future day home study tasks are locked until their scheduled date arrives');
    }

    if (status === 'COMPLETED') {
      await executeStatement(
        conn,
        `INSERT INTO student_home_task_progress (student_id, home_task_id, status)
         VALUES (?, ?, 'COMPLETED')
         ON DUPLICATE KEY UPDATE status = 'COMPLETED', completed_at = NOW()`,
        [user.studentId, homeTaskId],
      );
      await updateStreakInTx(conn, user.studentId!);
    } else {
      await executeStatement(
        conn,
        'DELETE FROM student_home_task_progress WHERE student_id = ? AND home_task_id = ?',
        [user.studentId, homeTaskId],
      );
    }

    return { homeTaskId, status };
  });
}

export async function getDailyAptitudeQuiz(
  user: RequestUser,
  academicDayNumber: number,
): Promise<DailyAptitudeQuizDto> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchAndDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }
  const control = await getStudentRoadmapControl(pool, user.studentId);
  if (!control.allowFutureTasks && academicDayNumber > control.currentAcademicDay) {
    throw new ForbiddenError(`Day ${academicDayNumber} aptitude quiz is locked until that academic day arrives`);
  }

  const mcqRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT m.id, m.difficulty, m.question_text, m.options_json, m.correct_option_index,
            m.explanation, m.source_reference, m.week_number, m.subtopic_name, t.name AS topic_name
     FROM mcq_questions m
     LEFT JOIN topics t ON t.id = m.topic_id
     WHERE m.batch_id = ? AND m.scope_type = 'DAILY_APTITUDE'
       AND m.academic_day_number = ? AND m.review_status = 'APPROVED'
     ORDER BY m.id ASC`,
    [membership.batchId, academicDayNumber],
  );
  if (mcqRows.length === 0) {
    throw new NotFoundError(`No daily aptitude practice set generated for Day ${academicDayNumber}`);
  }

  const attemptRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, answers_json, correct_count, total_questions, score_percent, submitted_at
     FROM daily_aptitude_attempts
     WHERE batch_id = ? AND student_id = ? AND academic_day_number = ?
     LIMIT 1`,
    [membership.batchId, user.studentId, academicDayNumber],
  );
  const att = attemptRows[0];
  const parsedAnswers = att
    ? safeParseJson<Record<string, number>>(att.answers_json, {})
    : {};

  return {
    academicDayNumber,
    weekNumber: Number(mcqRows[0]!.week_number ?? 1),
    topicName: String(mcqRows[0]!.topic_name ?? 'Aptitude Excellence'),
    subtopicName: String(mcqRows[0]!.subtopic_name ?? mcqRows[0]!.topic_name ?? 'Daily Drill'),
    mcqs: mcqRows.map((m) => ({
      id: Number(m.id),
      difficulty: m.difficulty,
      questionText: String(m.question_text),
      options: safeParseJson<string[]>(m.options_json, []),
      sourceReference: m.source_reference ? String(m.source_reference) : null,
    })),
    attempt: att
      ? {
          id: Number(att.id),
          answers: parsedAnswers,
          correctCount: Number(att.correct_count),
          totalQuestions: Number(att.total_questions),
          scorePercent: Number(att.score_percent),
          submittedAt: new Date(att.submitted_at as Date).toISOString(),
        }
      : null,
    review: att
      ? mcqRows.map((m) => {
          const sel = parsedAnswers[String(m.id)] ?? null;
          const correct = Number(m.correct_option_index);
          return {
            mcqId: Number(m.id),
            questionText: String(m.question_text),
            selectedOption: sel,
            correctOptionIndex: correct,
            isCorrect: sel === correct,
            explanation: String(m.explanation),
          };
        })
      : undefined,
  };
}

export async function submitDailyAptitudeQuiz(
  user: RequestUser,
  academicDayNumber: number,
  answers: Record<string, number>,
): Promise<DailyAptitudeQuizDto> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const membership = await getStudentBatchAndDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  await withTransaction(async (conn) => {
    const control = await getStudentRoadmapControl(conn, user.studentId!);
    if (!control.allowFutureTasks && academicDayNumber > control.currentAcademicDay) {
      throw new ForbiddenError(`Day ${academicDayNumber} aptitude quiz cannot be submitted before its academic day`);
    }

    const mcqRows = await queryRows<RowDataPacket & { id: number; correct_option_index: number }>(
      conn,
      `SELECT id, correct_option_index
       FROM mcq_questions
       WHERE batch_id = ? AND scope_type = 'DAILY_APTITUDE'
         AND academic_day_number = ? AND review_status = 'APPROVED'`,
      [membership.batchId, academicDayNumber],
    );
    if (mcqRows.length === 0) {
      throw new NotFoundError(`No daily aptitude quiz found for Day ${academicDayNumber}`);
    }

    let correctCount = 0;
    for (const m of mcqRows) {
      if (answers[String(m.id)] === Number(m.correct_option_index)) {
        correctCount++;
      }
    }
    const scorePercent = Math.round((correctCount / mcqRows.length) * 10000) / 100;

    await executeStatement(
      conn,
      `INSERT INTO daily_aptitude_attempts
        (batch_id, student_id, academic_day_number, answers_json, correct_count, total_questions, score_percent)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         answers_json = VALUES(answers_json),
         correct_count = VALUES(correct_count),
         total_questions = VALUES(total_questions),
         score_percent = VALUES(score_percent),
         submitted_at = NOW()`,
      [
        membership.batchId,
        user.studentId,
        academicDayNumber,
        JSON.stringify(answers),
        correctCount,
        mcqRows.length,
        scorePercent,
      ],
    );

    await updateStreakInTx(conn, user.studentId!);
  });

  return getDailyAptitudeQuiz(user, academicDayNumber);
}
