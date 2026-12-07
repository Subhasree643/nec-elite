import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import { ROLES, USER_STATUS } from '@nec-elite/constants';
import type {
  AdminDashboardSummaryDto,
  BatchDeleteImpactDto,
  BatchDto,
  CoordinatorDto,
  DepartmentDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { ConflictError, NotFoundError, ValidationError, VersionConflictError } from '../../utils/errors';
import {
  buildPaginationMeta,
  escapeLikePattern,
  parsePaginationParams,
} from '../../utils/pagination';
import { RequestUser } from '../../middleware/auth';
import { getNowInTimezone } from '../../utils/timezone';
import { recordAuditLog } from '../audit/audit.service';
import { recalculateBatchCalendarInTx } from './batch-calendar.service';

interface DepartmentRow extends RowDataPacket {
  id: number;
  code: string;
  email_code: string | null;
  name: string;
  created_at: Date;
}

interface BatchRow extends RowDataPacket {
  id: number;
  department_id: number | null;
  department_code: string | null;
  department_name: string | null;
  name: string;
  academic_year: string;
  start_date: Date | string;
  end_date: Date | string | null;
  timezone?: string;
  daily_notification_time?: string;
  include_saturdays?: number;
  status: 'PLANNED' | 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
  current_academic_day: number;
  computed_academic_day?: number | null;
  allow_future_tasks: number;
  schedule_approval_status?: 'NONE' | 'PENDING_APPROVAL' | 'APPROVED' | 'PUBLISHED' | 'REJECTED';
  student_count: number;
  coordinator_count: number;
  version: number;
  created_at: Date;
}

interface BatchDeptRow extends RowDataPacket {
  batch_id: number;
  department_id: number;
  code: string;
  name: string;
}

interface CoordinatorRow extends RowDataPacket {
  id: number;
  email: string;
  full_name: string;
  status: 'ACTIVE' | 'INACTIVE';
  created_at: Date;
}

export async function listDepartments(rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { id: 'd.id', code: 'd.code', name: 'd.name', createdAt: 'd.created_at' },
    'name',
  );
  const pool = getPool();
  const conditions = ['d.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (params.search) {
    conditions.push('(d.code LIKE ? OR d.name LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like);
  }
  const where = conditions.join(' AND ');

  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM departments d WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<DepartmentRow>(
    pool,
    `SELECT d.id, d.code, d.email_code, d.name, d.created_at
     FROM departments d
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${params.sortOrder}, d.id ASC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  const data: DepartmentDto[] = rows.map((r) => ({
    id: Number(r.id),
    code: r.code,
    emailCode: r.email_code ?? null,
    name: r.name,
    createdAt: new Date(r.created_at).toISOString(),
  }));

  return { data, pagination: buildPaginationMeta(params.page, params.limit, totalRecords) };
}

export async function createDepartment(
  actor: RequestUser,
  body: { code: string; emailCode?: string | null; name: string },
  ipAddress: string | null,
): Promise<DepartmentDto> {
  return withTransaction(async (conn) => {
    const res = await executeStatement(
      conn,
      'INSERT INTO departments (code, email_code, name) VALUES (?, ?, ?)',
      [body.code.toUpperCase(), body.emailCode ? body.emailCode.trim() : null, body.name],
    );
    const id = Number(res.insertId);
    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'DEPARTMENT_CREATED',
      entityType: 'DEPARTMENT',
      entityId: id,
      details: { code: body.code.toUpperCase(), emailCode: body.emailCode ?? null, name: body.name },
      ipAddress,
    });
    const rows = await queryRows<DepartmentRow>(
      conn,
      'SELECT id, code, email_code, name, created_at FROM departments WHERE id = ?',
      [id],
    );
    const row = rows[0]!;
    return {
      id: Number(row.id),
      code: row.code,
      emailCode: row.email_code ?? null,
      name: row.name,
      createdAt: new Date(row.created_at).toISOString(),
    };
  });
}

export async function updateDepartment(
  actor: RequestUser,
  deptId: number,
  body: { code?: string; emailCode?: string | null; name?: string },
  ipAddress: string | null,
): Promise<DepartmentDto> {
  return withTransaction(async (conn) => {
    const existing = await queryRows<DepartmentRow>(
      conn,
      'SELECT id, code, email_code, name, created_at FROM departments WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [deptId],
    );
    if (!existing[0]) {
      throw new NotFoundError('Department not found');
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    if (body.code !== undefined) {
      updates.push('code = ?');
      params.push(body.code.trim().toUpperCase());
    }
    if (body.emailCode !== undefined) {
      updates.push('email_code = ?');
      params.push(body.emailCode ? body.emailCode.trim() : null);
    }
    if (body.name !== undefined) {
      updates.push('name = ?');
      params.push(body.name.trim());
    }
    if (updates.length > 0) {
      await executeStatement(conn, `UPDATE departments SET ${updates.join(', ')} WHERE id = ?`, [
        ...params,
        deptId,
      ]);
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'DEPARTMENT_UPDATED',
      entityType: 'DEPARTMENT',
      entityId: deptId,
      details: body,
      ipAddress,
    });

    const rows = await queryRows<DepartmentRow>(
      conn,
      'SELECT id, code, email_code, name, created_at FROM departments WHERE id = ?',
      [deptId],
    );
    const row = rows[0]!;
    return {
      id: Number(row.id),
      code: row.code,
      emailCode: row.email_code ?? null,
      name: row.name,
      createdAt: new Date(row.created_at).toISOString(),
    };
  });
}

export async function listBatches(user: RequestUser, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { id: 'b.id', name: 'b.name', startDate: 'b.start_date', createdAt: 'b.created_at' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['b.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (user.role === ROLES.COORDINATOR) {
    if (user.assignedBatchIds.length === 0) {
      return { data: [], pagination: buildPaginationMeta(params.page, params.limit, 0) };
    }
    const placeholders = user.assignedBatchIds.map(() => '?').join(',');
    conditions.push(`b.id IN (${placeholders})`);
    values.push(...user.assignedBatchIds);
  }
  if (params.departmentId) {
    conditions.push(
      '(b.department_id = ? OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = b.id AND bd.department_id = ?))',
    );
    values.push(params.departmentId, params.departmentId);
  }
  if (params.status) {
    conditions.push('b.status = ?');
    values.push(params.status);
  }
  if (params.search) {
    conditions.push(
      `(b.name LIKE ? OR b.academic_year LIKE ? OR d.code LIKE ?
        OR EXISTS (
          SELECT 1 FROM batch_departments bd
          INNER JOIN departments d2 ON d2.id = bd.department_id
          WHERE bd.batch_id = b.id AND d2.code LIKE ?
        ))`,
    );
    const like = escapeLikePattern(params.search);
    values.push(like, like, like, like);
  }
  if (params.fromDate) {
    conditions.push('b.start_date >= ?');
    values.push(params.fromDate);
  }
  if (params.toDate) {
    conditions.push('b.start_date <= ?');
    values.push(params.toDate);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total
     FROM batches b
     LEFT JOIN departments d ON d.id = b.department_id
     WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<BatchRow>(
    pool,
    `SELECT b.id, b.department_id, d.code AS department_code, d.name AS department_name,
            b.name, b.academic_year, b.start_date, b.end_date,
            b.timezone, b.daily_notification_time, b.include_saturdays,
            b.status, b.current_academic_day, b.allow_future_tasks, b.schedule_approval_status, b.version, b.created_at,
            (SELECT MAX(bac.academic_day_number) FROM batch_academic_calendar bac
             WHERE bac.batch_id = b.id AND bac.academic_day_number IS NOT NULL
               AND bac.calendar_date <= ?) AS computed_academic_day,
            (SELECT COUNT(*) FROM student_batch_assignments sba WHERE sba.batch_id = b.id AND sba.is_current = 1) AS student_count,
            (SELECT COUNT(*) FROM batch_coordinators bc WHERE bc.batch_id = b.id) AS coordinator_count
     FROM batches b
     LEFT JOIN departments d ON d.id = b.department_id
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${params.sortOrder}, b.id DESC
     LIMIT ? OFFSET ?`,
    [getNowInTimezone('Asia/Kolkata').dateStr, ...values, params.limit, params.offset],
  );

  const deptsByBatchId = await loadBatchDepartmentsMap(
    pool,
    rows.map((r) => Number(r.id)),
  );
  const data: BatchDto[] = rows.map((r) => mapBatchRow(r, deptsByBatchId.get(Number(r.id))));
  return { data, pagination: buildPaginationMeta(params.page, params.limit, totalRecords) };
}

async function loadBatchDepartmentsMap(
  executor: Parameters<typeof queryRows>[0],
  batchIds: number[],
): Promise<Map<number, Array<{ id: number; code: string; name: string }>>> {
  const map = new Map<number, Array<{ id: number; code: string; name: string }>>();
  if (batchIds.length === 0) return map;

  const placeholders = batchIds.map(() => '?').join(',');
  const rows = await queryRows<BatchDeptRow>(
    executor,
    `SELECT bd.batch_id, d.id AS department_id, d.code, d.name
     FROM batch_departments bd
     INNER JOIN departments d ON d.id = bd.department_id AND d.deleted_at IS NULL
     WHERE bd.batch_id IN (${placeholders})
     ORDER BY d.id ASC`,
    batchIds,
  );

  for (const r of rows) {
    const list = map.get(Number(r.batch_id)) ?? [];
    list.push({ id: Number(r.department_id), code: r.code, name: r.name });
    map.set(Number(r.batch_id), list);
  }
  return map;
}

function mapBatchRow(
  r: BatchRow,
  linkedDepartments?: Array<{ id: number; code: string; name: string }>,
): BatchDto {
  const departments =
    linkedDepartments && linkedDepartments.length > 0
      ? linkedDepartments
      : r.department_id && r.department_code
        ? [{ id: Number(r.department_id), code: r.department_code, name: r.department_name ?? '' }]
        : [];

  return {
    id: Number(r.id),
    departmentId: departments[0]?.id ?? (r.department_id ? Number(r.department_id) : null),
    departmentCode:
      departments.length > 0
        ? departments.map((d) => d.code).join(', ')
        : (r.department_code ?? 'MULTI'),
    departmentName:
      departments.length > 0
        ? departments.map((d) => d.name).join(', ')
        : (r.department_name ?? ''),
    departments,
    name: r.name,
    academicYear: r.academic_year,
    startDate:
      r.start_date instanceof Date ? r.start_date.toISOString().slice(0, 10) : String(r.start_date).slice(0, 10),
    endDate: r.end_date
      ? r.end_date instanceof Date
        ? r.end_date.toISOString().slice(0, 10)
        : String(r.end_date).slice(0, 10)
      : null,
    timezone: r.timezone ?? 'Asia/Kolkata',
    dailyNotificationTime: r.daily_notification_time
      ? String(r.daily_notification_time).slice(0, 5)
      : '00:00',
    includeSaturdays: r.include_saturdays !== undefined ? Boolean(r.include_saturdays) : true,
    status: r.status,
    currentAcademicDay:
      r.computed_academic_day !== null && r.computed_academic_day !== undefined
        ? Number(r.computed_academic_day)
        : Number(r.current_academic_day ?? 1),
    allowFutureTasks: Boolean(r.allow_future_tasks),
    scheduleApprovalStatus: r.schedule_approval_status ?? 'NONE',
    studentCount: Number(r.student_count ?? 0),
    coordinatorCount: Number(r.coordinator_count ?? 0),
    version: Number(r.version),
    createdAt: new Date(r.created_at).toISOString(),
  };
}

export async function createBatch(
  actor: RequestUser,
  body: {
    departmentId?: number;
    departmentIds?: number[];
    name: string;
    academicYear: string;
    startDate: string;
    endDate?: string | null;
    timezone?: string;
    dailyNotificationTime?: string;
    includeSaturdays?: boolean;
    status: string;
  },
  ipAddress: string | null,
): Promise<BatchDto> {
  const deptIds = Array.from(
    new Set([
      ...(body.departmentIds ?? []),
      ...(body.departmentId ? [body.departmentId] : []),
    ]),
  );

  return withTransaction(async (conn) => {
    const placeholders = deptIds.map(() => '?').join(',');
    const deptRows = await queryRows<RowDataPacket & { id: number }>(
      conn,
      `SELECT id FROM departments WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
      deptIds,
    );
    if (deptRows.length !== deptIds.length) {
      throw new NotFoundError('One or more selected departments were not found');
    }

    const primaryDeptId = deptIds[0] ?? null;
    const tz = body.timezone?.trim() || 'Asia/Kolkata';
    const notifTime = body.dailyNotificationTime ? `${body.dailyNotificationTime}:00` : '00:00:00';
    const incSat = body.includeSaturdays === false ? 0 : 1;
    const res = await executeStatement(
      conn,
      `INSERT INTO batches
        (department_id, name, academic_year, start_date, end_date, timezone, daily_notification_time, include_saturdays, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        primaryDeptId,
        body.name.trim(),
        body.academicYear.trim(),
        body.startDate,
        body.endDate ?? null,
        tz,
        notifTime,
        incSat,
        body.status,
      ],
    );
    const id = Number(res.insertId);

    for (const dId of deptIds) {
      await executeStatement(
        conn,
        'INSERT IGNORE INTO batch_departments (batch_id, department_id) VALUES (?, ?)',
        [id, dId],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_CREATED',
      entityType: 'BATCH',
      entityId: id,
      details: { ...body, departmentIds: deptIds },
      ipAddress,
    });

    const rows = await queryRows<BatchRow>(
      conn,
      `SELECT b.*, d.code AS department_code, d.name AS department_name,
              0 AS student_count, 0 AS coordinator_count
       FROM batches b
       LEFT JOIN departments d ON d.id = b.department_id
       WHERE b.id = ?`,
      [id],
    );
    const deptsMap = await loadBatchDepartmentsMap(conn, [id]);
    return mapBatchRow(rows[0]!, deptsMap.get(id));
  });
}

export async function updateBatch(
  actor: RequestUser,
  batchId: number,
  body: {
    name?: string;
    academicYear?: string;
    startDate?: string;
    status?: string;
    endDate?: string | null;
    timezone?: string;
    dailyNotificationTime?: string;
    includeSaturdays?: boolean;
    holidayDates?: string[];
    workingDates?: string[];
    currentAcademicDay?: number;
    allowFutureTasks?: boolean;
    departmentIds?: number[];
    version: number;
  },
  ipAddress: string | null,
): Promise<BatchDto> {
  return withTransaction(async (conn) => {
    const existing = await queryRows<
      RowDataPacket & {
        version: number;
        start_date: Date | string;
        end_date: Date | string | null;
        timezone: string;
        include_saturdays: number;
      }
    >(
      conn,
      'SELECT id, version, start_date, end_date, timezone, include_saturdays FROM batches WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [batchId],
    );
    if (existing.length === 0) {
      throw new NotFoundError('Batch not found');
    }
    const prevBatch = existing[0]!;

    const updates: string[] = ['version = version + 1'];
    const params: unknown[] = [];
    if (body.name !== undefined) {
      updates.push('name = ?');
      params.push(body.name.trim());
    }
    if (body.academicYear !== undefined) {
      updates.push('academic_year = ?');
      params.push(body.academicYear.trim());
    }
    if (body.startDate !== undefined) {
      updates.push('start_date = ?');
      params.push(body.startDate);
    }
    if (body.status !== undefined) {
      updates.push('status = ?');
      params.push(body.status);
    }
    if (body.endDate !== undefined) {
      updates.push('end_date = ?');
      params.push(body.endDate);
    }
    if (body.timezone !== undefined) {
      updates.push('timezone = ?');
      params.push(body.timezone.trim());
    }
    if (body.dailyNotificationTime !== undefined) {
      updates.push('daily_notification_time = ?');
      params.push(`${body.dailyNotificationTime}:00`);
    }
    if (body.includeSaturdays !== undefined) {
      updates.push('include_saturdays = ?');
      params.push(body.includeSaturdays ? 1 : 0);
    }
    if (body.currentAcademicDay !== undefined) {
      updates.push('current_academic_day = ?');
      params.push(body.currentAcademicDay);
    }
    if (body.allowFutureTasks !== undefined) {
      updates.push('allow_future_tasks = ?');
      params.push(body.allowFutureTasks ? 1 : 0);
    }

    const uniqueDeptIds = body.departmentIds
      ? Array.from(new Set(body.departmentIds))
      : undefined;
    if (uniqueDeptIds && uniqueDeptIds.length > 0) {
      const placeholders = uniqueDeptIds.map(() => '?').join(',');
      const validDepts = await queryRows<RowDataPacket>(
        conn,
        `SELECT id FROM departments WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        uniqueDeptIds,
      );
      if (validDepts.length !== uniqueDeptIds.length) {
        throw new NotFoundError('One or more selected departments were not found');
      }
      updates.push('department_id = ?');
      params.push(uniqueDeptIds[0]);
    }

    const res = await executeStatement(
      conn,
      `UPDATE batches SET ${updates.join(', ')} WHERE id = ? AND version = ? AND deleted_at IS NULL`,
      [...params, batchId, body.version],
    );
    if (res.affectedRows === 0) {
      throw new VersionConflictError('Batch was modified by another user');
    }

    if (uniqueDeptIds && uniqueDeptIds.length > 0) {
      await executeStatement(conn, 'DELETE FROM batch_departments WHERE batch_id = ?', [batchId]);
      for (const dId of uniqueDeptIds) {
        await executeStatement(
          conn,
          'INSERT IGNORE INTO batch_departments (batch_id, department_id) VALUES (?, ?)',
          [batchId, dId],
        );
      }
    }

    const calendarImpacted =
      body.startDate !== undefined ||
      body.endDate !== undefined ||
      body.includeSaturdays !== undefined ||
      body.timezone !== undefined ||
      (body.holidayDates && body.holidayDates.length > 0) ||
      (body.workingDates && body.workingDates.length > 0);

    if (calendarImpacted) {
      const prevStartStr =
        prevBatch.start_date instanceof Date
          ? prevBatch.start_date.toISOString().slice(0, 10)
          : String(prevBatch.start_date).slice(0, 10);
      const prevEndStr = prevBatch.end_date
        ? prevBatch.end_date instanceof Date
          ? prevBatch.end_date.toISOString().slice(0, 10)
          : String(prevBatch.end_date).slice(0, 10)
        : null;
      const nextStartDate = body.startDate ?? prevStartStr;
      const startDateChanged = body.startDate !== undefined && body.startDate !== prevStartStr;
      const endDateExplicitlyChanged =
        body.endDate !== undefined && body.endDate !== prevEndStr;
      const nextEndDate =
        body.endDate !== undefined ? body.endDate : prevEndStr;
      const autoUpdateEndDate = startDateChanged && !endDateExplicitlyChanged;
      const nextTz = body.timezone?.trim() || prevBatch.timezone || 'Asia/Kolkata';
      const nextIncSat =
        body.includeSaturdays !== undefined
          ? body.includeSaturdays
          : Boolean(prevBatch.include_saturdays ?? 1);

      await recalculateBatchCalendarInTx(conn, batchId, {
        startDate: nextStartDate,
        endDate: nextEndDate,
        timezone: nextTz,
        includeSaturdays: nextIncSat,
        holidayDates: body.holidayDates,
        workingDates: body.workingDates,
        autoUpdateEndDate,
        actorId: actor.id,
        previousStartDate: prevStartStr,
        previousEndDate: prevEndStr,
        reason: startDateChanged
          ? `Start date updated from ${prevStartStr} to ${nextStartDate}`
          : 'Batch calendar settings updated by Admin',
      });
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_UPDATED',
      entityType: 'BATCH',
      entityId: batchId,
      details: body,
      ipAddress,
    });

    const rows = await queryRows<BatchRow>(
      conn,
      `SELECT b.*, d.code AS department_code, d.name AS department_name,
              (SELECT COUNT(*) FROM student_batch_assignments sba WHERE sba.batch_id = b.id AND sba.is_current = 1) AS student_count,
              (SELECT COUNT(*) FROM batch_coordinators bc WHERE bc.batch_id = b.id) AS coordinator_count
       FROM batches b
       LEFT JOIN departments d ON d.id = b.department_id
       WHERE b.id = ?`,
      [batchId],
    );
    const deptsMap = await loadBatchDepartmentsMap(conn, [batchId]);
    return mapBatchRow(rows[0]!, deptsMap.get(batchId));
  });
}

