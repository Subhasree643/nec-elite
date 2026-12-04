import { RowDataPacket } from 'mysql2/promise';
import { UserRole } from '@nec-elite/constants';
import type { AuditLogDto } from '@nec-elite/shared-types';
import { DbExecutor, executeStatement, getPool, queryRows } from '../../db/pool';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  parsePaginationParams,
} from '../../utils/pagination';

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'refreshtoken',
  'accesstoken',
  'secret',
  'authorization',
]);

function sanitizeDetails(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (REDACTED_KEYS.has(key.toLowerCase())) {
      out[key] = '[REDACTED]';
    } else if (value && typeof value === 'object' && !Array.isArray(value)) {
      out[key] = sanitizeDetails(value as Record<string, unknown>);
    } else {
      out[key] = value;
    }
  }
  return out;
}

export interface RecordAuditInput {
  actorId: number | null;
  actorRole: UserRole | null;
  action: string;
  entityType: string;
  entityId: string | number;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export async function recordAuditLog(
  executor: DbExecutor,
  input: RecordAuditInput,
): Promise<void> {
  const safeDetails = sanitizeDetails(input.details ?? {});
  await executeStatement(
    executor,
    `INSERT INTO audit_logs (actor_id, actor_role, action, entity_type, entity_id, details_json, ip_address)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      input.actorId,
      input.actorRole,
      input.action,
      input.entityType,
      String(input.entityId),
      JSON.stringify(safeDetails),
      input.ipAddress ?? null,
    ],
  );
}

interface AuditLogRow extends RowDataPacket {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  actor_role: UserRole | null;
  action: string;
  entity_type: string;
  entity_id: string;
  details_json: string | Record<string, unknown>;
  ip_address: string | null;
  created_at: Date;
}

export async function listAuditLogs(rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { createdAt: 'a.created_at', id: 'a.id', action: 'a.action' },
    'createdAt',
  );

  const conditions: string[] = ['1=1'];
  const values: unknown[] = [];

  if (params.search) {
    conditions.push('(a.action LIKE ? OR a.entity_type LIKE ? OR a.entity_id LIKE ?)');
    const like = `%${params.search}%`;
    values.push(like, like, like);
  }
  if (params.status) {
    conditions.push('a.action = ?');
    values.push(params.status);
  }
  if (params.fromDate) {
    conditions.push('a.created_at >= ?');
    values.push(`${params.fromDate} 00:00:00`);
  }
  if (params.toDate) {
    conditions.push('a.created_at <= ?');
    values.push(`${params.toDate} 23:59:59`);
  }

  const cursor = decodeCursor((rawQuery as { cursor?: string })?.cursor);
  const whereClause = conditions.join(' AND ');
  const pool = getPool();

  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM audit_logs a WHERE ${whereClause}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  let dataSql = `
    SELECT a.id, a.actor_id, u.full_name AS actor_name, a.actor_role, a.action,
           a.entity_type, a.entity_id, a.details_json, a.ip_address, a.created_at
    FROM audit_logs a
    LEFT JOIN users u ON u.id = a.actor_id
    WHERE ${whereClause}
  `;
  const dataValues = [...values];

  if (cursor) {
    dataSql += ' AND (a.created_at < ? OR (a.created_at = ? AND a.id < ?))';
    dataValues.push(new Date(cursor.createdAt), new Date(cursor.createdAt), cursor.id);
    dataSql += ' ORDER BY a.created_at DESC, a.id DESC LIMIT ?';
    dataValues.push(params.limit);
  } else {
    dataSql += ` ORDER BY ${params.sortColumn} ${params.sortOrder}, a.id ${params.sortOrder} LIMIT ? OFFSET ?`;
    dataValues.push(params.limit, params.offset);
  }

  const rows = await queryRows<AuditLogRow>(pool, dataSql, dataValues);
  const data: AuditLogDto[] = rows.map((row) => ({
    id: row.id,
    actorId: row.actor_id,
    actorName: row.actor_name,
    actorRole: row.actor_role,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details:
      typeof row.details_json === 'string'
        ? (JSON.parse(row.details_json) as Record<string, unknown>)
        : row.details_json,
    ipAddress: row.ip_address,
    createdAt: new Date(row.created_at).toISOString(),
  }));

  const lastRow = rows[rows.length - 1];
  const nextCursor =
    rows.length === params.limit && lastRow
      ? encodeCursor(lastRow.created_at, lastRow.id)
      : null;

  return {
    data,
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords, nextCursor),
  };
}
