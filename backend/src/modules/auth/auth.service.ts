import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { USER_STATUS, UserRole } from '@nec-elite/constants';
import type {
  AuthTokens,
  AuthUser,
  ForgotPasswordResponseDto,
  LoginResponseData,
} from '@nec-elite/shared-types';
import { env } from '../../config/env';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { UnauthorizedError, ValidationError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import {
  closeStudentSessionOnLogout,
  recordStudentLoginSessionInTx,
} from '../activity/login-activity.service';
import { sendPasswordResetCodeEmail } from './mailer.service';

interface LoginUserRow extends RowDataPacket {
  id: number;
  email: string;
  password_hash: string;
  full_name: string;
  avatar_data: string | null;
  role: UserRole;
  status: 'PENDING_APPROVAL' | 'ACTIVE' | 'INACTIVE';
  must_change_password: number;
  is_test_account: number;
  student_id: number | null;
  roll_number: string | null;
  phone: string | null;
  batch_id: number | null;
}

interface RefreshTokenRow extends RowDataPacket {
  id: number;
  user_id: number;
  expires_at: Date;
  revoked_at: Date | null;
  role: UserRole;
  status: string;
}

function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signAccessToken(userId: number, role: UserRole): { token: string; expiresInSeconds: number } {
  const token = jwt.sign({ sub: String(userId), role }, env.JWT_ACCESS_SECRET, {
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions['expiresIn'],
  });
  return { token, expiresInSeconds: 15 * 60 };
}

export async function loginUser(
  email: string,
  password: string,
  ipAddress: string | null,
): Promise<LoginResponseData> {
  const pool = getPool();
  const rows = await queryRows<LoginUserRow>(
    pool,
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.avatar_data, u.role, u.status, u.must_change_password, u.is_test_account,
            s.id AS student_id, s.roll_number, s.phone, sba.batch_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id AND s.deleted_at IS NULL
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE u.email = ? AND u.deleted_at IS NULL
     LIMIT 1`,
    [email.toLowerCase()],
  );

  const userRow = rows[0];
  if (!userRow) {
    throw new UnauthorizedError('Invalid email or password');
  }
  if (userRow.status === USER_STATUS.PENDING_APPROVAL) {
    throw new UnauthorizedError(
      'Your student account is pending Admin/Coordinator approval before activation',
    );
  }
  if (userRow.status !== USER_STATUS.ACTIVE) {
    throw new UnauthorizedError('User account is inactive or locked');
  }

  const validPassword = await bcrypt.compare(password, userRow.password_hash);
  if (!validPassword) {
    throw new UnauthorizedError('Invalid email or password');
  }

  let assignedBatchIds: number[] = [];
  if (userRow.role === 'COORDINATOR') {
    const batchRows = await queryRows<RowDataPacket & { batch_id: number }>(
      pool,
      'SELECT batch_id FROM batch_coordinators WHERE coordinator_id = ?',
      [userRow.id],
    );
    assignedBatchIds = batchRows.map((r) => Number(r.batch_id));
  }

  const rawRefresh = crypto.randomBytes(48).toString('hex');
  const refreshHash = hashToken(rawRefresh);
  const expiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400 * 1000);
  const { token: accessToken, expiresInSeconds } = signAccessToken(userRow.id, userRow.role);

  await withTransaction(async (conn) => {
    await executeStatement(
      conn,
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [userRow.id, refreshHash, expiresAt],
    );
    await recordAuditLog(conn, {
      actorId: userRow.id,
      actorRole: userRow.role,
      action: 'AUTH_LOGIN',
      entityType: 'USER',
      entityId: userRow.id,
      details: { email: userRow.email },
      ipAddress,
    });
    if (userRow.role === 'STUDENT' && userRow.student_id) {
      await recordStudentLoginSessionInTx(conn, {
        userId: Number(userRow.id),
        studentId: Number(userRow.student_id),
        ipAddress,
      });
    }
  });

  const user: AuthUser = {
    id: Number(userRow.id),
    email: userRow.email,
    fullName: userRow.full_name,
    avatarData: userRow.avatar_data ?? null,
    role: userRow.role,
    status: userRow.status,
    mustChangePassword: Boolean(userRow.must_change_password),
    isTestAccount: Boolean(userRow.is_test_account),
    studentId: userRow.student_id ? Number(userRow.student_id) : null,
    rollNumber: userRow.roll_number ?? null,
    phone: userRow.phone ?? null,
    batchId: userRow.batch_id ? Number(userRow.batch_id) : null,
    assignedBatchIds,
  };

  return {
    user,
    tokens: {
      accessToken,
      refreshToken: rawRefresh,
      expiresInSeconds,
    },
  };
}

export async function rotateRefreshToken(rawRefreshToken: string): Promise<AuthTokens> {
  if (!rawRefreshToken) {
    throw new UnauthorizedError('Refresh token missing');
  }
  const oldHash = hashToken(rawRefreshToken);

  return withTransaction(async (conn) => {
    const rows = await queryRows<RefreshTokenRow>(
      conn,
      `SELECT rt.id, rt.user_id, rt.expires_at, rt.revoked_at, u.role, u.status
       FROM refresh_tokens rt
       INNER JOIN users u ON u.id = rt.user_id AND u.deleted_at IS NULL
       WHERE rt.token_hash = ?
       FOR UPDATE`,
      [oldHash],
    );

    const tokenRow = rows[0];
    if (
      !tokenRow ||
      tokenRow.revoked_at !== null ||
      new Date(tokenRow.expires_at).getTime() <= Date.now() ||
      tokenRow.status !== USER_STATUS.ACTIVE
    ) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    await executeStatement(
      conn,
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE id = ?',
      [tokenRow.id],
    );

    const nextRawRefresh = crypto.randomBytes(48).toString('hex');
    const nextHash = hashToken(nextRawRefresh);
    const nextExpiresAt = new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 86400 * 1000);

    await executeStatement(
      conn,
      'INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES (?, ?, ?)',
      [tokenRow.user_id, nextHash, nextExpiresAt],
    );

    const { token: accessToken, expiresInSeconds } = signAccessToken(
      Number(tokenRow.user_id),
      tokenRow.role,
    );

    return {
      accessToken,
      refreshToken: nextRawRefresh,
      expiresInSeconds,
    };
  });
}

export async function revokeRefreshToken(rawRefreshToken?: string | null): Promise<void> {
  if (!rawRefreshToken) return;
  const pool = getPool();
  const tokenHash = hashToken(rawRefreshToken);
  const rows = await queryRows<RowDataPacket & { user_id: number }>(
    pool,
    'SELECT user_id FROM refresh_tokens WHERE token_hash = ? LIMIT 1',
    [tokenHash],
  );
  await executeStatement(
    pool,
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL',
    [tokenHash],
  );
  if (rows[0]?.user_id) {
    await closeStudentSessionOnLogout(Number(rows[0].user_id), 'LOGOUT');
  }
}

export async function changeUserPassword(
  actor: RequestUser,
  currentPassword: string,
  newPassword: string,
  ipAddress: string | null,
): Promise<{ changed: boolean }> {
  if (currentPassword === newPassword) {
    throw new ValidationError('New password must be different from current password');
  }

  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket & { password_hash: string }>(
      conn,
      'SELECT password_hash FROM users WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [actor.id],
    );
    const userRow = rows[0];
    if (!userRow) {
      throw new UnauthorizedError('User account not found');
    }

    const matches = await bcrypt.compare(currentPassword, userRow.password_hash);
    if (!matches) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    const nextHash = await bcrypt.hash(newPassword, 12);
    await executeStatement(
      conn,
      'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
      [nextHash, actor.id],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'USER',
      entityId: actor.id,
      details: { email: actor.email },
      ipAddress,
    });

    return { changed: true };
  });
}

function constantTimeHashEquals(hashA: string, hashB: string): boolean {
  const bufA = Buffer.from(hashA, 'utf8');
  const bufB = Buffer.from(hashB, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export async function requestPasswordReset(
  email: string,
  ipAddress: string | null,
): Promise<ForgotPasswordResponseDto> {
  const normalizedEmail = email.trim().toLowerCase();
  const pool = getPool();

  const users = await queryRows<
    RowDataPacket & { id: number; email: string; full_name: string; role: UserRole; status: string }
  >(
    pool,
    'SELECT id, email, full_name, role, status FROM users WHERE email = ? AND deleted_at IS NULL LIMIT 1',
    [normalizedEmail],
  );
  const userRow = users[0];

  if (!userRow || userRow.status !== USER_STATUS.ACTIVE) {
    return {
      sent: true,
      message: 'If an active account exists for this email, a 6-digit verification code has been sent.',
    };
  }

  const otpCode = String(crypto.randomInt(100000, 1000000));
  const codeHash = hashToken(`${normalizedEmail}:${otpCode}`);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

  await withTransaction(async (conn) => {
    await executeStatement(
      conn,
      'UPDATE password_reset_codes SET used_at = NOW() WHERE user_id = ? AND used_at IS NULL',
      [userRow.id],
    );
    await executeStatement(
      conn,
      `INSERT INTO password_reset_codes (user_id, email, code_hash, expires_at)
       VALUES (?, ?, ?, ?)`,
      [userRow.id, normalizedEmail, codeHash, expiresAt],
    );
    await recordAuditLog(conn, {
      actorId: userRow.id,
      actorRole: userRow.role,
      action: 'AUTH_PASSWORD_RESET_REQUESTED',
      entityType: 'USER',
      entityId: userRow.id,
      details: { email: normalizedEmail },
      ipAddress,
    });
  });

  const emailResult = await sendPasswordResetCodeEmail(
    normalizedEmail,
    userRow.full_name,
    otpCode,
  );

  return {
    sent: true,
    message:
      emailResult.deliveryMode === 'EMAIL'
        ? `A 6-digit verification code has been sent to ${normalizedEmail}.`
        : `Verification code generated for ${normalizedEmail}.`,
    deliveryMode: emailResult.deliveryMode,
    ...(emailResult.devCode ? { devCode: emailResult.devCode } : {}),
  };
}

export async function verifyPasswordResetCode(
  email: string,
  code: string,
): Promise<{ valid: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();
  const expectedHash = hashToken(`${normalizedEmail}:${code.trim()}`);

  return withTransaction(async (conn) => {
    const rows = await queryRows<
      RowDataPacket & { id: number; code_hash: string; expires_at: Date; attempts: number }
    >(
      conn,
      `SELECT id, code_hash, expires_at, attempts
       FROM password_reset_codes
       WHERE email = ? AND used_at IS NULL
       ORDER BY created_at DESC, id DESC
       LIMIT 1
       FOR UPDATE`,
      [normalizedEmail],
    );
    const row = rows[0];
    if (!row || new Date(row.expires_at).getTime() <= Date.now() || Number(row.attempts) >= 5) {
      throw new UnauthorizedError('Invalid or expired verification code');
    }

    if (!constantTimeHashEquals(row.code_hash, expectedHash)) {
      await executeStatement(
        conn,
        'UPDATE password_reset_codes SET attempts = attempts + 1 WHERE id = ?',
        [row.id],
      );
      throw new UnauthorizedError('Invalid or expired verification code');
    }

    return { valid: true };
  });
}

export async function resetPasswordWithCode(
  email: string,
  code: string,
  newPassword: string,
  ipAddress: string | null,
): Promise<{ reset: boolean }> {
  const normalizedEmail = email.trim().toLowerCase();
  const expectedHash = hashToken(`${normalizedEmail}:${code.trim()}`);

  return withTransaction(async (conn) => {
    const rows = await queryRows<
      RowDataPacket & {
        id: number;
        user_id: number;
        code_hash: string;
        expires_at: Date;
        attempts: number;
        role: UserRole;
      }
    >(
      conn,
      `SELECT prc.id, prc.user_id, prc.code_hash, prc.expires_at, prc.attempts, u.role
       FROM password_reset_codes prc
       INNER JOIN users u ON u.id = prc.user_id AND u.deleted_at IS NULL
       WHERE prc.email = ? AND prc.used_at IS NULL
       ORDER BY prc.created_at DESC, prc.id DESC
       LIMIT 1
       FOR UPDATE`,
      [normalizedEmail],
    );
    const row = rows[0];
    if (!row || new Date(row.expires_at).getTime() <= Date.now() || Number(row.attempts) >= 5) {
      throw new UnauthorizedError('Invalid or expired verification code');
    }

    if (!constantTimeHashEquals(row.code_hash, expectedHash)) {
      await executeStatement(
        conn,
        'UPDATE password_reset_codes SET attempts = attempts + 1 WHERE id = ?',
        [row.id],
      );
      throw new UnauthorizedError('Invalid or expired verification code');
    }

    const nextHash = await bcrypt.hash(newPassword, 12);
    await executeStatement(
      conn,
      'UPDATE password_reset_codes SET used_at = NOW() WHERE id = ?',
      [row.id],
    );
    await executeStatement(
      conn,
      'UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?',
      [nextHash, row.user_id],
    );
    await executeStatement(
      conn,
      'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
      [row.user_id],
    );

    await recordAuditLog(conn, {
      actorId: row.user_id,
      actorRole: row.role,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'USER',
      entityId: row.user_id,
      details: { email: normalizedEmail },
      ipAddress,
    });

    return { reset: true };
  });
}

export async function getAuthenticatedUserProfile(userId: number): Promise<AuthUser> {
  const pool = getPool();
  const rows = await queryRows<LoginUserRow>(
    pool,
    `SELECT u.id, u.email, '' AS password_hash, u.full_name, u.avatar_data, u.role, u.status,
            u.must_change_password, u.is_test_account,
            s.id AS student_id, s.roll_number, s.phone, sba.batch_id
     FROM users u
     LEFT JOIN students s ON s.user_id = u.id AND s.deleted_at IS NULL
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE u.id = ? AND u.deleted_at IS NULL
     LIMIT 1`,
    [userId],
  );
  const row = rows[0];
  if (!row) {
    throw new UnauthorizedError('User not found');
  }
  let assignedBatchIds: number[] = [];
  if (row.role === 'COORDINATOR') {
    const batchRows = await queryRows<RowDataPacket & { batch_id: number }>(
      pool,
      'SELECT batch_id FROM batch_coordinators WHERE coordinator_id = ?',
      [row.id],
    );
    assignedBatchIds = batchRows.map((r) => Number(r.batch_id));
  }
  return {
    id: Number(row.id),
    email: row.email,
    fullName: row.full_name,
    avatarData: row.avatar_data ?? null,
    role: row.role,
    status: (row.status as string) === 'LOCKED' ? USER_STATUS.INACTIVE : row.status,
    mustChangePassword: Boolean(row.must_change_password),
    isTestAccount: Boolean(row.is_test_account),
    studentId: row.student_id ? Number(row.student_id) : null,
    rollNumber: row.roll_number ?? null,
    phone: row.phone ?? null,
    batchId: row.batch_id ? Number(row.batch_id) : null,
    assignedBatchIds,
  };
}

export async function updateUserProfile(
  actor: RequestUser,
  body: {
    fullName?: string;
    phone?: string | null;
    avatarData?: string | null;
  },
  ipAddress: string | null,
): Promise<AuthUser> {
  await withTransaction(async (conn) => {
    const userUpdates: string[] = [];
    const userParams: unknown[] = [];

    if (body.fullName !== undefined && body.fullName.trim().length >= 2) {
      userUpdates.push('full_name = ?');
      userParams.push(body.fullName.trim());
    }
    if (body.avatarData !== undefined) {
      userUpdates.push('avatar_data = ?');
      userParams.push(body.avatarData ?? null);
    }
    if (userUpdates.length > 0) {
      await executeStatement(conn, `UPDATE users SET ${userUpdates.join(', ')} WHERE id = ?`, [
        ...userParams,
        actor.id,
      ]);
    }

    if (body.phone !== undefined && actor.studentId) {
      const normalizedPhone =
        body.phone && body.phone.trim().length > 0 ? body.phone.trim() : null;
      await executeStatement(
        conn,
        'UPDATE students SET phone = ?, version = version + 1 WHERE id = ?',
        [normalizedPhone, actor.studentId],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'AUTH_PROFILE_UPDATED',
      entityType: 'USER',
      entityId: actor.id,
      details: {
        updatedFullName: body.fullName !== undefined,
        updatedPhone: body.phone !== undefined,
        updatedAvatar: body.avatarData !== undefined,
        removedAvatar: body.avatarData === null,
      },
      ipAddress,
    });
  });

  return getAuthenticatedUserProfile(actor.id);
}