export async function getNotificationSettings(batchId?: number): Promise<{
  dailyNotificationTime: string;
  defaultTimezone: string;
  batchId: number | null;
}> {
  const pool = getPool();
  if (batchId) {
    const bRows = await queryRows<
      RowDataPacket & { timezone: string; daily_notification_time: string }
    >(
      pool,
      'SELECT timezone, daily_notification_time FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [batchId],
    );
    if (bRows[0]) {
      return {
        dailyNotificationTime: String(bRows[0].daily_notification_time).slice(0, 5),
        defaultTimezone: String(bRows[0].timezone || 'Asia/Kolkata'),
        batchId,
      };
    }
  }

  const rows = await queryRows<RowDataPacket & { setting_key: string; setting_value: string }>(
    pool,
    "SELECT setting_key, setting_value FROM platform_settings WHERE setting_key IN ('daily_notification_time', 'default_timezone')",
  );
  const map = new Map(rows.map((r) => [r.setting_key, r.setting_value]));
  return {
    dailyNotificationTime: (map.get('daily_notification_time') ?? '00:00').slice(0, 5),
    defaultTimezone: map.get('default_timezone') ?? 'Asia/Kolkata',
    batchId: null,
  };
}

export async function updateNotificationSettings(
  actor: RequestUser,
  body: { dailyNotificationTime: string; timezone?: string; batchId?: number },
  ipAddress: string | null,
): Promise<{ dailyNotificationTime: string; defaultTimezone: string; batchId: number | null }> {
  return withTransaction(async (conn) => {
    const tz = body.timezone?.trim() || 'Asia/Kolkata';
    if (body.batchId) {
      const res = await executeStatement(
        conn,
        `UPDATE batches
         SET daily_notification_time = ?, timezone = ?, version = version + 1
         WHERE id = ? AND deleted_at IS NULL`,
        [`${body.dailyNotificationTime}:00`, tz, body.batchId],
      );
      if (res.affectedRows === 0) {
        throw new NotFoundError('Target batch not found');
      }
    } else {
      await executeStatement(
        conn,
        `INSERT INTO platform_settings (setting_key, setting_value, updated_by_id)
         VALUES ('daily_notification_time', ?, ?), ('default_timezone', ?, ?)
         ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_by_id = VALUES(updated_by_id)`,
        [body.dailyNotificationTime, actor.id, tz, actor.id],
      );
      await executeStatement(
        conn,
        `UPDATE batches
         SET daily_notification_time = ?, timezone = ?
         WHERE deleted_at IS NULL`,
        [`${body.dailyNotificationTime}:00`, tz],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'NOTIFICATION_SCHEDULE_TIME_UPDATED',
      entityType: body.batchId ? 'BATCH' : 'PLATFORM_SETTINGS',
      entityId: String(body.batchId ?? 'GLOBAL'),
      details: body,
      ipAddress,
    });

    return {
      dailyNotificationTime: body.dailyNotificationTime,
      defaultTimezone: tz,
      batchId: body.batchId ?? null,
    };
  });
}

