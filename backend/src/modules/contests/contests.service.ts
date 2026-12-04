import { RowDataPacket } from 'mysql2/promise';
import { CONTEST_COMPOSITION, CONTEST_STATUS } from '@nec-elite/constants';
import type {
  ContestDetailForStudentDto,
  ContestDto,
  StudentContestQuestionDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../utils/errors';
import {
  buildPaginationMeta,
  escapeLikePattern,
  parsePaginationParams,
} from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';
import { sendBatchNotification } from '../notifications/notifications.service';

interface ContestRow extends RowDataPacket {
  id: number;
  batch_id: number;
  batch_name: string;
  title: string;
  description: string;
  status: ContestDto['status'];
  start_time: Date;
  end_time: Date;
  version: number;
  created_at: Date;
  question_count: number;
  medium_count: number;
  hard_count: number;
}

function mapContestRow(r: ContestRow): ContestDto {
  return {
    id: Number(r.id),
    batchId: Number(r.batch_id),
    batchName: r.batch_name,
    title: r.title,
    description: r.description,
    status: r.status,
    startTime: new Date(r.start_time).toISOString(),
    endTime: new Date(r.end_time).toISOString(),
    questionCount: Number(r.question_count ?? 0),
    mediumCount: Number(r.medium_count ?? 0),
    hardCount: Number(r.hard_count ?? 0),
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function generateWeeklyContest(
  actor: RequestUser,
  body: {
    batchId: number;
    title: string;
    description: string;
    startTime: string;
    endTime: string;
  },
  ipAddress: string | null,
): Promise<ContestDto> {
  const start = new Date(body.startTime);
  const end = new Date(body.endTime);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end <= start) {
    throw new ValidationError('endTime must be strictly after startTime');
  }

  return withTransaction(async (conn) => {
    const batchRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT id FROM batches WHERE id = ? AND deleted_at IS NULL',
      [body.batchId],
    );
    if (batchRows.length === 0) {
      throw new NotFoundError('Target batch not found');
    }

    const mediumRows = await queryRows<RowDataPacket & { id: number }>(
      conn,
      `SELECT id FROM ai_questions
       WHERE review_status = 'APPROVED' AND difficulty = 'MEDIUM' AND deleted_at IS NULL
       ORDER BY id DESC LIMIT ?`,
      [CONTEST_COMPOSITION.REQUIRED_MEDIUM_COUNT],
    );
    const hardRows = await queryRows<RowDataPacket & { id: number }>(
      conn,
      `SELECT id FROM ai_questions
       WHERE review_status = 'APPROVED' AND difficulty = 'HARD' AND deleted_at IS NULL
       ORDER BY id DESC LIMIT ?`,
      [CONTEST_COMPOSITION.REQUIRED_HARD_COUNT],
    );

    if (
      mediumRows.length < CONTEST_COMPOSITION.REQUIRED_MEDIUM_COUNT ||
      hardRows.length < CONTEST_COMPOSITION.REQUIRED_HARD_COUNT
    ) {
      throw new ConflictError(
        'Cannot generate contest: at least 2 APPROVED Medium and 2 APPROVED Hard AI questions are required',
      );
    }

    const res = await executeStatement(
      conn,
      `INSERT INTO contests (batch_id, title, description, status, start_time, end_time, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        body.batchId,
        body.title,
        body.description,
        CONTEST_STATUS.PENDING_APPROVAL,
        start,
        end,
        actor.id,
      ],
    );
    const contestId = Number(res.insertId);

    const selected = [...mediumRows, ...hardRows];
    for (let idx = 0; idx < selected.length; idx++) {
      await executeStatement(
        conn,
        'INSERT INTO contest_questions (contest_id, question_id, slot_order, max_score) VALUES (?, ?, ?, 100)',
        [contestId, selected[idx]!.id, idx + 1],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CONTEST_GENERATED',
      entityType: 'CONTEST',
      entityId: contestId,
      details: { batchId: body.batchId, questionIds: selected.map((q) => q.id) },
      ipAddress,
    });

    const created = await fetchContestById(conn, contestId);
    return created!;
  });
}

async function fetchContestById(
  executor: Parameters<typeof queryRows>[0],
  contestId: number,
): Promise<ContestDto | null> {
  const rows = await queryRows<ContestRow>(
    executor,
    `SELECT c.*, b.name AS batch_name,
            COUNT(cq.id) AS question_count,
            SUM(CASE WHEN aq.difficulty = 'MEDIUM' THEN 1 ELSE 0 END) AS medium_count,
            SUM(CASE WHEN aq.difficulty = 'HARD' THEN 1 ELSE 0 END) AS hard_count
     FROM contests c
     INNER JOIN batches b ON b.id = c.batch_id
     LEFT JOIN contest_questions cq ON cq.contest_id = c.id
     LEFT JOIN ai_questions aq ON aq.id = cq.question_id
     WHERE c.id = ? AND c.deleted_at IS NULL
     GROUP BY c.id`,
    [contestId],
  );
  return rows[0] ? mapContestRow(rows[0]) : null;
}

export async function reviewContest(
  actor: RequestUser,
  contestId: number,
  body: { decision: 'APPROVED' | 'REJECTED'; reason?: string; version: number },
  ipAddress: string | null,
): Promise<ContestDto> {
  return withTransaction(async (conn) => {
    const existing = await fetchContestById(conn, contestId);
    if (!existing) {
      throw new NotFoundError('Contest not found');
    }
    if (
      body.decision === 'APPROVED' &&
      (existing.mediumCount !== CONTEST_COMPOSITION.REQUIRED_MEDIUM_COUNT ||
        existing.hardCount !== CONTEST_COMPOSITION.REQUIRED_HARD_COUNT)
    ) {
      throw new ConflictError('Contest must contain exactly 2 Medium and 2 Hard questions');
    }

    const res = await executeStatement(
      conn,
      `UPDATE contests
       SET status = ?, approved_by_id = ?, approved_at = NOW(), rejection_reason = ?, version = version + 1
       WHERE id = ? AND version = ? AND deleted_at IS NULL`,
      [
        body.decision,
        actor.id,
        body.decision === 'REJECTED' ? body.reason ?? 'Rejected by admin' : null,
        contestId,
        body.version,
      ],
    );
    if (res.affectedRows === 0) {
      throw new VersionConflictError('Contest was modified concurrently');
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: `CONTEST_${body.decision}`,
      entityType: 'CONTEST',
      entityId: contestId,
      details: body,
      ipAddress,
    });

    return (await fetchContestById(conn, contestId))!;
  });
}

export async function publishContest(
  actor: RequestUser,
  contestId: number,
  version: number,
  ipAddress: string | null,
): Promise<ContestDto> {
  return withTransaction(async (conn) => {
    const existing = await fetchContestById(conn, contestId);
    if (!existing) {
      throw new NotFoundError('Contest not found');
    }
    if (existing.status !== CONTEST_STATUS.APPROVED) {
      throw new ConflictError('Only APPROVED contests can be published');
    }
    if (
      existing.mediumCount !== CONTEST_COMPOSITION.REQUIRED_MEDIUM_COUNT ||
      existing.hardCount !== CONTEST_COMPOSITION.REQUIRED_HARD_COUNT
    ) {
      throw new ConflictError('Contest must have exactly 2 Medium and 2 Hard questions');
    }

    const res = await executeStatement(
      conn,
      `UPDATE contests SET status = 'PUBLISHED', version = version + 1
       WHERE id = ? AND version = ? AND status = 'APPROVED'`,
      [contestId, version],
    );
    if (res.affectedRows === 0) {
      throw new VersionConflictError('Contest state or version changed concurrently');
    }

    await sendBatchNotification(conn, {
      batchId: existing.batchId,
      title: `New Weekly Contest: ${existing.title}`,
      message: `Contest scheduled from ${existing.startTime} to ${existing.endTime}.`,
      category: 'CONTEST_PUBLISHED',
      createdById: actor.id,
    });

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'CONTEST_PUBLISHED',
      entityType: 'CONTEST',
      entityId: contestId,
      details: { batchId: existing.batchId },
      ipAddress,
    });

    return (await fetchContestById(conn, contestId))!;
  });
}

export async function listContests(user: RequestUser, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { id: 'c.id', startTime: 'c.start_time', createdAt: 'c.created_at' },
    'startTime',
  );
  const pool = getPool();
  const conditions = ['c.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (user.role === 'STUDENT') {
    if (!user.batchId) {
      return { data: [], pagination: buildPaginationMeta(params.page, params.limit, 0) };
    }
    conditions.push('c.batch_id = ?');
    values.push(user.batchId);
    // Students only see contests after approval/publication and at/after scheduled start_time
    conditions.push("c.status IN ('APPROVED', 'PUBLISHED', 'COMPLETED')");
    conditions.push('c.start_time <= NOW()');
  } else {
    if (params.batchId) {
      conditions.push('c.batch_id = ?');
      values.push(params.batchId);
    }
    if (params.status) {
      conditions.push('c.status = ?');
      values.push(params.status);
    }
  }

  if (params.search) {
    conditions.push('(c.title LIKE ? OR b.name LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM contests c INNER JOIN batches b ON b.id = c.batch_id WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<ContestRow>(
    pool,
    `SELECT c.*, b.name AS batch_name,
            COUNT(cq.id) AS question_count,
            SUM(CASE WHEN aq.difficulty = 'MEDIUM' THEN 1 ELSE 0 END) AS medium_count,
            SUM(CASE WHEN aq.difficulty = 'HARD' THEN 1 ELSE 0 END) AS hard_count
     FROM contests c
     INNER JOIN batches b ON b.id = c.batch_id
     LEFT JOIN contest_questions cq ON cq.contest_id = c.id
     LEFT JOIN ai_questions aq ON aq.id = cq.question_id
     WHERE ${where}
     GROUP BY c.id
     ORDER BY ${params.sortColumn} ${params.sortOrder}, c.id DESC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  return {
    data: rows.map(mapContestRow),
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords),
  };
}

/** Strictly strips reference_solution and hidden test cases (is_hidden = 1) */
export async function getStudentContestDetail(
  user: RequestUser,
  contestId: number,
): Promise<ContestDetailForStudentDto> {
  if (!user.batchId) {
    throw new ForbiddenError('Student is not assigned to an active batch');
  }
  const pool = getPool();
  const contest = await fetchContestById(pool, contestId);
  if (!contest) {
    throw new NotFoundError('Contest not found');
  }
  if (contest.batchId !== user.batchId) {
    throw new ForbiddenError('Contest does not belong to your batch');
  }
  if (
    !['APPROVED', 'PUBLISHED', 'COMPLETED'].includes(contest.status) ||
    new Date(contest.startTime).getTime() > Date.now()
  ) {
    throw new ForbiddenError('Contest is not yet available for students');
  }

  const qRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT aq.id, cq.slot_order, t.name AS topic_name, aq.title, aq.description,
            aq.difficulty, aq.constraints_text, aq.time_limit_ms, aq.memory_limit_kb
     FROM contest_questions cq
     INNER JOIN ai_questions aq ON aq.id = cq.question_id
     INNER JOIN topics t ON t.id = aq.topic_id
     WHERE cq.contest_id = ?
     ORDER BY cq.slot_order ASC`,
    [contestId],
  );

  const qIds = qRows.map((q) => Number(q.id));
  const sampleMap = new Map<number, StudentContestQuestionDto['sampleTestCases']>();
  if (qIds.length > 0) {
    const placeholders = qIds.map(() => '?').join(',');
    const sampleRows = await queryRows<RowDataPacket>(
      pool,
      `SELECT id, question_id, input_data, expected_output
       FROM question_test_cases
       WHERE question_id IN (${placeholders}) AND is_hidden = 0
       ORDER BY id ASC`,
      qIds,
    );
    for (const tc of sampleRows) {
      const list = sampleMap.get(Number(tc.question_id)) ?? [];
      list.push({
        id: Number(tc.id),
        inputData: String(tc.input_data),
        expectedOutput: String(tc.expected_output),
      });
      sampleMap.set(Number(tc.question_id), list);
    }
  }

  const questions: StudentContestQuestionDto[] = qRows.map((q) => ({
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

  return {
    ...contest,
    questions,
  };
}
