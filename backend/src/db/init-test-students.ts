import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { ROLES, USER_STATUS } from '@nec-elite/constants';
import { env } from '../config/env';
import { runMigrations } from './migrate';
import { closePool, executeStatement, queryRows, withTransaction } from './pool';
import { runSeed } from './seed';
import {
  allocateExistingCurriculumToStudentInTx,
  deriveRollNumberFromEmail,
  formatStudentDisplayName,
} from '../modules/students/student-identity';

export interface TemporaryTestStudentSpec {
  email: string;
  departmentCode: 'CSE' | 'IT' | 'AI&DS';
  fullName: string;
}

/**
 * Explicit temporary development/testing student accounts.
 * NOTE: These 3 accounts bypass general email-prefix department inference because IT & AI&DS test emails
 * carry CSE-style numeric prefixes, and are strictly flagged with users.is_test_account = 1.
 */
export const TEMPORARY_TEST_STUDENTS: TemporaryTestStudentSpec[] = [
  { email: '24104021@nec.edu.in', departmentCode: 'CSE', fullName: 'TEST STUDENT CSE 21' },
  { email: '24104012@nec.edu.in', departmentCode: 'IT', fullName: 'TEST STUDENT IT 12' },
  { email: '24104034@nec.edu.in', departmentCode: 'AI&DS', fullName: 'TEST STUDENT AIDS 34' },
];

export interface InitTestStudentsResult {
  batchId: number;
  batchName: string;
  createdCount: number;
  existingCount: number;
  resetCount: number;
  generatedOneTimePassword?: string;
}

