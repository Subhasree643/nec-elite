import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { ZodSchema } from 'zod';
import { ROLES, USER_STATUS, UserRole } from '@nec-elite/constants';
import { env } from '../config/env';
import { getPool, queryRows } from '../db/pool';
import { ForbiddenError, UnauthorizedError, ValidationError } from '../utils/errors';

export interface RequestUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  mustChangePassword: boolean;
  studentId: number | null;
  rollNumber: string | null;
  batchId: number | null;
  assignedBatchIds: number[];
}

declare global {
  namespace Express {
    interface Request {
      user?: RequestUser;
    }
  }
}

interface JwtAccessPayload {
  sub: string;
  role: UserRole;
}

interface UserAuthRow extends RowDataPacket {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  status: string;
  must_change_password: number;
  student_id: number | null;
  roll_number: string | null;
  batch_id: number | null;
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('Missing or invalid Authorization header');
    }

    const token = authHeader.slice(7).trim();
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as JwtAccessPayload;
    const userId = Number(decoded.sub);
    if (!Number.isInteger(userId) || userId <= 0) {
      throw new UnauthorizedError('Invalid token subject');
    }

    const pool = getPool();
    const rows = await queryRows<UserAuthRow>(
      pool,
      `SELECT u.id, u.email, u.full_name, u.role, u.status, u.must_change_password,
              s.id AS student_id, s.roll_number, sba.batch_id
       FROM users u
       LEFT JOIN students s ON s.user_id = u.id AND s.deleted_at IS NULL
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       WHERE u.id = ? AND u.deleted_at IS NULL
       LIMIT 1`,
      [userId],
    );

    const userRow = rows[0];
    if (!userRow || userRow.status !== USER_STATUS.ACTIVE) {
      throw new UnauthorizedError('Account is inactive or unavailable');
    }

    if (
      userRow.role !== ROLES.ADMIN &&
      userRow.role !== ROLES.COORDINATOR &&
      userRow.role !== ROLES.STUDENT
    ) {
      throw new ForbiddenError('Unsupported role');
    }

    if (decoded.role !== userRow.role) {
      throw new UnauthorizedError('Token role does not match active user role');
    }

    let assignedBatchIds: number[] = [];
    if (userRow.role === ROLES.COORDINATOR) {
      const batchRows = await queryRows<RowDataPacket & { batch_id: number }>(
        pool,
        'SELECT batch_id FROM batch_coordinators WHERE coordinator_id = ?',
        [userRow.id],
      );
      assignedBatchIds = batchRows.map((r) => Number(r.batch_id));
    }

    req.user = {
      id: Number(userRow.id),
      email: userRow.email,
      fullName: userRow.full_name,
      role: userRow.role,
      mustChangePassword: Boolean(userRow.must_change_password),
      studentId: userRow.student_id ? Number(userRow.student_id) : null,
      rollNumber: userRow.roll_number ?? null,
      batchId: userRow.batch_id ? Number(userRow.batch_id) : null,
      assignedBatchIds,
    };

    next();
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      next(err);
      return;
    }
    next(new UnauthorizedError('Invalid or expired access token'));
  }
}

/** Deny-by-default RBAC middleware */
export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new UnauthorizedError());
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(new ForbiddenError('Insufficient role permissions'));
      return;
    }
    next();
  };
}

/** Ensures coordinators only access their assigned batches; admins pass through */
export function assertBatchScope(user: RequestUser, batchId: number): void {
  if (user.role === ROLES.ADMIN) {
    return;
  }
  if (user.role === ROLES.COORDINATOR && user.assignedBatchIds.includes(batchId)) {
    return;
  }
  throw new ForbiddenError('Access denied for unassigned batch');
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new ValidationError(
          'Request body validation failed',
          parsed.error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          })),
        ),
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}
