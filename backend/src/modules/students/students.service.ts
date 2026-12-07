import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { DEFAULT_STUDENT_PASSWORD, ROLES, USER_STATUS } from '@nec-elite/constants';
import type {
  IssuedStudentCredentialDto,
  StudentCreatedResponseDto,
  StudentDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { NotFoundError, VersionConflictError } from '../../utils/errors';
import {
  buildPaginationMeta,
  escapeLikePattern,
  parsePaginationParams,
} from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';
import { sendStudentActivationEmail } from '../auth/mailer.service';
import {
  allocateExistingCurriculumToStudentInTx,
  deriveRollNumberFromEmail,
  formatStudentDisplayName,
} from './student-identity';

interface StudentRow extends RowDataPacket {
  id: number;
  user_id: number;
  roll_number: string;
  email: string;
  full_name: string;
  avatar_data?: string | null;
  phone: string | null;
  department_id: number;
  department_code: string;
  batch_id: number | null;
  batch_name: string | null;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'INACTIVE';
  is_test_account: number;
  version: number;
  created_at: Date;
}

function mapStudentRow(r: StudentRow): StudentDto {
  return {
    id: Number(r.id),
    userId: Number(r.user_id),
    rollNumber: r.roll_number,
    email: r.email,
    fullName: r.full_name,
    avatarData: r.avatar_data ?? null,
    phone: r.phone,
    departmentId: Number(r.department_id),
    departmentCode: r.department_code,
    batchId: r.batch_id ? Number(r.batch_id) : null,
    batchName: r.batch_name ?? null,
    status: r.status,
    isTestAccount: Boolean(r.is_test_account),
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function listStudents(user: RequestUser, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    {
      id: 's.id',
      rollNumber: 's.roll_number',
      fullName: 'u.full_name',
      email: 'u.email',
      createdAt: 's.created_at',
    },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['s.deleted_at IS NULL', 'u.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (user.role === ROLES.COORDINATOR) {
    if (user.assignedBatchIds.length === 0) {
      return { data: [], pagination: buildPaginationMeta(params.page, params.limit, 0) };
    }
    const placeholders = user.assignedBatchIds.map(() => '?').join(',');
    conditions.push(`sba.batch_id IN (${placeholders})`);
    values.push(...user.assignedBatchIds);
  }

  if (params.departmentId) {
    conditions.push('s.department_id = ?');
    values.push(params.departmentId);
  }
  if (params.batchId) {
    conditions.push('sba.batch_id = ?');
    values.push(params.batchId);
  }
  if (params.status) {
    conditions.push('u.status = ?');
    values.push(params.status);
  }
  if (params.search) {
    conditions.push('(u.full_name LIKE ? OR u.email LIKE ? OR s.roll_number LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like, like);
  }
  if (params.fromDate) {
    conditions.push('s.created_at >= ?');
    values.push(`${params.fromDate} 00:00:00`);
  }
  if (params.toDate) {
    conditions.push('s.created_at <= ?');
    values.push(`${params.toDate} 23:59:59`);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total
     FROM students s
     INNER JOIN users u ON u.id = s.user_id
     INNER JOIN departments d ON d.id = s.department_id
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<StudentRow>(
    pool,
    `SELECT s.id, s.user_id, s.roll_number, u.email, u.full_name, u.avatar_data, s.phone,
            s.department_id, d.code AS department_code,
            sba.batch_id, b.name AS batch_name, u.status, u.is_test_account, s.version, s.created_at
     FROM students s
     INNER JOIN users u ON u.id = s.user_id
     INNER JOIN departments d ON d.id = s.department_id
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     LEFT JOIN batches b ON b.id = sba.batch_id
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${params.sortOrder}, s.id DESC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  return {
    data: rows.map(mapStudentRow),
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords),
  };
}

export async function createStudentWithBatch(
  actor: RequestUser,
  body: {
    rollNumber: string;
    email: string;
    fullName: string;
    password?: string;
    phone?: string | null;
    departmentId: number;
    batchId: number;
  },
  ipAddress: string | null,
): Promise<StudentCreatedResponseDto> {
  assertBatchScope(actor, body.batchId);

  return withTransaction(async (conn) => {
    const batchRows = await queryRows<
      RowDataPacket & { id: number; batch_name: string; department_code: string }
    >(
      conn,
      `SELECT b.id, b.name AS batch_name, d.code AS department_code
       FROM batches b
       INNER JOIN departments d ON d.id = ? AND d.deleted_at IS NULL
       WHERE b.id = ? AND b.deleted_at IS NULL
         AND (
           b.department_id = ?
           OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = b.id AND bd.department_id = ?)
         )
       LIMIT 1`,
      [body.departmentId, body.batchId, body.departmentId, body.departmentId],
    );
    const batchInfo = batchRows[0];
    if (!batchInfo) {
      throw new NotFoundError('Target batch in the specified department was not found');
    }

    const defaultPassword = body.password ?? DEFAULT_STUDENT_PASSWORD;
    const mustChangePassword = body.password ? 0 : 1;
    const resolvedRollNumber = deriveRollNumberFromEmail(body.email) || body.rollNumber;
    const displayFullName = formatStudentDisplayName(
      body.fullName,
      batchInfo.department_code,
      batchInfo.batch_name,
      resolvedRollNumber,
    );
    const passwordHash = await bcrypt.hash(defaultPassword, 12);

    const userRes = await executeStatement(
      conn,
      'INSERT INTO users (email, password_hash, full_name, role, status, must_change_password) VALUES (?, ?, ?, ?, ?, ?)',
      [
        body.email.toLowerCase(),
        passwordHash,
        displayFullName,
        ROLES.STUDENT,
        USER_STATUS.ACTIVE,
        mustChangePassword,
      ],
    );
    const userId = Number(userRes.insertId);

    const studentRes = await executeStatement(
      conn,
      'INSERT INTO students (user_id, roll_number, department_id, phone) VALUES (?, ?, ?, ?)',
      [userId, resolvedRollNumber, body.departmentId, body.phone ?? null],
    );
    const studentId = Number(studentRes.insertId);

    await executeStatement(
      conn,
      'INSERT INTO student_batch_assignments (student_id, batch_id, is_current) VALUES (?, ?, 1)',
      [studentId, body.batchId],
    );

    await executeStatement(
      conn,
      'INSERT INTO student_streaks (student_id, current_streak, longest_streak) VALUES (?, 0, 0)',
      [studentId],
    );

    await allocateExistingCurriculumToStudentInTx(conn, studentId, body.departmentId, body.batchId);

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_CREATED',
      entityType: 'STUDENT',
      entityId: studentId,
      details: {
        rollNumber: resolvedRollNumber,
        email: body.email.toLowerCase(),
        batchId: body.batchId,
      },
      ipAddress,
    });

    const rows = await queryRows<StudentRow>(
      conn,
      `SELECT s.id, s.user_id, s.roll_number, u.email, u.full_name, u.avatar_data, s.phone,
              s.department_id, d.code AS department_code,
              sba.batch_id, b.name AS batch_name, u.status, u.is_test_account, s.version, s.created_at
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN departments d ON d.id = s.department_id
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       LEFT JOIN batches b ON b.id = sba.batch_id
       WHERE s.id = ?`,
      [studentId],
    );
    const created = mapStudentRow(rows[0]!);
    return {
      ...created,
      issuedCredential: {
        studentId: created.id,
        rollNumber: created.rollNumber,
        fullName: created.fullName,
        email: created.email,
        passwordPolicyNotice: 'Temporary initial password assigned securely; change on first login.',
      },
    };
  });
}

export async function resetStudentPassword(
  actor: RequestUser,
  studentId: number,
  customPassword: string | undefined,
  ipAddress: string | null,
): Promise<IssuedStudentCredentialDto> {
  return withTransaction(async (conn) => {
    const rows = await queryRows<
      RowDataPacket & {
        id: number;
        user_id: number;
        roll_number: string;
        email: string;
        full_name: string;
      }
    >(
      conn,
      `SELECT s.id, s.user_id, s.roll_number, u.email, u.full_name
       FROM students s
       INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL
       WHERE s.id = ? AND s.deleted_at IS NULL
       FOR UPDATE`,
      [studentId],
    );
    const student = rows[0];
    if (!student) {
      throw new NotFoundError('Student not found');
    }

    const nextPassword = customPassword ?? DEFAULT_STUDENT_PASSWORD;
    const passwordHash = await bcrypt.hash(nextPassword, 12);

    await executeStatement(
      conn,
      'UPDATE users SET password_hash = ?, must_change_password = 1 WHERE id = ?',
      [passwordHash, student.user_id],
    );
    await executeStatement(
      conn,
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
      [student.user_id],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_PASSWORD_RESET',
      entityType: 'STUDENT',
      entityId: studentId,
      details: { rollNumber: student.roll_number },
      ipAddress,
    });

    return {
      studentId: Number(student.id),
      rollNumber: student.roll_number,
      fullName: student.full_name,
      email: student.email,
      passwordPolicyNotice: 'Temporary password reset securely; change on next login.',
    };
  });
}

export async function updateStudent(
  actor: RequestUser,
  studentId: number,
  body: {
    fullName?: string;
    phone?: string | null;
    batchId?: number;
    status?: 'PENDING_APPROVAL' | 'ACTIVE' | 'INACTIVE';
    version: number;
  },
  ipAddress: string | null,
): Promise<StudentDto> {
  return withTransaction(async (conn) => {
    const existingRows = await queryRows<
      RowDataPacket & { user_id: number; batch_id: number | null; version: number }
    >(
      conn,
      `SELECT s.id, s.user_id, s.version, sba.batch_id
       FROM students s
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       WHERE s.id = ? AND s.deleted_at IS NULL
       FOR UPDATE`,
      [studentId],
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Student not found');
    }

    if (existing.batch_id) {
      assertBatchScope(actor, Number(existing.batch_id));
    }
    if (body.batchId !== undefined) {
      assertBatchScope(actor, body.batchId);
    }

    const normalizedPhone =
      body.phone === undefined
        ? undefined
        : body.phone && body.phone.trim().length > 0
          ? body.phone.trim()
          : null;

    const res =
      normalizedPhone !== undefined
        ? await executeStatement(
            conn,
            'UPDATE students SET phone = ?, version = version + 1 WHERE id = ? AND version = ?',
            [normalizedPhone, studentId, body.version],
          )
        : await executeStatement(
            conn,
            'UPDATE students SET version = version + 1 WHERE id = ? AND version = ?',
            [studentId, body.version],
          );
    if (res.affectedRows === 0) {
      throw new VersionConflictError('Student record was modified concurrently');
    }

    if (body.fullName !== undefined || body.status !== undefined) {
      await executeStatement(
        conn,
        `UPDATE users
         SET full_name = COALESCE(?, full_name),
             status = COALESCE(?, status)
         WHERE id = ?`,
        [body.fullName ?? null, body.status ?? null, existing.user_id],
      );
    }

    if (body.status && body.status !== 'ACTIVE') {
      await executeStatement(
        conn,
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
        [existing.user_id],
      );
      await executeStatement(
        conn,
        `UPDATE student_login_sessions
         SET is_active = 0, logout_at = NOW(), close_reason = 'DISCONNECTED'
         WHERE user_id = ? AND is_active = 1`,
        [existing.user_id],
      );
    }

    if (body.batchId !== undefined && body.batchId !== existing.batch_id) {
      await executeStatement(
        conn,
        'UPDATE student_batch_assignments SET is_current = 0, ended_at = NOW() WHERE student_id = ? AND is_current = 1',
        [studentId],
      );
      await executeStatement(
        conn,
        'INSERT INTO student_batch_assignments (student_id, batch_id, is_current) VALUES (?, ?, 1)',
        [studentId, body.batchId],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_UPDATED',
      entityType: 'STUDENT',
      entityId: studentId,
      details: body,
      ipAddress,
    });

    const rows = await queryRows<StudentRow>(
      conn,
      `SELECT s.id, s.user_id, s.roll_number, u.email, u.full_name, u.avatar_data, s.phone,
              s.department_id, d.code AS department_code,
              sba.batch_id, b.name AS batch_name, u.status, u.is_test_account, s.version, s.created_at
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN departments d ON d.id = s.department_id
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       LEFT JOIN batches b ON b.id = sba.batch_id
       WHERE s.id = ?`,
      [studentId],
    );
    return mapStudentRow(rows[0]!);
  });
}

export async function updateStudentAccountStatus(
  actor: RequestUser,
  studentId: number,
  status: 'ACTIVE' | 'INACTIVE',
  reason: string | undefined,
  ipAddress: string | null,
): Promise<StudentDto> {
  return withTransaction(async (conn) => {
    const existingRows = await queryRows<RowDataPacket & { user_id: number; status: string }>(
      conn,
      `SELECT s.id, s.user_id, u.status
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.deleted_at IS NULL AND u.deleted_at IS NULL
       FOR UPDATE`,
      [studentId],
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Student not found');
    }

    await executeStatement(
      conn,
      'UPDATE users SET status = ? WHERE id = ?',
      [status, existing.user_id],
    );

    if (status !== 'ACTIVE') {
      await executeStatement(
        conn,
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
        [existing.user_id],
      );
      await executeStatement(
        conn,
        `UPDATE student_login_sessions
         SET is_active = 0, logout_at = NOW(), close_reason = 'DISCONNECTED'
         WHERE user_id = ? AND is_active = 1`,
        [existing.user_id],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: status === 'ACTIVE' ? 'STUDENT_REACTIVATED' : 'STUDENT_DEACTIVATED',
      entityType: 'STUDENT',
      entityId: studentId,
      details: { previousStatus: existing.status, newStatus: status, reason: reason ?? null },
      ipAddress,
    });

    const rows = await queryRows<StudentRow>(
      conn,
      `SELECT s.id, s.user_id, s.roll_number, u.email, u.full_name, u.avatar_data, s.phone,
              s.department_id, d.code AS department_code,
              sba.batch_id, b.name AS batch_name, u.status, u.is_test_account, s.version, s.created_at
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN departments d ON d.id = s.department_id
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       LEFT JOIN batches b ON b.id = sba.batch_id
       WHERE s.id = ?`,
      [studentId],
    );
    return mapStudentRow(rows[0]!);
  });
}

export async function approvePendingStudents(
  actor: RequestUser,
  body: { batchId?: number; studentIds?: number[] },
  ipAddress: string | null,
): Promise<{ activatedCount: number }> {
  if (body.batchId) {
    assertBatchScope(actor, body.batchId);
  }

  return withTransaction(async (conn) => {
    const conditions = [
      "u.role = 'STUDENT'",
      "u.status = 'PENDING_APPROVAL'",
      's.deleted_at IS NULL',
      'u.deleted_at IS NULL',
    ];
    const values: unknown[] = [];

    if (actor.role === ROLES.COORDINATOR) {
      if (actor.assignedBatchIds.length === 0) {
        return { activatedCount: 0 };
      }
      const ph = actor.assignedBatchIds.map(() => '?').join(',');
      conditions.push(`sba.batch_id IN (${ph})`);
      values.push(...actor.assignedBatchIds);
    }
    if (body.batchId) {
      conditions.push('sba.batch_id = ?');
      values.push(body.batchId);
    }
    if (body.studentIds && body.studentIds.length > 0) {
      const ph = body.studentIds.map(() => '?').join(',');
      conditions.push(`s.id IN (${ph})`);
      values.push(...body.studentIds);
    }

    const pendingRows = await queryRows<
      RowDataPacket & {
        student_id: number;
        user_id: number;
        email: string;
        full_name: string;
        roll_number: string;
        batch_id: number | null;
        batch_name: string | null;
        department_code: string;
      }
    >(
      conn,
      `SELECT s.id AS student_id, u.id AS user_id, u.email, u.full_name, s.roll_number,
              sba.batch_id, b.name AS batch_name, d.code AS department_code
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN departments d ON d.id = s.department_id
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       LEFT JOIN batches b ON b.id = sba.batch_id
       WHERE ${conditions.join(' AND ')}
       FOR UPDATE`,
      values,
    );

    if (pendingRows.length === 0) {
      return { activatedCount: 0 };
    }

    const userIds = pendingRows.map((r) => Number(r.user_id));
    const userPh = userIds.map(() => '?').join(',');
    await executeStatement(
      conn,
      `UPDATE users SET status = 'ACTIVE' WHERE id IN (${userPh})`,
      userIds,
    );

    const notifBatchId = pendingRows[0]?.batch_id ?? body.batchId ?? null;
    if (notifBatchId) {
      const notifRes = await executeStatement(
        conn,
        'INSERT INTO notifications (batch_id, title, message, category, created_by_id) VALUES (?, ?, ?, ?, ?)',
        [
          notifBatchId,
          'Student Account Activated',
          'Your NEC Elite account is now active. Sign in with your institutional email and update your password on first login.',
          'ACCOUNT_ACTIVATION',
          actor.id,
        ],
      );
      const notificationId = Number(notifRes.insertId);
      for (const uid of userIds) {
        await executeStatement(
          conn,
          'INSERT IGNORE INTO notification_recipients (notification_id, user_id) VALUES (?, ?)',
          [notificationId, uid],
        );
      }
    }

    for (const s of pendingRows) {
      await sendStudentActivationEmail({
        recipientEmail: s.email,
        recipientName: s.full_name,
        rollNumber: s.roll_number,
        batchName: s.batch_name ?? 'Assigned Batch',
        departmentCode: s.department_code,
      });
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENTS_APPROVED_ACTIVATED',
      entityType: 'STUDENT',
      entityId: body.batchId ?? 0,
      details: { activatedCount: pendingRows.length, studentIds: pendingRows.map((r) => r.student_id) },
      ipAddress,
    });

    return { activatedCount: pendingRows.length };
  });
}

export async function softDeleteStudent(
  actor: RequestUser,
  studentId: number,
  ipAddress: string | null,
): Promise<void> {
  await withTransaction(async (conn) => {
    const existingRows = await queryRows<
      RowDataPacket & { user_id: number; batch_id: number | null }
    >(
      conn,
      `SELECT s.id, s.user_id, sba.batch_id
       FROM students s
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       WHERE s.id = ? AND s.deleted_at IS NULL FOR UPDATE`,
      [studentId],
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Student not found');
    }
    if (existing.batch_id) {
      assertBatchScope(actor, Number(existing.batch_id));
    }

    await executeStatement(conn, 'UPDATE students SET deleted_at = NOW() WHERE id = ?', [studentId]);
    await executeStatement(
      conn,
      "UPDATE users SET deleted_at = NOW(), status = 'INACTIVE' WHERE id = ?",
      [existing.user_id],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDENT_DEACTIVATED',
      entityType: 'STUDENT',
      entityId: studentId,
      details: {},
      ipAddress,
    });
  });
}
