import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { USER_STATUS, UserRole } from '@nec-elite/constants';
import type { AuthTokens, AuthUser, LoginResponseData } from '@nec-elite/shared-types';
import { env } from '../../config/env';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { UnauthorizedError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';

interface LoginUserRow extends RowDataPacket {
  id: number;
  email: string;
  password_hash: string;
  full_name: string;
  role: UserRole;
  status: 'ACTIVE' | 'INACTIVE' | 'LOCKED';
  student_id: number | null;
  roll_number: string | null;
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
    `SELECT u.id, u.email, u.password_hash, u.full_name, u.role, u.status,
            s.id AS student_id, s.roll_number, sba.batch_id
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
  });

  const user: AuthUser = {
    id: Number(userRow.id),
    email: userRow.email,
    fullName: userRow.full_name,
    role: userRow.role,
    status: userRow.status,
    studentId: userRow.student_id ? Number(userRow.student_id) : null,
    rollNumber: userRow.roll_number ?? null,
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
  await executeStatement(
    pool,
    'UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = ? AND revoked_at IS NULL',
    [hashToken(rawRefreshToken)],
  );
}