export async function setGlobalFutureTasksVisibility(
  actor: RequestUser,
  allowFutureTasks: boolean,
  ipAddress: string | null,
) {
  return withTransaction(async (conn) => {
    const res = await executeStatement(
      conn,
      'UPDATE batches SET allow_future_tasks = ?, version = version + 1 WHERE deleted_at IS NULL',
      [allowFutureTasks ? 1 : 0],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'GLOBAL_FUTURE_TASKS_VISIBILITY_UPDATED',
      entityType: 'BATCH_SETTINGS',
      entityId: 'ALL',
      details: { allowFutureTasks, updatedBatches: res.affectedRows },
      ipAddress,
    });

    return { updatedBatches: Number(res.affectedRows), allowFutureTasks };
  });
}

export async function assignCoordinatorsToBatch(
  actor: RequestUser,
  batchId: number,
  coordinatorIds: number[],
  ipAddress: string | null,
): Promise<void> {
  await withTransaction(async (conn) => {
    const batchRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT id FROM batches WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [batchId],
    );
    if (batchRows.length === 0) {
      throw new NotFoundError('Batch not found');
    }

    await executeStatement(conn, 'DELETE FROM batch_coordinators WHERE batch_id = ?', [batchId]);
    for (const coordId of coordinatorIds) {
      const coordRows = await queryRows<RowDataPacket & { role: string }>(
        conn,
        'SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL',
        [coordId],
      );
      if (coordRows.length === 0 || coordRows[0]!.role !== ROLES.COORDINATOR) {
        throw new ConflictError(`User ${coordId} is not an active coordinator`);
      }
      await executeStatement(
        conn,
        'INSERT INTO batch_coordinators (batch_id, coordinator_id, assigned_by) VALUES (?, ?, ?)',
        [batchId, coordId, actor.id],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_COORDINATORS_UPDATED',
      entityType: 'BATCH',
      entityId: batchId,
      details: { coordinatorIds },
      ipAddress,
    });
  });
}