export async function initTemporaryTestStudents(options?: {
  password?: string;
  resetExistingPasswords?: boolean;
  batchId?: number;
  batchName?: string;
}): Promise<InitTestStudentsResult> {
  await runMigrations();
  await runSeed();

  const resolvedPassword =
    options?.password?.trim() ||
    env.TEST_STUDENT_INITIAL_PASSWORD?.trim() ||
    crypto.randomBytes(9).toString('base64url');
  const usedGeneratedRandom =
    !options?.password?.trim() && !env.TEST_STUDENT_INITIAL_PASSWORD?.trim();

  const passwordHash = await bcrypt.hash(resolvedPassword, 12);

  return withTransaction(async (conn) => {
    // 1. Resolve or ensure target departments (CSE, IT, AI&DS)
    const deptByCode = new Map<string, number>();
    for (const code of ['CSE', 'IT', 'AI&DS'] as const) {
      const rows = await queryRows<RowDataPacket & { id: number }>(
        conn,
        'SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL LIMIT 1',
        [code],
      );
      if (!rows[0]) {
        throw new Error(`Required department "${code}" does not exist. Run seed first.`);
      }
      deptByCode.set(code, Number(rows[0].id));
    }

    // 2. Resolve target batch (explicit batchId, explicit/test batch name, or first active batch)
    let targetBatchId: number | null = options?.batchId ?? null;
    let targetBatchName = options?.batchName?.trim() || '2025';

    if (targetBatchId) {
      const bRows = await queryRows<RowDataPacket & { id: number; name: string }>(
        conn,
        'SELECT id, name FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
        [targetBatchId],
      );
      if (!bRows[0]) throw new Error(`Batch ID ${targetBatchId} not found`);
      targetBatchName = bRows[0].name;
    } else {
      const bRows = await queryRows<RowDataPacket & { id: number; name: string }>(
        conn,
        'SELECT id, name FROM batches WHERE name = ? AND deleted_at IS NULL ORDER BY id ASC LIMIT 1',
        [targetBatchName],
      );
      if (bRows[0]) {
        targetBatchId = Number(bRows[0].id);
        targetBatchName = bRows[0].name;
      } else {
        const anyBatch = await queryRows<RowDataPacket & { id: number; name: string }>(
          conn,
          'SELECT id, name FROM batches WHERE deleted_at IS NULL ORDER BY id ASC LIMIT 1',
        );
        if (anyBatch[0]) {
          targetBatchId = Number(anyBatch[0].id);
          targetBatchName = anyBatch[0].name;
        } else {
          const today = new Date().toISOString().slice(0, 10);
          const bRes = await executeStatement(
            conn,
            `INSERT INTO batches (department_id, name, academic_year, start_date, status, current_academic_day, allow_future_tasks)
             VALUES (?, ?, '2025-2026', ?, 'ACTIVE', 1, 0)`,
            [deptByCode.get('CSE')!, targetBatchName, today],
          );
          targetBatchId = Number(bRes.insertId);
        }
      }
    }

    // Ensure all 3 departments are linked to targetBatchId
    for (const dId of deptByCode.values()) {
      await executeStatement(
        conn,
        'INSERT IGNORE INTO batch_departments (batch_id, department_id) VALUES (?, ?)',
        [targetBatchId, dId],
      );
    }

    let createdCount = 0;
    let existingCount = 0;
    let resetCount = 0;

    for (const spec of TEMPORARY_TEST_STUDENTS) {
      const deptId = deptByCode.get(spec.departmentCode)!;
      const rollNumber = deriveRollNumberFromEmail(spec.email);
      const displayName = formatStudentDisplayName(
        spec.fullName,
        spec.departmentCode,
        targetBatchName,
        rollNumber,
      );

      const existingRows = await queryRows<RowDataPacket & { id: number; status: string }>(
        conn,
        'SELECT id, status FROM users WHERE LOWER(email) = ? AND deleted_at IS NULL LIMIT 1',
        [spec.email.toLowerCase()],
      );

      if (existingRows[0]) {
        existingCount++;
        const existingUserId = Number(existingRows[0].id);
        if (options?.resetExistingPasswords) {
          await executeStatement(
            conn,
            `UPDATE users
             SET password_hash = ?, status = 'ACTIVE', is_test_account = 1, must_change_password = 1
             WHERE id = ?`,
            [passwordHash, existingUserId],
          );
          await executeStatement(
            conn,
            'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
            [existingUserId],
          );
          resetCount++;
        } else {
          await executeStatement(
            conn,
            'UPDATE users SET is_test_account = 1 WHERE id = ?',
            [existingUserId],
          );
        }
        continue;
      }

      const uRes = await executeStatement(
        conn,
        `INSERT INTO users
          (email, password_hash, full_name, role, status, must_change_password, is_test_account)
         VALUES (?, ?, ?, ?, ?, 1, 1)`,
        [
          spec.email.toLowerCase(),
          passwordHash,
          displayName,
          ROLES.STUDENT,
          USER_STATUS.ACTIVE,
        ],
      );
      const userId = Number(uRes.insertId);

      const sRes = await executeStatement(
        conn,
        'INSERT INTO students (user_id, roll_number, department_id) VALUES (?, ?, ?)',
        [userId, rollNumber, deptId],
      );
      const studentId = Number(sRes.insertId);

      await executeStatement(
        conn,
        'INSERT INTO student_batch_assignments (student_id, batch_id, is_current) VALUES (?, ?, 1)',
        [studentId, targetBatchId],
      );
      await executeStatement(
        conn,
        'INSERT INTO student_streaks (student_id, current_streak, longest_streak) VALUES (?, 0, 0)',
        [studentId],
      );

      await allocateExistingCurriculumToStudentInTx(conn, studentId, deptId, targetBatchId);
      createdCount++;
    }

    return {
      batchId: targetBatchId,
      batchName: targetBatchName,
      createdCount,
      existingCount,
      resetCount,
      ...(usedGeneratedRandom ? { generatedOneTimePassword: resolvedPassword } : {}),
    };
  });
}

if (require.main === module) {
  const args = process.argv.slice(2);
  const reset = args.includes('--reset');
  const pwdArg = args.find((a) => a.startsWith('--password='))?.split('=')[1];
  const batchArg = args.find((a) => a.startsWith('--batch='))?.split('=')[1];

  initTemporaryTestStudents({
    password: pwdArg,
    resetExistingPasswords: reset,
    batchName: batchArg,
  })
    .then((res) => {
      console.log('Temporary test student accounts initialized:', {
        batchId: res.batchId,
        batchName: res.batchName,
        createdCount: res.createdCount,
        existingCount: res.existingCount,
        resetCount: res.resetCount,
      });
      if (res.generatedOneTimePassword) {
        console.log(
          `One-time generated test password (set TEST_STUDENT_INITIAL_PASSWORD in .env to specify your own): ${res.generatedOneTimePassword}`,
        );
      }
    })
    .catch((err) => {
      console.error('Failed to initialize temporary test students:', err);
      process.exitCode = 1;
    })
    .finally(() => closePool());
}
