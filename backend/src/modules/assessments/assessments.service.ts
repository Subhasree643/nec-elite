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
import { dispatchScopedNotification } from '../notifications/notification-dispatcher.service';
import { executeAgainstJudge0 } from '../submissions/judge0.client';
import { updateStreakInTx } from '../submissions/submissions.service';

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
  // Dual visibility conditions + Strict Saturday-Only APS Test visibility using batch timezone (Asia/Kolkata)
  const conditions = [
    'a.batch_id = ?',
    '(a.department_id IS NULL OR a.department_id = ?)',
    "a.status IN ('PUBLISHED', 'COMPLETED', 'APPROVED')",
    "a.validation_status = 'VALID'",
    `(
      (a.assessment_kind = 'SATURDAY_APTITUDE' AND ((a.scheduled_date = ? AND ? = 1) OR aa.id IS NOT NULL))
      OR
      (a.assessment_kind <> 'SATURDAY_APTITUDE' AND a.scheduled_date <= ?)
    )`,
  ];
  const values: unknown[] = [
    membership.batchId,
    membership.departmentId,
    control.todayDateStr,
    control.isSaturday ? 1 : 0,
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
            aa.max_score, aa.percent_score, aa.passed, aa.submitted_at
     FROM assessments a
     LEFT JOIN departments d ON d.id = a.department_id
     LEFT JOIN assessment_attempts aa ON aa.assessment_id = a.id AND aa.student_id = ?
     WHERE ${conditions.join(' AND ')}
     ORDER BY a.academic_day_number ASC, a.id ASC`,
    [user.studentId, ...values],
  );

  return rows.map(mapAssessmentRow);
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
            aa.id AS attempt_id, aa.mcq_answers_json, aa.mcq_score, aa.coding_score,
            aa.total_score, aa.max_score, aa.percent_score, aa.passed, aa.submitted_at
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

  if (!['APPROVED', 'PUBLISHED', 'COMPLETED'].includes(String(row.status))) {
    throw new ForbiddenError('This assessment has not been approved yet');
  }
  if (String(row.validation_status) === 'FLAGGED') {
    throw new ForbiddenError('This assessment is flagged for validation correction');
  }
  const control = await getStudentRoadmapControl(pool, user.studentId);
  const schedDateStr =
    row.scheduled_date instanceof Date
      ? row.scheduled_date.toISOString().slice(0, 10)
      : String(row.scheduled_date).slice(0, 10);

  if (row.assessment_kind === 'SATURDAY_APTITUDE') {
    if (!row.attempt_id && (schedDateStr !== control.todayDateStr || !control.isSaturday)) {
      throw new ForbiddenError(
        'APS assessment is only accessible to students on its scheduled Saturday',
      );
    }
  } else if (schedDateStr > control.todayDateStr) {
    throw new ForbiddenError('Assessment is locked until its scheduled calendar date arrives');
  }

  const summary = mapAssessmentRow(row);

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
  const qIds = cqRows.map((q) => Number(q.id));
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

  const codingQuestions: StudentContestQuestionDto[] = cqRows.map((q) => ({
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

  // Load MCQs (strictly WITHOUT correct_option_index or explanation before submission)
  const mcqRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference
     FROM mcq_questions
     WHERE assessment_id = ? AND review_status = 'APPROVED'
     ORDER BY id ASC`,
    [assessmentId],
  );

  const mcqs: McqQuestionDto[] = mcqRows.map((m) => ({
    id: Number(m.id),
    difficulty: m.difficulty,
    questionText: String(m.question_text),
    options:
      typeof m.options_json === 'string'
        ? (JSON.parse(m.options_json) as string[])
        : (m.options_json as string[]),
    sourceReference: m.source_reference ? String(m.source_reference) : null,
  }));

  let mcqReview: AssessmentDetailDto['mcqReview'];
  if (summary.attempt) {
    const selectedMap = row.mcq_answers_json
      ? typeof row.mcq_answers_json === 'string'
        ? (JSON.parse(row.mcq_answers_json) as Record<string, number>)
        : (row.mcq_answers_json as Record<string, number>)
      : {};
    mcqReview = mcqRows.map((m) => {
      const sel = selectedMap[String(m.id)] ?? null;
      const correct = Number(m.correct_option_index);
      return {
        mcqId: Number(m.id),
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
    mcqs,
    codingQuestions,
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
  if (assess.assessment_kind === 'SATURDAY_APTITUDE') {
    if (assessSchedDate !== control.todayDateStr || !control.isSaturday) {
      throw new ForbiddenError(
        'APS assessment submissions are only permitted on the scheduled Saturday',
      );
    }
  } else if (assessSchedDate > control.todayDateStr) {
    throw new ForbiddenError('Cannot submit an assessment before its scheduled calendar date');
  }

  const existingAttempt = await queryRows<RowDataPacket>(
    pool,
    'SELECT id FROM assessment_attempts WHERE assessment_id = ? AND student_id = ? LIMIT 1',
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

    await executeStatement(
      conn,
      `INSERT INTO assessment_attempts
        (assessment_id, student_id, mcq_answers_json, coding_answers_json, mcq_score, coding_score, total_score, max_score, percent_score, passed)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        assessmentId,
        user.studentId,
        JSON.stringify(body.mcqAnswers),
        JSON.stringify(body.codingAnswers.map((c) => ({ questionId: c.questionId, language: c.language }))),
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
