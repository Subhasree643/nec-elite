import { RowDataPacket } from 'mysql2/promise';
import {
  SUBMISSION_VERDICT,
  type ProgrammingLanguage,
  type SubmissionVerdict,
} from '@nec-elite/constants';
import type { LeaderboardEntryDto, SubmissionDto } from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/errors';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  parsePaginationParams,
} from '../../utils/pagination';
import { executeAgainstJudge0 } from './judge0.client';
import { assertStudentExamNotBlocked } from '../proctoring/proctoring.service';

interface TestCaseRow extends RowDataPacket {
  id: number;
  input_data: string;
  expected_output: string;
  weight: number;
}

export async function submitContestSolution(
  user: RequestUser,
  body: {
    contestId: number;
    questionId: number;
    language: ProgrammingLanguage;
    sourceCode: string;
  },
): Promise<SubmissionDto> {
  if (!user.studentId || !user.batchId) {
    throw new ForbiddenError('Active student profile and batch assignment required');
  }

  const pool = getPool();
  await assertStudentExamNotBlocked(pool, user.studentId, { contestId: body.contestId });
  const contestRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT c.id, c.batch_id, c.status, c.start_time, c.end_time,
            aq.topic_id, aq.difficulty, aq.time_limit_ms, aq.memory_limit_kb, cq.max_score
     FROM contests c
     INNER JOIN contest_questions cq ON cq.contest_id = c.id AND cq.question_id = ?
     INNER JOIN ai_questions aq ON aq.id = cq.question_id AND aq.deleted_at IS NULL
     WHERE c.id = ? AND c.deleted_at IS NULL
     LIMIT 1`,
    [body.questionId, body.contestId],
  );
  const meta = contestRows[0];
  if (!meta) {
    throw new NotFoundError('Contest or question not found');
  }
  if (Number(meta.batch_id) !== user.batchId) {
    throw new ForbiddenError('You cannot submit to a contest outside your batch');
  }
  if (!['APPROVED', 'PUBLISHED'].includes(String(meta.status))) {
    throw new ConflictError('Contest is not open for submissions');
  }
  const now = Date.now();
  if (now < new Date(meta.start_time as Date).getTime()) {
    throw new ForbiddenError('Contest has not started yet');
  }
  if (now > new Date(meta.end_time as Date).getTime()) {
    throw new ConflictError('Contest submission window has closed');
  }

  const testCases = await queryRows<TestCaseRow>(
    pool,
    'SELECT id, input_data, expected_output, weight FROM question_test_cases WHERE question_id = ? ORDER BY id ASC',
    [body.questionId],
  );
  if (testCases.length === 0) {
    throw new ConflictError('Question has no configured test cases');
  }

  // Execute outside DB transaction so network I/O to Judge0 never holds row locks
  const evalOutputs = await executeAgainstJudge0(
    body.language,
    body.sourceCode,
    Number(meta.time_limit_ms),
    Number(meta.memory_limit_kb),
    testCases.map((tc) => ({
      testCaseId: Number(tc.id),
      stdin: tc.input_data,
      expectedOutput: tc.expected_output,
    })),
  );

  const totalWeight = testCases.reduce((sum, tc) => sum + Number(tc.weight), 0);
  const passedMap = new Map(evalOutputs.map((e) => [e.testCaseId, e]));
  let passedWeight = 0;
  let passedCount = 0;
  let maxTimeMs: number | null = null;
  let maxMemoryKb: number | null = null;
  let compileOutput: string | null = null;
  let runtimeError: string | null = null;
  let finalVerdict: SubmissionVerdict = SUBMISSION_VERDICT.ACCEPTED;

  for (const tc of testCases) {
    const out = passedMap.get(Number(tc.id));
    if (!out) continue;
    if (out.timeMs !== null) {
      maxTimeMs = maxTimeMs === null ? out.timeMs : Math.max(maxTimeMs, out.timeMs);
    }
    if (out.memoryKb !== null) {
      maxMemoryKb = maxMemoryKb === null ? out.memoryKb : Math.max(maxMemoryKb, out.memoryKb);
    }
    if (out.compileOutput && !compileOutput) compileOutput = out.compileOutput;
    if (out.runtimeError && !runtimeError) runtimeError = out.runtimeError;
    if (out.passed) {
      passedCount++;
      passedWeight += Number(tc.weight);
    } else if (finalVerdict === SUBMISSION_VERDICT.ACCEPTED) {
      finalVerdict = out.verdict;
    }
  }

  const maxScore = Number(meta.max_score ?? 100);
  const score =
    totalWeight > 0 ? Math.round(((passedWeight / totalWeight) * maxScore) * 100) / 100 : 0;

  return withTransaction(async (conn) => {
    const subRes = await executeStatement(
      conn,
      `INSERT INTO submissions
        (contest_id, student_id, question_id, language, source_code, verdict, score, passed_test_cases, total_test_cases, execution_time_ms, memory_used_kb, compile_output, runtime_error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        body.contestId,
        user.studentId,
        body.questionId,
        body.language,
        body.sourceCode,
        finalVerdict,
        score,
        passedCount,
        testCases.length,
        maxTimeMs,
        maxMemoryKb,
        compileOutput,
        runtimeError,
      ],
    );
    const submissionId = Number(subRes.insertId);

    for (const out of evalOutputs) {
      await executeStatement(
        conn,
        `INSERT INTO submission_test_results
          (submission_id, test_case_id, passed, status_description, execution_time_ms, memory_used_kb)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          submissionId,
          out.testCaseId,
          out.passed ? 1 : 0,
          out.statusDescription,
          out.timeMs,
          out.memoryKb,
        ],
      );
    }

    // Update topic metrics
    const isSolved = finalVerdict === SUBMISSION_VERDICT.ACCEPTED ? 1 : 0;
    await executeStatement(
      conn,
      `INSERT INTO student_topic_metrics (student_id, topic_id, attempted_count, solved_count, accuracy_percent)
       VALUES (?, ?, 1, ?, ?)
       ON DUPLICATE KEY UPDATE
         attempted_count = attempted_count + 1,
         solved_count = solved_count + VALUES(solved_count),
         accuracy_percent = ROUND(((solved_count + VALUES(solved_count)) / (attempted_count + 1)) * 100, 2)`,
      [user.studentId, meta.topic_id, isSolved, isSolved * 100],
    );

    // Update streak atomically
    await updateStreakInTx(conn, user.studentId!);

    // Allocate earned badges safely (UNIQUE constraint + INSERT IGNORE prevents duplicates)
    if (isSolved) {
      await awardBadgeByCode(conn, user.studentId!, 'FIRST_SOLVE');
      if (meta.difficulty === 'HARD') {
        await awardBadgeByCode(conn, user.studentId!, 'HARD_CRUSHER');
      }
    }

    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM submissions WHERE id = ?',
      [submissionId],
    );
    const r = rows[0]!;
    return {
      id: Number(r.id),
      contestId: Number(r.contest_id),
      questionId: Number(r.question_id),
      studentId: Number(r.student_id),
      language: r.language,
      verdict: r.verdict,
      score: Number(r.score),
      passedTestCases: Number(r.passed_test_cases),
      totalTestCases: Number(r.total_test_cases),
      executionTimeMs: r.execution_time_ms !== null ? Number(r.execution_time_ms) : null,
      memoryUsedKb: r.memory_used_kb !== null ? Number(r.memory_used_kb) : null,
      compileOutput: r.compile_output ? String(r.compile_output) : null,
      runtimeError: r.runtime_error ? String(r.runtime_error) : null,
      createdAt: new Date(r.created_at as Date).toISOString(),
    };
  });
}

export async function updateStreakInTx(
  conn: Parameters<typeof queryRows>[0],
  studentId: number,
) {
  const rows = await queryRows<
    RowDataPacket & { current_streak: number; longest_streak: number; last_activity_date: Date | string | null }
  >(
    conn,
    'SELECT current_streak, longest_streak, last_activity_date FROM student_streaks WHERE student_id = ? FOR UPDATE',
    [studentId],
  );

  const today = new Date().toISOString().slice(0, 10);
  const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);

  if (rows.length === 0) {
    await executeStatement(
      conn,
      'INSERT INTO student_streaks (student_id, current_streak, longest_streak, last_activity_date) VALUES (?, 1, 1, ?)',
      [studentId, today],
    );
    return { currentStreak: 1, longestStreak: 1, lastActivityDate: today };
  }

  const row = rows[0]!;
  const lastStr = row.last_activity_date
    ? row.last_activity_date instanceof Date
      ? row.last_activity_date.toISOString().slice(0, 10)
      : String(row.last_activity_date).slice(0, 10)
    : null;

  if (lastStr === today) {
    return {
      currentStreak: Number(row.current_streak),
      longestStreak: Number(row.longest_streak),
      lastActivityDate: today,
    };
  }

  const nextStreak = lastStr === yesterday ? Number(row.current_streak) + 1 : 1;
  const nextLongest = Math.max(Number(row.longest_streak), nextStreak);

  await executeStatement(
    conn,
    `UPDATE student_streaks
     SET current_streak = ?, longest_streak = ?, last_activity_date = ?, version = version + 1
     WHERE student_id = ?`,
    [nextStreak, nextLongest, today, studentId],
  );

  if (nextStreak >= 7) {
    await awardBadgeByCode(conn, studentId, 'STREAK_7');
  }

  return { currentStreak: nextStreak, longestStreak: nextLongest, lastActivityDate: today };
}

async function awardBadgeByCode(
  conn: Parameters<typeof queryRows>[0],
  studentId: number,
  code: string,
): Promise<void> {
  const badgeRows = await queryRows<RowDataPacket & { id: number }>(
    conn,
    'SELECT id FROM badges WHERE code = ? LIMIT 1',
    [code],
  );
  if (badgeRows[0]) {
    await executeStatement(
      conn,
      'INSERT IGNORE INTO student_badges (student_id, badge_id) VALUES (?, ?)',
      [studentId, badgeRows[0].id],
    );
  }
}

export async function listStudentSubmissions(studentId: number, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { createdAt: 'sub.created_at', id: 'sub.id', score: 'sub.score' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['sub.student_id = ?'];
  const values: unknown[] = [studentId];

  if (params.status) {
    conditions.push('sub.verdict = ?');
    values.push(params.status);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM submissions sub WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const cursor = decodeCursor((rawQuery as { cursor?: string })?.cursor);
  let sql = `
    SELECT sub.*, c.title AS contest_title, aq.title AS question_title
    FROM submissions sub
    INNER JOIN contests c ON c.id = sub.contest_id
    INNER JOIN ai_questions aq ON aq.id = sub.question_id
    WHERE ${where}
  `;
  const dataValues = [...values];

  if (cursor) {
    sql += ' AND (sub.created_at < ? OR (sub.created_at = ? AND sub.id < ?))';
    dataValues.push(new Date(cursor.createdAt), new Date(cursor.createdAt), cursor.id);
    sql += ' ORDER BY sub.created_at DESC, sub.id DESC LIMIT ?';
    dataValues.push(params.limit);
  } else {
    sql += ` ORDER BY ${params.sortColumn} ${params.sortOrder}, sub.id DESC LIMIT ? OFFSET ?`;
    dataValues.push(params.limit, params.offset);
  }

  const rows = await queryRows<RowDataPacket>(pool, sql, dataValues);
  const data: SubmissionDto[] = rows.map((r) => ({
    id: Number(r.id),
    contestId: Number(r.contest_id),
    contestTitle: String(r.contest_title),
    questionId: Number(r.question_id),
    questionTitle: String(r.question_title),
    studentId: Number(r.student_id),
    language: r.language,
    verdict: r.verdict,
    score: Number(r.score),
    passedTestCases: Number(r.passed_test_cases),
    totalTestCases: Number(r.total_test_cases),
    executionTimeMs: r.execution_time_ms !== null ? Number(r.execution_time_ms) : null,
    memoryUsedKb: r.memory_used_kb !== null ? Number(r.memory_used_kb) : null,
    compileOutput: r.compile_output ? String(r.compile_output) : null,
    runtimeError: r.runtime_error ? String(r.runtime_error) : null,
    createdAt: new Date(r.created_at as Date).toISOString(),
  }));

  const lastRow = rows[rows.length - 1];
  const nextCursor =
    rows.length === params.limit && lastRow
      ? encodeCursor(lastRow.created_at as Date, Number(lastRow.id))
      : null;

  return {
    data,
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords, nextCursor),
  };
}

export async function getContestLeaderboard(
  user: RequestUser,
  contestId: number,
  rawQuery: unknown,
) {
  const params = parsePaginationParams(rawQuery, { id: 's.id' }, 'id');
  const pool = getPool();
  const contestRows = await queryRows<
    RowDataPacket & { id: number; batch_id: number; leaderboard_publish_at: Date | null }
  >(
    pool,
    'SELECT id, batch_id, leaderboard_publish_at FROM contests WHERE id = ? AND deleted_at IS NULL',
    [contestId],
  );
  const contest = contestRows[0];
  if (!contest) {
    throw new NotFoundError('Contest not found');
  }
  if (user.role === 'STUDENT' && user.batchId !== Number(contest.batch_id)) {
    throw new ForbiddenError('Cannot view leaderboard for another batch');
  }

  const publishAtIso = contest.leaderboard_publish_at
    ? new Date(contest.leaderboard_publish_at).toISOString()
    : null;
  const isPublished =
    !contest.leaderboard_publish_at ||
    Date.now() >= new Date(contest.leaderboard_publish_at).getTime();

  // Section 10 rule: For Sunday auto-generated contests, students see leaderboard on Monday (next day).
  if (user.role === 'STUDENT' && !isPublished) {
    return {
      data: [],
      pagination: buildPaginationMeta(params.page, params.limit, 0),
      meta: {
        leaderboardPublishAt: publishAtIso,
        isPublished: false,
        message: 'Leaderboard will be published on Monday (next day after the Sunday contest).',
      },
    };
  }

  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(DISTINCT student_id) AS total
     FROM (
       SELECT student_id FROM submissions WHERE contest_id = ?
       UNION
       SELECT student_id FROM contest_mcq_submissions WHERE contest_id = ?
     ) participants`,
    [contestId, contestId],
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT p.student_id, s.roll_number, u.full_name, d.code AS department_code,
            COALESCE(coding.coding_score, 0) AS coding_score,
            COALESCE(coding.solved_count, 0) AS solved_count,
            COALESCE(coding.total_time_ms, 0) AS total_time_ms,
            COALESCE(cms.mcq_score, 0) AS mcq_score,
            (COALESCE(coding.coding_score, 0) + COALESCE(cms.mcq_score, 0)) AS total_score,
            CASE
              WHEN COALESCE(coding.solved_count, 0) > 0 AND cms.id IS NOT NULL THEN 'COMPLETED'
              ELSE 'IN_PROGRESS'
            END AS completion_status
     FROM (
       SELECT student_id FROM submissions WHERE contest_id = ?
       UNION
       SELECT student_id FROM contest_mcq_submissions WHERE contest_id = ?
     ) p
     INNER JOIN students s ON s.id = p.student_id
     INNER JOIN users u ON u.id = s.user_id
     INNER JOIN departments d ON d.id = s.department_id
     LEFT JOIN (
       SELECT student_id,
              SUM(best_score) AS coding_score,
              SUM(is_solved) AS solved_count,
              SUM(COALESCE(best_time, 0)) AS total_time_ms
       FROM (
         SELECT student_id, question_id,
                MAX(score) AS best_score,
                MAX(CASE WHEN verdict = 'ACCEPTED' THEN 1 ELSE 0 END) AS is_solved,
                MIN(execution_time_ms) AS best_time
         FROM submissions
         WHERE contest_id = ?
         GROUP BY student_id, question_id
       ) best
       GROUP BY student_id
     ) coding ON coding.student_id = p.student_id
     LEFT JOIN contest_mcq_submissions cms ON cms.contest_id = ? AND cms.student_id = p.student_id
     ORDER BY total_score DESC, solved_count DESC, total_time_ms ASC, p.student_id ASC
     LIMIT ? OFFSET ?`,
    [contestId, contestId, contestId, contestId, params.limit, params.offset],
  );

  const data: LeaderboardEntryDto[] = rows.map((r, idx) => ({
    rank: params.offset + idx + 1,
    studentId: Number(r.student_id),
    rollNumber: String(r.roll_number),
    fullName: String(r.full_name),
    departmentCode: String(r.department_code),
    codingScore: Number(r.coding_score ?? 0),
    mcqScore: Number(r.mcq_score ?? 0),
    totalScore: Number(r.total_score ?? 0),
    solvedCount: Number(r.solved_count ?? 0),
    totalTimeMs: Number(r.total_time_ms ?? 0),
    completionStatus: String(r.completion_status ?? 'IN_PROGRESS'),
  }));

  return {
    data,
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords),
    meta: {
      leaderboardPublishAt: publishAtIso,
      isPublished,
    },
  };
}
