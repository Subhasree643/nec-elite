import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { StudentElectiveRegistrationDto } from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { ForbiddenError, NotFoundError, ValidationError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';

export const ELECTIVE_COURSE_CATALOG: Array<{
  code: string;
  name: string;
  daysLabel: string;
  startDay: number;
  endDay: number;
}> = [
  {
    code: '23SH01E',
    name: 'Linear Algebra, Mathematical Logic and Set Theory',
    daysLabel: 'Days 54–57',
    startDay: 54,
    endDay: 57,
  },
  {
    code: '23SH02E',
    name: 'Linear Structures and Transformations',
    daysLabel: 'Days 58–60',
    startDay: 58,
    endDay: 60,
  },
  {
    code: '23SH03E',
    name: 'Number Theory',
    daysLabel: 'Days 61–63',
    startDay: 61,
    endDay: 63,
  },
  {
    code: '23SH06E',
    name: 'Principles of Discrete Mathematics',
    daysLabel: 'Days 64–66',
    startDay: 64,
    endDay: 66,
  },
];

const VALID_ELECTIVE_CODES = new Set(ELECTIVE_COURSE_CATALOG.map((e) => e.code));

export function extractElectiveCodeFromText(text?: string | null): string | null {
  if (!text) return null;
  const match = text.toUpperCase().match(/\b(23SH01E|23SH02E|23SH03E|23SH06E)\b/);
  return match ? match[1]! : null;
}

export function normalizeElectiveCodes(rawCodes: string[]): string[] {
  const out: string[] = [];
  for (const raw of rawCodes) {
    const code = raw.trim().toUpperCase();
    if (!code) continue;
    if (!VALID_ELECTIVE_CODES.has(code)) {
      throw new ValidationError(
        `Invalid elective code "${raw}". Valid electives: ${Array.from(VALID_ELECTIVE_CODES).join(', ')}`,
      );
    }
    if (!out.includes(code)) out.push(code);
  }
  return out;
}

export async function getStudentRegisteredElectiveCodes(
  executor: Parameters<typeof queryRows>[0],
  batchId: number,
  studentId: number,
): Promise<Set<string>> {
  const rows = await queryRows<RowDataPacket & { course_code: string }>(
    executor,
    `SELECT course_code
     FROM student_elective_registrations
     WHERE batch_id = ? AND student_id = ? AND status = 'REGISTERED'`,
    [batchId, studentId],
  );
  return new Set(rows.map((r) => String(r.course_code).toUpperCase()));
}

export async function upsertStudentElectivesInTx(
  conn: PoolConnection,
  params: {
    batchId: number;
    studentId: number;
    courseCodes: string[];
    source: 'EXCEL_IMPORT' | 'ADMIN_ASSIGNED' | 'STUDENT_SELECTED';
    assignedById: number | null;
  },
): Promise<void> {
  const normalized = normalizeElectiveCodes(params.courseCodes);
  const keepSet = new Set(normalized);

  const existing = await queryRows<RowDataPacket & { id: number; course_code: string }>(
    conn,
    'SELECT id, course_code FROM student_elective_registrations WHERE batch_id = ? AND student_id = ?',
    [params.batchId, params.studentId],
  );

  for (const row of existing) {
    const code = String(row.course_code).toUpperCase();
    if (!keepSet.has(code)) {
      await executeStatement(
        conn,
        `UPDATE student_elective_registrations
         SET status = 'DROPPED', source = ?, assigned_by_id = ?, updated_at = NOW()
         WHERE id = ?`,
        [params.source, params.assignedById, Number(row.id)],
      );
    }
  }

  for (const code of normalized) {
    await executeStatement(
      conn,
      `INSERT INTO student_elective_registrations
        (batch_id, student_id, course_code, status, source, assigned_by_id)
       VALUES (?, ?, ?, 'REGISTERED', ?, ?)
       ON DUPLICATE KEY UPDATE
         status = 'REGISTERED',
         source = VALUES(source),
         assigned_by_id = VALUES(assigned_by_id),
         updated_at = NOW()`,
      [params.batchId, params.studentId, code, params.source, params.assignedById],
    );
  }
}

async function fetchRegistrationsDto(
  executor: Parameters<typeof queryRows>[0],
  batchId: number,
  studentId: number,
): Promise<StudentElectiveRegistrationDto[]> {
  const rows = await queryRows<RowDataPacket>(
    executor,
    `SELECT ser.*
     FROM student_elective_registrations ser
     WHERE ser.batch_id = ? AND ser.student_id = ? AND ser.status = 'REGISTERED'
     ORDER BY ser.course_code ASC`,
    [batchId, studentId],
  );
  return rows.map((r) => {
    const code = String(r.course_code).toUpperCase();
    const meta = ELECTIVE_COURSE_CATALOG.find((e) => e.code === code);
    return {
      id: Number(r.id),
      batchId: Number(r.batch_id),
      studentId: Number(r.student_id),
      courseCode: code,
      courseName: meta?.name,
      daysLabel: meta?.daysLabel,
      status: r.status as 'REGISTERED' | 'DROPPED',
      source: r.source as 'EXCEL_IMPORT' | 'ADMIN_ASSIGNED' | 'STUDENT_SELECTED',
      createdAt: new Date(r.created_at as Date).toISOString(),
    };
  });
}

async function resolveStudentBatch(executor: Parameters<typeof queryRows>[0], studentId: number) {
  const rows = await queryRows<RowDataPacket & { batch_id: number }>(
    executor,
    `SELECT sba.batch_id
     FROM students s
     INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE s.id = ? AND s.deleted_at IS NULL
     LIMIT 1`,
    [studentId],
  );
  if (!rows[0]) return null;
  return Number(rows[0].batch_id);
}

export async function getMyElectives(user: RequestUser) {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  const pool = getPool();
  const batchId = await resolveStudentBatch(pool, user.studentId);
  const registrations = batchId ? await fetchRegistrationsDto(pool, batchId, user.studentId) : [];
  return {
    availableCodes: ELECTIVE_COURSE_CATALOG.map(({ code, name, daysLabel }) => ({
      code,
      name,
      daysLabel,
    })),
    registrations,
  };
}

export async function updateMyElectives(user: RequestUser, courseCodes: string[]) {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }
  return withTransaction(async (conn) => {
    const batchId = await resolveStudentBatch(conn, user.studentId!);
    if (!batchId) {
      throw new ForbiddenError('You must be assigned to an active batch before selecting electives');
    }
    await upsertStudentElectivesInTx(conn, {
      batchId,
      studentId: user.studentId!,
      courseCodes,
      source: 'STUDENT_SELECTED',
      assignedById: user.id,
    });
    return fetchRegistrationsDto(conn, batchId, user.studentId!);
  });
}

