import { RowDataPacket } from 'mysql2/promise';
import type { ProgrammingLanguage } from '@nec-elite/constants';
import type {
  AssessmentDetailDto,
  AssessmentSummaryDto,
  McqQuestionDto,
  StudentContestQuestionDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { getStudentRoadmapControl } from '../study-plan/study-plan.service';
import { getStudentRegisteredElectiveCodes } from '../study-plan/electives.service';
import { dispatchScopedNotification } from '../notifications/notification-dispatcher.service';
import { executeAgainstJudge0 } from '../submissions/judge0.client';
import { updateStreakInTx } from '../submissions/submissions.service';
import { assertStudentExamNotBlocked } from '../proctoring/proctoring.service';

async function getStudentBatchDept(studentId: number) {
  const rows = await queryRows<RowDataPacket & { batch_id: number; department_id: number }>(
    getPool(),
    `SELECT sba.batch_id, s.department_id
     FROM students s
     INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE s.id = ? AND s.deleted_at IS NULL
     LIMIT 1`,
    [studentId],
  );
  return rows[0]
    ? { batchId: Number(rows[0].batch_id), departmentId: Number(rows[0].department_id) }
    : null;
}

function mapAssessmentRow(r: RowDataPacket): AssessmentSummaryDto {
  return {
    id: Number(r.id),
    batchId: Number(r.batch_id),
    departmentId: r.department_id ? Number(r.department_id) : null,
    departmentCode: r.department_code ? String(r.department_code) : null,
    courseId: r.course_id ? Number(r.course_id) : null,
    assessmentKind: r.assessment_kind,
    title: String(r.title),
    description: r.description ? String(r.description) : null,
    academicDayNumber: Number(r.academic_day_number),
    scheduledDate:
      r.scheduled_date instanceof Date
        ? r.scheduled_date.toISOString().slice(0, 10)
        : String(r.scheduled_date).slice(0, 10),
    durationMinutes: Number(r.duration_minutes),
    codingQuestionCount: Number(r.coding_question_count),
    mcqQuestionCount: Number(r.mcq_question_count),
    passingCriteria: r.passing_criteria ? String(r.passing_criteria) : null,
    passingPercent: Number(r.passing_percent),
    targetPercent: r.target_percent !== null ? Number(r.target_percent) : null,
    proctoringMode: r.proctoring_mode ? String(r.proctoring_mode) : null,
    topicsText: r.topics_text ? String(r.topics_text) : null,
    mockSource: r.mock_source ? String(r.mock_source) : null,
    status: String(r.status),
    attempt: r.attempt_id
      ? {
          id: Number(r.attempt_id),
          mcqScore: Number(r.mcq_score ?? 0),
          codingScore: Number(r.coding_score ?? 0),
          totalScore: Number(r.total_score ?? 0),
          maxScore: Number(r.max_score ?? 100),
          percentScore: Number(r.percent_score ?? 0),
          passed: Boolean(r.passed),
          isBlocked: Boolean(r.is_blocked ?? 0),
          blockedReason: r.blocked_reason ? String(r.blocked_reason) : null,
          blockedAt: r.blocked_at ? new Date(r.blocked_at as Date).toISOString() : null,
          attemptStatus: (r.attempt_status ?? 'SUBMITTED') as 'IN_PROGRESS' | 'SUBMITTED' | 'TERMINATED_BLOCKED',
          submittedAt: new Date(r.submitted_at as Date).toISOString(),
        }
      : null,
  };
}

export async function listStudentAssessments(
  user: RequestUser,
  rawQuery: { kind?: unknown },
): Promise<AssessmentSummaryDto[]> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchDept(user.studentId);
  if (!membership) return [];

  const control = await getStudentRoadmapControl(pool, user.studentId);
  const registeredElectives = await getStudentRegisteredElectiveCodes(
    pool,
    membership.batchId,
    user.studentId,
  );
  // Dual visibility conditions: students see unlocked past/current assessments for their batch/dept (strictly scoped to registered electives)
  const conditions = [
    'a.batch_id = ?',
    '(a.department_id IS NULL OR a.department_id = ?)',
    "a.status IN ('PUBLISHED', 'COMPLETED', 'APPROVED')",
    "a.validation_status = 'VALID'",
    'a.scheduled_date <= ?',
  ];
  const values: unknown[] = [
    membership.batchId,
    membership.departmentId,
    control.todayDateStr,
  ];

  if (typeof rawQuery.kind === 'string' && rawQuery.kind.trim()) {
    conditions.push('a.assessment_kind = ?');
    values.push(rawQuery.kind.trim());
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT a.*, d.code AS department_code,
            aa.id AS attempt_id, aa.mcq_score, aa.coding_score, aa.total_score,
            aa.max_score, aa.percent_score, aa.passed, aa.is_blocked, aa.blocked_reason,
            aa.blocked_at, aa.attempt_status, aa.submitted_at
     FROM assessments a
     LEFT JOIN departments d ON d.id = a.department_id
     LEFT JOIN assessment_attempts aa ON aa.assessment_id = a.id AND aa.student_id = ?
     WHERE ${conditions.join(' AND ')}
     ORDER BY a.academic_day_number ASC, a.id ASC`,
    [user.studentId, ...values],
  );

  return rows
    .filter((r) => {
      if (!r.elective_course_code) return true;
      return registeredElectives.has(String(r.elective_course_code).toUpperCase());
    })
    .map(mapAssessmentRow);
}

function safeJsonParseLocal<T>(raw: unknown, fallback: T): T {
  if (raw === null || raw === undefined) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function recordAssessmentQuestionOpen(
  user: RequestUser,
  assessmentId: number,
  body: { questionKind: 'MCQ' | 'CODING'; questionId: number },
): Promise<{ recorded: boolean }> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    'SELECT id, batch_id, department_id, elective_course_code, scheduled_date, status, validation_status FROM assessments WHERE id = ? LIMIT 1',
    [assessmentId],
  );
  const assess = rows[0];
  if (!assess) {
    throw new NotFoundError('Assessment not found');
  }
  if (
    Number(assess.batch_id) !== membership.batchId ||
    (assess.department_id !== null && Number(assess.department_id) !== membership.departmentId)
  ) {
    throw new ForbiddenError('You do not have access to this assessment');
  }
  if (assess.elective_course_code) {
    const reg = await getStudentRegisteredElectiveCodes(pool, membership.batchId, user.studentId);
    if (!reg.has(String(assess.elective_course_code).toUpperCase())) {
      throw new ForbiddenError('You are not registered for this elective assessment');
    }
  }
  if (!['APPROVED', 'PUBLISHED'].includes(String(assess.status))) {
    throw new ForbiddenError('Assessment is not active');
  }

  const control = await getStudentRoadmapControl(pool, user.studentId);
  const schedDateStr =
    assess.scheduled_date instanceof Date
      ? assess.scheduled_date.toISOString().slice(0, 10)
      : String(assess.scheduled_date).slice(0, 10);

  if (schedDateStr !== control.todayDateStr) {
    throw new ForbiddenError(
      'Assessment questions can only be opened on the assigned academic day',
    );
  }

  await assertStudentExamNotBlocked(pool, user.studentId, { assessmentId });

  await executeStatement(
    pool,
    `INSERT IGNORE INTO assessment_question_opens
      (assessment_id, student_id, question_kind, question_id)
     VALUES (?, ?, ?, ?)`,
    [assessmentId, user.studentId, body.questionKind, body.questionId],
  );

  return { recorded: true };
}

export async function getStudentAssessmentDetail(
  user: RequestUser,
  assessmentId: number,
): Promise<AssessmentDetailDto> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT a.*, d.code AS department_code,
            aa.id AS attempt_id, aa.mcq_answers_json, aa.coding_answers_json,
            aa.opened_mcq_ids_json, aa.opened_coding_ids_json,
            aa.mcq_score, aa.coding_score,
            aa.total_score, aa.max_score, aa.percent_score, aa.passed, aa.is_blocked,
            aa.blocked_reason, aa.blocked_at, aa.attempt_status, aa.submitted_at
     FROM assessments a
     LEFT JOIN departments d ON d.id = a.department_id
     LEFT JOIN assessment_attempts aa ON aa.assessment_id = a.id AND aa.student_id = ?
     WHERE a.id = ?
     LIMIT 1`,
    [user.studentId, assessmentId],
  );
  const row = rows[0];
  if (!row) {
    throw new NotFoundError('Assessment not found');
  }
  if (
    Number(row.batch_id) !== membership.batchId ||
    (row.department_id !== null && Number(row.department_id) !== membership.departmentId)
  ) {
    throw new ForbiddenError('You do not have access to this assessment');
  }
  if (row.elective_course_code) {
    const reg = await getStudentRegisteredElectiveCodes(pool, membership.batchId, user.studentId);
    if (!reg.has(String(row.elective_course_code).toUpperCase())) {
      throw new ForbiddenError('You are not registered for this elective assessment');
    }
  }

  if (!['APPROVED', 'PUBLISHED', 'COMPLETED'].includes(String(row.status))) {
    throw new ForbiddenError('This assessment has not been approved yet');
  }
  if (String(row.validation_status) === 'FLAGGED') {
    throw new ForbiddenError('This assessment is flagged for validation correction');
  }
  await assertStudentExamNotBlocked(pool, user.studentId, { assessmentId });
  const control = await getStudentRoadmapControl(pool, user.studentId);
  const schedDateStr =
    row.scheduled_date instanceof Date
      ? row.scheduled_date.toISOString().slice(0, 10)
      : String(row.scheduled_date).slice(0, 10);

  if (schedDateStr > control.todayDateStr) {
    throw new ForbiddenError('Assessment is locked until its assigned academic day arrives');
  }

  const isToday = schedDateStr === control.todayDateStr;
  const isPastDay = schedDateStr < control.todayDateStr;
  const answersRevealed = control.todayDateStr > schedDateStr;
  const [yr, mo, dy] = schedDateStr.split('-').map(Number);
  const nextDateObj = new Date(Date.UTC(yr || 2026, (mo || 1) - 1, (dy || 1) + 1));
  const answersRevealDate = nextDateObj.toISOString().slice(0, 10);

  const summary = mapAssessmentRow(row);
  const accessState = isToday ? 'OPEN_TODAY' : 'PAST_READ_ONLY';
  const canAttempt = isToday && !summary.attempt && String(row.status) !== 'COMPLETED';
  const canSubmit = canAttempt;
  const isReadOnly = !canAttempt;

  // Compute exact set of opened/attempted questions (strictly required for past read-only assessments)
  const openRows = await queryRows<RowDataPacket & { question_kind: 'MCQ' | 'CODING'; question_id: number }>(
    pool,
    'SELECT question_kind, question_id FROM assessment_question_opens WHERE assessment_id = ? AND student_id = ?',
    [assessmentId, user.studentId],
  );
  const openedMcqIds = new Set<number>(
    safeJsonParseLocal<number[]>(row.opened_mcq_ids_json, []).map(Number),
  );
  const openedCodingIds = new Set<number>(
    safeJsonParseLocal<number[]>(row.opened_coding_ids_json, []).map(Number),
  );
  for (const o of openRows) {
    if (o.question_kind === 'MCQ') openedMcqIds.add(Number(o.question_id));
    if (o.question_kind === 'CODING') openedCodingIds.add(Number(o.question_id));
  }

  const selectedMap = safeJsonParseLocal<Record<string, number>>(row.mcq_answers_json, {});
  for (const k of Object.keys(selectedMap)) {
    const numId = Number(k);
    if (Number.isInteger(numId) && numId > 0) openedMcqIds.add(numId);
  }
  const submittedCodingList = safeJsonParseLocal<
    Array<{ questionId: number; language: ProgrammingLanguage; sourceCode?: string }>
  >(row.coding_answers_json, []);
  for (const sc of submittedCodingList) {
    if (sc.questionId) openedCodingIds.add(Number(sc.questionId));
  }

  // Load coding questions (strictly WITHOUT reference_solution or hidden test cases)
  const cqRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT aq.id, acq.slot_order, t.name AS topic_name, aq.title, aq.description,
            aq.difficulty, aq.constraints_text, aq.time_limit_ms, aq.memory_limit_kb
     FROM assessment_coding_questions acq
     INNER JOIN ai_questions aq ON aq.id = acq.question_id AND aq.deleted_at IS NULL
     INNER JOIN topics t ON t.id = aq.topic_id
     WHERE acq.assessment_id = ?
     ORDER BY acq.slot_order ASC`,
    [assessmentId],
  );
  // Rule 2: For a past assessment, filter coding questions strictly to those opened/attempted
  const visibleCqRows = isPastDay
    ? cqRows.filter((q) => openedCodingIds.has(Number(q.id)))
    : cqRows;

  const qIds = visibleCqRows.map((q) => Number(q.id));
  const sampleMap = new Map<number, StudentContestQuestionDto['sampleTestCases']>();
  if (qIds.length > 0) {
    const ph = qIds.map(() => '?').join(',');
    const sampleRows = await queryRows<RowDataPacket>(
      pool,
      `SELECT id, question_id, input_data, expected_output
       FROM question_test_cases
       WHERE question_id IN (${ph}) AND is_hidden = 0
       ORDER BY id ASC`,
      qIds,
    );
    for (const tc of sampleRows) {
      const arr = sampleMap.get(Number(tc.question_id)) ?? [];
      arr.push({
        id: Number(tc.id),
        inputData: String(tc.input_data),
        expectedOutput: String(tc.expected_output),
      });
      sampleMap.set(Number(tc.question_id), arr);
    }
  }

  const codingQuestions: StudentContestQuestionDto[] = visibleCqRows.map((q) => ({
    id: Number(q.id),
    slotOrder: Number(q.slot_order),
    topicName: String(q.topic_name),
    title: String(q.title),
    description: String(q.description),
    difficulty: q.difficulty,
    constraintsText: String(q.constraints_text),
    timeLimitMs: Number(q.time_limit_ms),
    memoryLimitKb: Number(q.memory_limit_kb),
    sampleTestCases: sampleMap.get(Number(q.id)) ?? [],
  }));

  // Load MCQs (strictly WITHOUT correct_option_index or explanation on the assessment day!)
  const mcqRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference
     FROM mcq_questions
     WHERE assessment_id = ? AND review_status = 'APPROVED'
     ORDER BY id ASC`,
    [assessmentId],
  );
  const visibleMcqRows = isPastDay
    ? mcqRows.filter((m) => openedMcqIds.has(Number(m.id)))
    : mcqRows;

  const mcqs: McqQuestionDto[] = visibleMcqRows.map((m) => ({
    id: Number(m.id),
    difficulty: m.difficulty,
    questionText: String(m.question_text),
    options: safeJsonParseLocal<string[]>(m.options_json, []),
    sourceReference: m.source_reference ? String(m.source_reference) : null,
  }));

  // Rule 3: Backend strictly withholds correctOptionIndex, isCorrect, and explanation on assessment day!
  let mcqReview: AssessmentDetailDto['mcqReview'];
  if (summary.attempt || isPastDay) {
    mcqReview = visibleMcqRows.map((m) => {
      const mid = Number(m.id);
      const sel = selectedMap[String(mid)] ?? null;
      if (!answersRevealed) {
        return {
          mcqId: mid,
          questionText: String(m.question_text),
          selectedOption: sel,
        };
      }
      const correct = Number(m.correct_option_index);
      return {
        mcqId: mid,
        questionText: String(m.question_text),
        selectedOption: sel,
        correctOptionIndex: correct,
        isCorrect: sel === correct,
        explanation: String(m.explanation),
      };
    });
  }

  return {
    ...summary,
    accessState,
    canAttempt,
    canSubmit,
    isReadOnly,
    answersRevealed,
    answersRevealDate,
    mcqs,
    codingQuestions,
    submittedCodingAnswers:
      summary.attempt || isPastDay
        ? submittedCodingList
            .filter((c) => !isPastDay || openedCodingIds.has(Number(c.questionId)))
            .map((c) => ({
              questionId: Number(c.questionId),
              language: c.language,
              sourceCode: String(c.sourceCode ?? ''),
            }))
        : undefined,
    submittedMcqAnswers: summary.attempt || isPastDay ? selectedMap : undefined,
    mcqReview,
  };
}