export async function listCoordinators(rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { id: 'u.id', fullName: 'u.full_name', email: 'u.email', createdAt: 'u.created_at' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ["u.role = 'COORDINATOR'", 'u.deleted_at IS NULL'];
  const values: unknown[] = [];

  if (params.status) {
    conditions.push('u.status = ?');
    values.push(params.status);
  }
  if (params.search) {
    conditions.push('(u.full_name LIKE ? OR u.email LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM users u WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<CoordinatorRow>(
    pool,
    `SELECT u.id, u.email, u.full_name, u.status, u.created_at
     FROM users u
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${params.sortOrder}, u.id DESC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  const coordIds = rows.map((r) => Number(r.id));
  const batchMap = new Map<number, Array<{ id: number; name: string }>>();
  if (coordIds.length > 0) {
    const placeholders = coordIds.map(() => '?').join(',');
    const batchRows = await queryRows<
      RowDataPacket & { coordinator_id: number; batch_id: number; batch_name: string }
    >(
      pool,
      `SELECT bc.coordinator_id, b.id AS batch_id, b.name AS batch_name
       FROM batch_coordinators bc
       INNER JOIN batches b ON b.id = bc.batch_id AND b.deleted_at IS NULL
       WHERE bc.coordinator_id IN (${placeholders})`,
      coordIds,
    );
    for (const br of batchRows) {
      const list = batchMap.get(Number(br.coordinator_id)) ?? [];
      list.push({ id: Number(br.batch_id), name: br.batch_name });
      batchMap.set(Number(br.coordinator_id), list);
    }
  }

  const data: CoordinatorDto[] = rows.map((r) => ({
    id: Number(r.id),
    email: r.email,
    fullName: r.full_name,
    status: r.status,
    assignedBatches: batchMap.get(Number(r.id)) ?? [],
    createdAt: new Date(r.created_at).toISOString(),
  }));

  return { data, pagination: buildPaginationMeta(params.page, params.limit, totalRecords) };
}

export async function createCoordinator(
  actor: RequestUser,
  body: { email: string; fullName: string; password: string; batchIds: number[] },
  ipAddress: string | null,
): Promise<CoordinatorDto> {
  return withTransaction(async (conn) => {
    const passwordHash = await bcrypt.hash(body.password, 12);
    const res = await executeStatement(
      conn,
      'INSERT INTO users (email, password_hash, full_name, role, status) VALUES (?, ?, ?, ?, ?)',
      [body.email.toLowerCase(), passwordHash, body.fullName, ROLES.COORDINATOR, USER_STATUS.ACTIVE],
    );
    const coordinatorId = Number(res.insertId);

    for (const batchId of body.batchIds) {
      await executeStatement(
        conn,
        'INSERT INTO batch_coordinators (batch_id, coordinator_id, assigned_by) VALUES (?, ?, ?)',
        [batchId, coordinatorId, actor.id],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'COORDINATOR_CREATED',
      entityType: 'USER',
      entityId: coordinatorId,
      details: { email: body.email.toLowerCase(), batchIds: body.batchIds },
      ipAddress,
    });

    return {
      id: coordinatorId,
      email: body.email.toLowerCase(),
      fullName: body.fullName,
      status: USER_STATUS.ACTIVE,
      assignedBatches: [],
      createdAt: new Date().toISOString(),
    };
  });
}

export async function updateCoordinator(
  actor: RequestUser,
  coordinatorId: number,
  body: { fullName?: string; status?: 'ACTIVE' | 'INACTIVE'; batchIds?: number[] },
  ipAddress: string | null,
): Promise<void> {
  await withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket>(
      conn,
      "SELECT id FROM users WHERE id = ? AND role = 'COORDINATOR' AND deleted_at IS NULL FOR UPDATE",
      [coordinatorId],
    );
    if (rows.length === 0) {
      throw new NotFoundError('Coordinator not found');
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    if (body.fullName !== undefined) {
      updates.push('full_name = ?');
      params.push(body.fullName);
    }
    if (body.status !== undefined) {
      updates.push('status = ?');
      params.push(body.status);
    }
    if (updates.length > 0) {
      await executeStatement(conn, `UPDATE users SET ${updates.join(', ')} WHERE id = ?`, [
        ...params,
        coordinatorId,
      ]);
    }
    if (body.status && body.status !== 'ACTIVE') {
      await executeStatement(
        conn,
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
        [coordinatorId],
      );
    }
    if (body.batchIds !== undefined) {
      await executeStatement(conn, 'DELETE FROM batch_coordinators WHERE coordinator_id = ?', [
        coordinatorId,
      ]);
      for (const batchId of body.batchIds) {
        await executeStatement(
          conn,
          'INSERT INTO batch_coordinators (batch_id, coordinator_id, assigned_by) VALUES (?, ?, ?)',
          [batchId, coordinatorId, actor.id],
        );
      }
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'COORDINATOR_UPDATED',
      entityType: 'USER',
      entityId: coordinatorId,
      details: body,
      ipAddress,
    });
  });
}

export async function updateCoordinatorStatus(
  actor: RequestUser,
  coordinatorId: number,
  status: 'ACTIVE' | 'INACTIVE',
  reason: string | undefined,
  ipAddress: string | null,
): Promise<{ id: number; status: 'ACTIVE' | 'INACTIVE' }> {
  return withTransaction(async (conn) => {
    const rows = await queryRows<RowDataPacket & { status: string }>(
      conn,
      "SELECT id, status FROM users WHERE id = ? AND role = 'COORDINATOR' AND deleted_at IS NULL FOR UPDATE",
      [coordinatorId],
    );
    if (!rows[0]) {
      throw new NotFoundError('Coordinator not found');
    }

    await executeStatement(conn, 'UPDATE users SET status = ? WHERE id = ?', [status, coordinatorId]);
    if (status !== 'ACTIVE') {
      await executeStatement(
        conn,
        'UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = ? AND revoked_at IS NULL',
        [coordinatorId],
      );
    }

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: status === 'ACTIVE' ? 'COORDINATOR_REACTIVATED' : 'COORDINATOR_DEACTIVATED',
      entityType: 'USER',
      entityId: coordinatorId,
      details: { previousStatus: rows[0].status, newStatus: status, reason: reason ?? null },
      ipAddress,
    });

    return { id: coordinatorId, status };
  });
}

export async function previewBatchDeleteImpact(batchId: number): Promise<BatchDeleteImpactDto> {
  const pool = getPool();
  const [batch] = await queryRows<RowDataPacket & { id: number; name: string }>(
    pool,
    'SELECT id, name FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [batchId],
  );
  if (!batch) {
    throw new NotFoundError('Batch not found');
  }

  const [agg] = await queryRows<RowDataPacket>(
    pool,
    `SELECT
       (SELECT COUNT(*) FROM student_batch_assignments sba
        INNER JOIN students s ON s.id = sba.student_id AND s.deleted_at IS NULL
        WHERE sba.batch_id = ? AND sba.is_current = 1) AS studentsCount,
       (SELECT COUNT(*) FROM batch_coordinators WHERE batch_id = ?) AS coordinatorsCount,
       (SELECT COUNT(*) FROM batch_college_schedule_items WHERE batch_id = ?) AS collegeItemsCount,
       (SELECT COUNT(*) FROM home_study_plans WHERE batch_id = ?) AS homePlansCount,
       (SELECT COUNT(*) FROM assessments WHERE batch_id = ?) AS assessmentsCount,
       (SELECT COUNT(*) FROM assessment_attempts aa
        INNER JOIN assessments a ON a.id = aa.assessment_id
        WHERE a.batch_id = ?) AS assessmentAttemptsCount,
       (SELECT COUNT(*) FROM contests WHERE batch_id = ? AND deleted_at IS NULL) AS contestsCount,
       (SELECT COUNT(*) FROM submissions sub
        INNER JOIN contests c ON c.id = sub.contest_id
        WHERE c.batch_id = ?) AS contestSubmissionsCount`,
    [batchId, batchId, batchId, batchId, batchId, batchId, batchId, batchId],
  );

  return {
    batchId,
    batchName: String(batch.name),
    studentsCount: Number(agg?.studentsCount ?? 0),
    coordinatorsCount: Number(agg?.coordinatorsCount ?? 0),
    collegeItemsCount: Number(agg?.collegeItemsCount ?? 0),
    homePlansCount: Number(agg?.homePlansCount ?? 0),
    assessmentsCount: Number(agg?.assessmentsCount ?? 0),
    assessmentAttemptsCount: Number(agg?.assessmentAttemptsCount ?? 0),
    contestsCount: Number(agg?.contestsCount ?? 0),
    contestSubmissionsCount: Number(agg?.contestSubmissionsCount ?? 0),
  };
}

export async function deleteBatch(
  actor: RequestUser,
  batchId: number,
  confirmBatchName: string,
  ipAddress: string | null,
): Promise<{ deleted: boolean; batchId: number }> {
  return withTransaction(async (conn) => {
    const [batch] = await queryRows<RowDataPacket & { id: number; name: string }>(
      conn,
      'SELECT id, name FROM batches WHERE id = ? AND deleted_at IS NULL FOR UPDATE',
      [batchId],
    );
    if (!batch) {
      throw new NotFoundError('Batch not found');
    }
    if (confirmBatchName.trim().toLowerCase() !== String(batch.name).trim().toLowerCase()) {
      throw new ValidationError(
        `Confirmation batch name does not match "${batch.name}". Batch deletion aborted.`,
      );
    }

    // End active student batch assignments, unbind coordinators, clear pending/unattempted generated schedules, and soft-delete contests + batch
    await executeStatement(
      conn,
      'UPDATE student_batch_assignments SET is_current = 0, ended_at = NOW() WHERE batch_id = ? AND is_current = 1',
      [batchId],
    );
    await executeStatement(conn, 'DELETE FROM batch_coordinators WHERE batch_id = ?', [batchId]);
    await executeStatement(conn, 'DELETE FROM batch_college_schedule_items WHERE batch_id = ?', [
      batchId,
    ]);
    await executeStatement(conn, 'DELETE FROM home_study_plans WHERE batch_id = ?', [batchId]);
    await executeStatement(
      conn,
      `DELETE a FROM assessments a
       LEFT JOIN assessment_attempts aa ON aa.assessment_id = a.id
       WHERE a.batch_id = ? AND aa.id IS NULL`,
      [batchId],
    );
    await executeStatement(
      conn,
      `UPDATE contests SET deleted_at = NOW()
       WHERE batch_id = ? AND deleted_at IS NULL`,
      [batchId],
    );
    await executeStatement(
      conn,
      `UPDATE batches SET deleted_at = NOW(), status = 'ARCHIVED', version = version + 1 WHERE id = ?`,
      [batchId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'BATCH_DELETED',
      entityType: 'BATCH',
      entityId: batchId,
      details: { batchName: batch.name, confirmBatchName },
      ipAddress,
    });

    return { deleted: true, batchId };
  });
}

export async function getAdminDashboardSummary(batchId?: number): Promise<AdminDashboardSummaryDto> {
  const pool = getPool();
  const istToday = getNowInTimezone('Asia/Kolkata').dateStr;

  let selectedBatchName: string | null = null;
  if (batchId) {
    const [bRow] = await queryRows<RowDataPacket & { id: number; name: string }>(
      pool,
      'SELECT id, name FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [batchId],
    );
    if (!bRow) {
      throw new NotFoundError('Selected batch not found');
    }
    selectedBatchName = String(bRow.name);
  }

  const studentBatchJoin = batchId
    ? 'INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1 AND sba.batch_id = ?'
    : '';
  const studentBatchParams = batchId ? [batchId] : [];

  const [counts] = await queryRows<RowDataPacket>(
    pool,
    `SELECT
       (SELECT COUNT(*) FROM departments d WHERE d.deleted_at IS NULL${
         batchId
           ? ' AND (EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id) OR EXISTS (SELECT 1 FROM batches b WHERE b.id = ? AND b.department_id = d.id))'
           : ''
       }) AS departments,
       (SELECT COUNT(*) FROM batches WHERE deleted_at IS NULL${batchId ? ' AND id = ?' : ''}) AS batches,
       (SELECT COUNT(DISTINCT u.id) FROM users u${
         batchId ? ' INNER JOIN batch_coordinators bc ON bc.coordinator_id = u.id AND bc.batch_id = ?' : ''
       } WHERE u.role = 'COORDINATOR' AND u.deleted_at IS NULL) AS coordinators,
       (SELECT COUNT(DISTINCT u.id) FROM users u${
         batchId ? ' INNER JOIN batch_coordinators bc ON bc.coordinator_id = u.id AND bc.batch_id = ?' : ''
       } WHERE u.role = 'COORDINATOR' AND u.status = 'ACTIVE' AND u.deleted_at IS NULL) AS coordinatorsActive,
       (SELECT COUNT(DISTINCT u.id) FROM users u${
         batchId ? ' INNER JOIN batch_coordinators bc ON bc.coordinator_id = u.id AND bc.batch_id = ?' : ''
       } WHERE u.role = 'COORDINATOR' AND u.status = 'INACTIVE' AND u.deleted_at IS NULL) AS coordinatorsInactive,
       (SELECT COUNT(*) FROM students s INNER JOIN users u ON u.id = s.user_id ${studentBatchJoin} WHERE s.deleted_at IS NULL AND u.deleted_at IS NULL) AS students,
       (SELECT COUNT(*) FROM students s INNER JOIN users u ON u.id = s.user_id ${studentBatchJoin} WHERE s.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status = 'ACTIVE') AS studentsActive,
       (SELECT COUNT(*) FROM students s INNER JOIN users u ON u.id = s.user_id ${studentBatchJoin} WHERE s.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status = 'PENDING_APPROVAL') AS studentsPending,
       (SELECT COUNT(*) FROM students s INNER JOIN users u ON u.id = s.user_id ${studentBatchJoin} WHERE s.deleted_at IS NULL AND u.deleted_at IS NULL AND u.status = 'INACTIVE') AS studentsInactive,
       (SELECT COUNT(*) FROM ai_questions WHERE review_status = 'APPROVED' AND deleted_at IS NULL) AS questionsApproved,
       (SELECT COUNT(*) FROM ai_questions WHERE review_status = 'PENDING' AND deleted_at IS NULL) AS questionsPending,
       (SELECT COUNT(*) FROM contests WHERE deleted_at IS NULL${batchId ? ' AND batch_id = ?' : ''}) AS contests,
       (SELECT COUNT(*) FROM contests WHERE status = 'PUBLISHED' AND deleted_at IS NULL${batchId ? ' AND batch_id = ?' : ''}) AS contestsPublished,
       (SELECT COUNT(*) FROM contests WHERE status IN ('DRAFT', 'PENDING_APPROVAL') AND deleted_at IS NULL${batchId ? ' AND batch_id = ?' : ''}) AS contestsPendingApproval,
       (SELECT COUNT(*) FROM batches WHERE deleted_at IS NULL AND schedule_approval_status = 'PENDING_APPROVAL'${batchId ? ' AND id = ?' : ''}) AS pendingScheduleApprovals,
       (SELECT COUNT(*) FROM batch_college_schedule_items WHERE scheduled_date = ?${batchId ? ' AND batch_id = ?' : ''}) AS todayScheduledActivities,
       (SELECT COUNT(*) FROM assessments WHERE scheduled_date >= ?${batchId ? ' AND batch_id = ?' : ''}) AS upcomingAssessmentsCount,
       (SELECT COUNT(*) FROM student_login_sessions WHERE login_at >= DATE_SUB(NOW(), INTERVAL 48 HOUR)${batchId ? ' AND batch_id = ?' : ''}) AS activeLoginSessions48h`,
    [
      ...(batchId ? [batchId, batchId, batchId, batchId, batchId, batchId] : []),
      ...studentBatchParams,
      ...studentBatchParams,
      ...studentBatchParams,
      ...studentBatchParams,
      ...(batchId ? [batchId, batchId, batchId, batchId] : []),
      istToday,
      ...(batchId ? [batchId] : []),
      istToday,
      ...(batchId ? [batchId] : []),
      ...(batchId ? [batchId] : []),
    ],
  );

  const [assessAgg] = await queryRows<RowDataPacket>(
    pool,
    `SELECT COUNT(*) AS totalAttempts,
            SUM(CASE WHEN aa.passed = 1 THEN 1 ELSE 0 END) AS passedCount,
            ROUND(COALESCE(AVG(aa.percent_score), 0), 2) AS avgPercent
     FROM assessment_attempts aa
     INNER JOIN assessments a ON a.id = aa.assessment_id
     WHERE aa.attempt_status = 'SUBMITTED'${batchId ? ' AND a.batch_id = ?' : ''}`,
    batchId ? [batchId] : [],
  );

  const deptDistRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT d.id AS departmentId, d.code AS departmentCode, d.name AS departmentName,
            COUNT(DISTINCT s.id) AS studentCount
     FROM departments d
     LEFT JOIN students s ON s.department_id = d.id AND s.deleted_at IS NULL${
       batchId
         ? ' AND EXISTS (SELECT 1 FROM student_batch_assignments sba WHERE sba.student_id = s.id AND sba.is_current = 1 AND sba.batch_id = ?)'
         : ''
     }
     WHERE d.deleted_at IS NULL${
       batchId
         ? ' AND (EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id) OR EXISTS (SELECT 1 FROM batches b WHERE b.id = ? AND b.department_id = d.id))'
         : ''
     }
     GROUP BY d.id, d.code, d.name
     ORDER BY studentCount DESC, d.code ASC`,
    batchId ? [batchId, batchId, batchId] : [],
  );

  const batchDistRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT b.id AS batchId, b.name AS batchName, b.academic_year AS academicYear,
            b.schedule_approval_status AS scheduleApprovalStatus,
            COUNT(DISTINCT sba.student_id) AS studentCount
     FROM batches b
     LEFT JOIN student_batch_assignments sba ON sba.batch_id = b.id AND sba.is_current = 1
     LEFT JOIN students s ON s.id = sba.student_id AND s.deleted_at IS NULL
     WHERE b.deleted_at IS NULL${batchId ? ' AND b.id = ?' : ''}
     GROUP BY b.id, b.name, b.academic_year, b.schedule_approval_status
     ORDER BY b.id DESC`,
    batchId ? [batchId] : [],
  );

  const upcomingRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT a.id, a.title, a.assessment_kind AS assessmentKind, b.name AS batchName,
            d.code AS departmentCode, a.scheduled_date AS scheduledDate
     FROM assessments a
     INNER JOIN batches b ON b.id = a.batch_id AND b.deleted_at IS NULL
     LEFT JOIN departments d ON d.id = a.department_id
     WHERE a.scheduled_date >= ?${batchId ? ' AND a.batch_id = ?' : ''}
     ORDER BY a.scheduled_date ASC, a.id ASC
     LIMIT 6`,
    batchId ? [istToday, batchId] : [istToday],
  );

  const contestStatusRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT c.id, c.title, b.name AS batchName, c.week_number AS weekNumber,
            c.status, c.start_time AS startTime,
            (SELECT COUNT(DISTINCT x.student_id)
             FROM (
               SELECT student_id FROM submissions s WHERE s.contest_id = c.id
               UNION
               SELECT student_id FROM contest_mcq_submissions cms WHERE cms.contest_id = c.id
             ) x) AS participantsCount
     FROM contests c
     INNER JOIN batches b ON b.id = c.batch_id AND b.deleted_at IS NULL
     WHERE c.deleted_at IS NULL${batchId ? ' AND c.batch_id = ?' : ''}
     ORDER BY c.start_time DESC, c.id DESC
     LIMIT 6`,
    batchId ? [batchId] : [],
  );

  return {
    selectedBatchId: batchId ?? null,
    selectedBatchName,
    departments: Number(counts?.departments ?? 0),
    batches: Number(counts?.batches ?? 0),
    coordinators: Number(counts?.coordinators ?? 0),
    coordinatorsActive: Number(counts?.coordinatorsActive ?? 0),
    coordinatorsInactive: Number(counts?.coordinatorsInactive ?? 0),
    students: Number(counts?.students ?? 0),
    studentsActive: Number(counts?.studentsActive ?? 0),
    studentsPending: Number(counts?.studentsPending ?? 0),
    studentsInactive: Number(counts?.studentsInactive ?? 0),
    questionsApproved: Number(counts?.questionsApproved ?? 0),
    questionsPending: Number(counts?.questionsPending ?? 0),
    contests: Number(counts?.contests ?? 0),
    contestsPublished: Number(counts?.contestsPublished ?? 0),
    contestsPendingApproval: Number(counts?.contestsPendingApproval ?? 0),
    pendingScheduleApprovals: Number(counts?.pendingScheduleApprovals ?? 0),
    todayScheduledActivities: Number(counts?.todayScheduledActivities ?? 0),
    upcomingAssessmentsCount: Number(counts?.upcomingAssessmentsCount ?? 0),
    activeLoginSessions48h: Number(counts?.activeLoginSessions48h ?? 0),
    assessmentPerformanceSummary: {
      totalAttempts: Number(assessAgg?.totalAttempts ?? 0),
      passedCount: Number(assessAgg?.passedCount ?? 0),
      averagePercentScore: Number(assessAgg?.avgPercent ?? 0),
    },
    departmentDistribution: deptDistRows.map((r) => ({
      departmentId: Number(r.departmentId),
      departmentCode: String(r.departmentCode),
      departmentName: String(r.departmentName),
      studentCount: Number(r.studentCount ?? 0),
    })),
    batchDistribution: batchDistRows.map((r) => ({
      batchId: Number(r.batchId),
      batchName: String(r.batchName),
      academicYear: String(r.academicYear),
      studentCount: Number(r.studentCount ?? 0),
      scheduleApprovalStatus: (r.scheduleApprovalStatus ?? 'NONE') as AdminDashboardSummaryDto['batchDistribution'][number]['scheduleApprovalStatus'],
    })),
    upcomingAssessments: upcomingRows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      assessmentKind: String(r.assessmentKind),
      batchName: String(r.batchName),
      departmentCode: r.departmentCode ? String(r.departmentCode) : null,
      scheduledDate:
        r.scheduledDate instanceof Date
          ? r.scheduledDate.toISOString().slice(0, 10)
          : String(r.scheduledDate).slice(0, 10),
    })),
    weeklyContestStatuses: contestStatusRows.map((r) => ({
      id: Number(r.id),
      title: String(r.title),
      batchName: String(r.batchName),
      weekNumber: r.weekNumber !== null ? Number(r.weekNumber) : null,
      status: r.status,
      startTime: new Date(r.startTime as Date).toISOString(),
      participantsCount: Number(r.participantsCount ?? 0),
    })),
  };
}