export async function listStudentElectives(actor: RequestUser, studentId: number) {
  const pool = getPool();
  const batchId = await resolveStudentBatch(pool, studentId);
  if (!batchId) {
    throw new NotFoundError('Student or active batch assignment not found');
  }
  if (actor.role === 'COORDINATOR') {
    assertBatchScope(actor, batchId);
  }
  return fetchRegistrationsDto(pool, batchId, studentId);
}

export async function assignStudentElectives(
  actor: RequestUser,
  studentId: number,
  courseCodes: string[],
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const batchId = await resolveStudentBatch(conn, studentId);
    if (!batchId) {
      throw new NotFoundError('Student or active batch assignment not found');
    }
    if (actor.role === 'COORDINATOR') {
      assertBatchScope(actor, batchId);
    }
    await upsertStudentElectivesInTx(conn, {
      batchId,
      studentId,
      courseCodes,
      source: 'ADMIN_ASSIGNED',
      assignedById: actor.id,
    });
    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_ELECTIVES_UPDATED',
      entityType: 'STUDENT',
      entityId: studentId,
      details: { batchId, courseCodes },
      ipAddress,
    });
    return fetchRegistrationsDto(conn, batchId, studentId);
  });
}

export async function bulkAssignElectives(
  actor: RequestUser,
  body: { batchId: number; studentIds: number[]; courseCodes: string[] },
  ipAddress: string | null,
) {
  if (actor.role === 'COORDINATOR') {
    assertBatchScope(actor, body.batchId);
  }
  return withTransaction(async (conn) => {
    let updatedCount = 0;
    for (const sid of body.studentIds) {
      await upsertStudentElectivesInTx(conn, {
        batchId: body.batchId,
        studentId: sid,
        courseCodes: body.courseCodes,
        source: 'ADMIN_ASSIGNED',
        assignedById: actor.id,
      });
      updatedCount++;
    }
    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BULK_ELECTIVES_UPDATED',
      entityType: 'BATCH',
      entityId: body.batchId,
      details: { studentIds: body.studentIds, courseCodes: body.courseCodes },
      ipAddress,
    });
    return { updatedCount };
  });
}