export async function submitStudentAssessment(
  user: RequestUser,
  assessmentId: number,
  body: {
    mcqAnswers: Record<string, number>;
    codingAnswers: Array<{ questionId: number; language: ProgrammingLanguage; sourceCode: string }>;
  },
): Promise<AssessmentDetailDto> {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const membership = await getStudentBatchDept(user.studentId);
  if (!membership) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }

  const rows = await queryRows<RowDataPacket>(
    pool,
    'SELECT * FROM assessments WHERE id = ? LIMIT 1',
    [assessmentId],
  );
  const assess = rows[0];
  if (!assess) {
    throw new NotFoundError('Assessment not found');
  }
  if (
    Number(assess.batch_id) !== membership.batchId ||
    (assess.department_id !== null && Number(assess.department_id) !== membership.departmentId)
  ) {
    throw new ForbiddenError('You cannot submit to an assessment outside your batch/department');
  }

  if (assess.elective_course_code) {
    const reg = await getStudentRegisteredElectiveCodes(pool, membership.batchId, user.studentId);
    if (!reg.has(String(assess.elective_course_code).toUpperCase())) {
      throw new ForbiddenError('You are not registered for this elective assessment');
    }
  }
  if (!['APPROVED', 'PUBLISHED'].includes(String(assess.status))) {
    throw new ForbiddenError('Assessment is not open for submissions');
  }
  if (String(assess.validation_status) === 'FLAGGED') {
    throw new ForbiddenError('Assessment is flagged for correction and cannot accept submissions');
  }
  const control = await getStudentRoadmapControl(pool, user.studentId);
  const assessSchedDate =
    assess.scheduled_date instanceof Date
      ? assess.scheduled_date.toISOString().slice(0, 10)
      : String(assess.scheduled_date).slice(0, 10);
  // Rule 1: Assessment submissions are strictly allowed ONLY on the assigned academic day
  if (assessSchedDate !== control.todayDateStr) {
    throw new ForbiddenError(
      assessSchedDate > control.todayDateStr
        ? 'Cannot submit an assessment before its assigned academic day'
        : 'Past assessments are read-only and can no longer be resumed or submitted',
    );
  }

  await assertStudentExamNotBlocked(pool, user.studentId, { assessmentId });

  const existingAttempt = await queryRows<RowDataPacket>(
    pool,
    'SELECT id, is_blocked, attempt_status FROM assessment_attempts WHERE assessment_id = ? AND student_id = ? LIMIT 1',
    [assessmentId, user.studentId],
  );
  if (existingAttempt.length > 0) {
    throw new ConflictError('You have already submitted this assessment');
  }

  // Evaluate coding submissions outside transaction
  let codingScore = 0;
  let maxCodingScore = 0;

  const cqRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT acq.question_id, acq.max_score, aq.time_limit_ms, aq.memory_limit_kb
     FROM assessment_coding_questions acq
     INNER JOIN ai_questions aq ON aq.id = acq.question_id
     WHERE acq.assessment_id = ?`,
    [assessmentId],
  );
  for (const cq of cqRows) {
    maxCodingScore += Number(cq.max_score ?? 100);
    const submission = body.codingAnswers.find((a) => a.questionId === Number(cq.question_id));
    if (!submission) continue;
    const tcs = await queryRows<
      RowDataPacket & { id: number; input_data: string; expected_output: string; weight: number }
    >(
      pool,
      'SELECT id, input_data, expected_output, weight FROM question_test_cases WHERE question_id = ?',
      [cq.question_id],
    );
    if (tcs.length === 0) continue;

    const evals = await executeAgainstJudge0(
      submission.language,
      submission.sourceCode,
      Number(cq.time_limit_ms),
      Number(cq.memory_limit_kb),
      tcs.map((t) => ({
        testCaseId: Number(t.id),
        stdin: t.input_data,
        expectedOutput: t.expected_output,
      })),
    );
    const totalWeight = tcs.reduce((s, t) => s + Number(t.weight), 0);
    const passedSet = new Set(evals.filter((e) => e.passed).map((e) => e.testCaseId));
    const passedWeight = tcs
      .filter((t) => passedSet.has(Number(t.id)))
      .reduce((s, t) => s + Number(t.weight), 0);
    codingScore += totalWeight > 0 ? Math.round((passedWeight / totalWeight) * Number(cq.max_score ?? 100) * 100) / 100 : 0;
  }

  await withTransaction(async (conn) => {
    const mcqRows = await queryRows<
      RowDataPacket & { id: number; correct_option_index: number }
    >(
      conn,
      "SELECT id, correct_option_index FROM mcq_questions WHERE assessment_id = ? AND review_status = 'APPROVED'",
      [assessmentId],
    );

    let mcqCorrect = 0;
    for (const m of mcqRows) {
      if (body.mcqAnswers[String(m.id)] === Number(m.correct_option_index)) {
        mcqCorrect++;
      }
    }
    const maxMcqScore = mcqRows.length * 1;
    const mcqScore = mcqCorrect;
    const totalScore = codingScore + mcqScore;
    const maxScore = Math.max(1, maxCodingScore + maxMcqScore);
    const percentScore = Math.round((totalScore / maxScore) * 10000) / 100;
    const passed = percentScore >= Number(assess.passing_percent ?? 70) ? 1 : 0;

    const openedRows = await queryRows<RowDataPacket & { question_kind: 'MCQ' | 'CODING'; question_id: number }>(
      conn,
      'SELECT question_kind, question_id FROM assessment_question_opens WHERE assessment_id = ? AND student_id = ?',
      [assessmentId, user.studentId],
    );
    const openedMcqs = new Set<number>(
      openedRows.filter((o) => o.question_kind === 'MCQ').map((o) => Number(o.question_id)),
    );
    const openedCoding = new Set<number>(
      openedRows.filter((o) => o.question_kind === 'CODING').map((o) => Number(o.question_id)),
    );
    for (const k of Object.keys(body.mcqAnswers)) {
      const idNum = Number(k);
      if (Number.isInteger(idNum) && idNum > 0) openedMcqs.add(idNum);
    }
    for (const c of body.codingAnswers) {
      if (c.questionId) openedCoding.add(Number(c.questionId));
    }

    await executeStatement(
      conn,
      `INSERT INTO assessment_attempts
        (assessment_id, student_id, mcq_answers_json, opened_mcq_ids_json, coding_answers_json, opened_coding_ids_json, mcq_score, coding_score, total_score, max_score, percent_score, passed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        assessmentId,
        user.studentId,
        JSON.stringify(body.mcqAnswers),
        JSON.stringify(Array.from(openedMcqs)),
        JSON.stringify(
          body.codingAnswers.map((c) => ({
            questionId: c.questionId,
            language: c.language,
            sourceCode: c.sourceCode,
          })),
        ),
        JSON.stringify(Array.from(openedCoding)),
        mcqScore,
        codingScore,
        totalScore,
        maxScore,
        percentScore,
        passed,
      ],
    );

    await updateStreakInTx(conn, user.studentId!);

    await dispatchScopedNotification(conn, {
      batchId: Number(assess.batch_id),
      departmentId: assess.department_id ? Number(assess.department_id) : null,
      targetUserIds: [user.id],
      title: `Assessment Result Published: ${String(assess.title)}`,
      message: `Your submission was graded: ${totalScore}/${maxScore} (${percentScore}%) — ${passed ? 'PASSED' : 'NEEDS IMPROVEMENT'}.`,
      category: 'ASSESSMENT_RESULT',
      dedupeKey: `ASSESS_RESULT::${assessmentId}::S${user.studentId}`,
      createdById: null,
    });
  });

  return getStudentAssessmentDetail(user, assessmentId);
}
