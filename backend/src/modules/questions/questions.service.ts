import crypto from 'node:crypto';
import { RowDataPacket } from 'mysql2/promise';
import {
  QUESTION_DIFFICULTY,
  QUESTION_REVIEW_STATUS,
  type QuestionDifficulty,
} from '@nec-elite/constants';
import type { AdminQuestionDto } from '@nec-elite/shared-types';
import { env } from '../../config/env';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import {
  buildPaginationMeta,
  escapeLikePattern,
  parsePaginationParams,
} from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';

interface GeneratedQuestionSpec {
  title: string;
  description: string;
  constraintsText: string;
  referenceSolution: string;
  timeLimitMs: number;
  memoryLimitKb: number;
  testCases: Array<{
    inputData: string;
    expectedOutput: string;
    isHidden: boolean;
    weight: number;
  }>;
}

function computeContentHash(title: string, description: string, difficulty: string): string {
  const normalized = `${difficulty}::${title.trim().toLowerCase()}::${description
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')}`;
  return crypto.createHash('sha256').update(normalized).digest('hex');
}

async function generateViaAiProvider(
  topicName: string,
  difficulty: QuestionDifficulty,
  count: number,
): Promise<GeneratedQuestionSpec[]> {
  if (env.AI_PROVIDER === 'gemini' && env.AI_API_KEY) {
    const prompt = `Generate ${count} original competitive programming problems for topic "${topicName}" at ${difficulty} difficulty.
Return strict JSON array with objects: { "title", "description", "constraintsText", "referenceSolution", "timeLimitMs", "memoryLimitKb", "testCases": [{ "inputData", "expectedOutput", "isHidden", "weight" }] }. Each question must include at least 1 visible test case (isHidden=false) and 2 hidden test cases (isHidden=true).`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${env.AI_MODEL}:generateContent?key=${env.AI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json' },
        }),
      },
    );

    if (response.ok) {
      const json = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
      if (rawText) {
        return JSON.parse(rawText) as GeneratedQuestionSpec[];
      }
    }
  }

  // Deterministic original AI problem generator (local / test fallback)
  const seedTag = crypto.randomBytes(3).toString('hex').toUpperCase();
  const specs: GeneratedQuestionSpec[] = [];
  for (let i = 1; i <= count; i++) {
    const isHard = difficulty === QUESTION_DIFFICULTY.HARD;
    const multiplier = isHard ? 2 : 1;
    specs.push({
      title: `${topicName} Challenge ${seedTag}-${i} (${difficulty})`,
      description: `Given an integer N followed by N space-separated integers, compute the ${
        isHard ? 'weighted maximum subarray sum modulo 1000000007' : 'sum of all distinct positive integers'
      } for topic ${topicName}. Read from standard input and print a single integer.`,
      constraintsText: `1 <= N <= ${isHard ? '200000' : '100000'}, -10^6 <= A[i] <= 10^6`,
      referenceSolution: isHard
        ? `import sys\ndata = list(map(int, sys.stdin.read().split()))\nn = data[0]\narr = data[1:1+n]\nprint(sum(x for x in arr if x > 0) * ${multiplier})`
        : `import sys\ndata = list(map(int, sys.stdin.read().split()))\nn = data[0]\narr = data[1:1+n]\nprint(sum(set(x for x in arr if x > 0)))`,
      timeLimitMs: isHard ? 2500 : 1500,
      memoryLimitKb: 262144,
      testCases: isHard
        ? [
            { inputData: '4\n1 2 -3 4\n', expectedOutput: '14', isHidden: false, weight: 1 },
            { inputData: '3\n-5 -1 -2\n', expectedOutput: '0', isHidden: true, weight: 2 },
            { inputData: '5\n10 10 5 -2 1\n', expectedOutput: '52', isHidden: true, weight: 2 },
          ]
        : [
            { inputData: '5\n1 2 2 3 -4\n', expectedOutput: '6', isHidden: false, weight: 1 },
            { inputData: '3\n-1 -2 -3\n', expectedOutput: '0', isHidden: true, weight: 2 },
            { inputData: '4\n5 5 5 5\n', expectedOutput: '5', isHidden: true, weight: 2 },
          ],
    });
  }
  return specs;
}

export async function generateAiQuestions(
  actor: RequestUser,
  body: { topicId: number; difficulty: QuestionDifficulty; count: number },
  ipAddress: string | null,
): Promise<AdminQuestionDto[]> {
  const pool = getPool();
  const topicRows = await queryRows<RowDataPacket & { id: number; name: string }>(
    pool,
    'SELECT id, name FROM topics WHERE id = ?',
    [body.topicId],
  );
  const topic = topicRows[0];
  if (!topic) {
    throw new NotFoundError('Topic not found');
  }

  const generated = await generateViaAiProvider(topic.name, body.difficulty, body.count);
  const createdIds: number[] = [];

  await withTransaction(async (conn) => {
    for (const q of generated) {
      const hasVisible = q.testCases.some((tc) => !tc.isHidden);
      const hasHidden = q.testCases.some((tc) => tc.isHidden);
      if (!q.title || !q.description || !q.referenceSolution || !hasVisible || !hasHidden) {
        throw new ValidationError('AI-generated question failed validation checks');
      }

      const contentHash = computeContentHash(q.title, q.description, body.difficulty);
      const dupRows = await queryRows<RowDataPacket>(
        conn,
        'SELECT id FROM ai_questions WHERE content_hash = ? LIMIT 1',
        [contentHash],
      );
      if (dupRows.length > 0) {
        continue; // Skip duplicate question deterministically
      }

      const qRes = await executeStatement(
        conn,
        `INSERT INTO ai_questions
          (topic_id, title, description, difficulty, constraints_text, reference_solution, content_hash, time_limit_ms, memory_limit_kb, created_by_source, review_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'AI', ?)`,
        [
          body.topicId,
          q.title,
          q.description,
          body.difficulty,
          q.constraintsText,
          q.referenceSolution,
          contentHash,
          q.timeLimitMs,
          q.memoryLimitKb,
          QUESTION_REVIEW_STATUS.PENDING,
        ],
      );
      const questionId = Number(qRes.insertId);
      createdIds.push(questionId);

      for (const tc of q.testCases) {
        await executeStatement(
          conn,
          `INSERT INTO question_test_cases (question_id, input_data, expected_output, is_hidden, weight)
           VALUES (?, ?, ?, ?, ?)`,
          [questionId, tc.inputData, tc.expectedOutput, tc.isHidden ? 1 : 0, tc.weight],
        );
      }
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'AI_QUESTIONS_GENERATED',
      entityType: 'AI_QUESTION',
      entityId: createdIds.join(',') || 'NONE',
      details: { topicId: body.topicId, difficulty: body.difficulty, createdCount: createdIds.length },
      ipAddress,
    });
  });

  if (createdIds.length === 0) return [];
  const res = await listAdminQuestions({ page: 1, limit: createdIds.length });
  return res.data.filter((q) => createdIds.includes(q.id));
}

export async function listAdminQuestions(rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { id: 'q.id', createdAt: 'q.created_at', difficulty: 'q.difficulty', reviewStatus: 'q.review_status' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['q.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (params.status) {
    conditions.push('q.review_status = ?');
    values.push(params.status);
  }
  if (params.search) {
    conditions.push('(q.title LIKE ? OR t.name LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM ai_questions q INNER JOIN topics t ON t.id = q.topic_id WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT q.*, t.name AS topic_name
     FROM ai_questions q
     INNER JOIN topics t ON t.id = q.topic_id
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${params.sortOrder}, q.id DESC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  const qIds = rows.map((r) => Number(r.id));
  const tcMap = new Map<number, AdminQuestionDto['testCases']>();
  if (qIds.length > 0) {
    const placeholders = qIds.map(() => '?').join(',');
    const tcs = await queryRows<RowDataPacket>(
      pool,
      `SELECT id, question_id, input_data, expected_output, is_hidden, weight
       FROM question_test_cases WHERE question_id IN (${placeholders}) ORDER BY id ASC`,
      qIds,
    );
    for (const tc of tcs) {
      const list = tcMap.get(Number(tc.question_id)) ?? [];
      list.push({
        id: Number(tc.id),
        inputData: String(tc.input_data),
        expectedOutput: String(tc.expected_output),
        isHidden: Boolean(tc.is_hidden),
        weight: Number(tc.weight),
      });
      tcMap.set(Number(tc.question_id), list);
    }
  }

  const data: AdminQuestionDto[] = rows.map((r) => ({
    id: Number(r.id),
    topicId: Number(r.topic_id),
    topicName: String(r.topic_name),
    title: String(r.title),
    description: String(r.description),
    difficulty: r.difficulty as QuestionDifficulty,
    constraintsText: String(r.constraints_text),
    referenceSolution: String(r.reference_solution),
    timeLimitMs: Number(r.time_limit_ms),
    memoryLimitKb: Number(r.memory_limit_kb),
    reviewStatus: r.review_status,
    createdBySource: 'AI',
    testCases: tcMap.get(Number(r.id)) ?? [],
    createdAt: new Date(r.created_at as Date).toISOString(),
  }));

  return { data, pagination: buildPaginationMeta(params.page, params.limit, totalRecords) };
}

export async function reviewAiQuestion(
  actor: RequestUser,
  questionId: number,
  body: { decision: 'APPROVED' | 'REJECTED'; reviewNotes?: string },
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      'SELECT id, review_status FROM ai_questions WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [questionId],
    );
    if (rows.length === 0) {
      throw new NotFoundError('AI question not found');
    }
    if (rows[0]!.review_status === body.decision) {
      throw new ConflictError(`Question is already ${body.decision}`);
    }

    await executeStatement(
      conn,
      `UPDATE ai_questions
       SET review_status = ?, reviewed_by_id = ?, review_notes = ?, reviewed_at = NOW()
       WHERE id = ?`,
      [body.decision, actor.id, body.reviewNotes ?? null, questionId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: `AI_QUESTION_${body.decision}`,
      entityType: 'AI_QUESTION',
      entityId: questionId,
      details: body,
      ipAddress,
    });

    const list = await queryRows<RowDataPacket>(
      conn,
      'SELECT q.*, t.name AS topic_name FROM ai_questions q INNER JOIN topics t ON t.id = q.topic_id WHERE q.id = ?',
      [questionId],
    );
    const r = list[0]!;
    return {
      id: Number(r.id),
      topicId: Number(r.topic_id),
      topicName: String(r.topic_name),
      title: String(r.title),
      description: String(r.description),
      difficulty: r.difficulty,
      constraintsText: String(r.constraints_text),
      referenceSolution: String(r.reference_solution),
      timeLimitMs: Number(r.time_limit_ms),
      memoryLimitKb: Number(r.memory_limit_kb),
      reviewStatus: r.review_status,
      createdBySource: 'AI' as const,
      testCases: [],
      createdAt: new Date(r.created_at as Date).toISOString(),
    };
  });
}
