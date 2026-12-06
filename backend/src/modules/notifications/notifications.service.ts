import { RowDataPacket } from 'mysql2/promise';
import type { NotificationDto } from '@nec-elite/shared-types';
import { DbExecutor, executeStatement, getPool, queryRows } from '../../db/pool';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  parsePaginationParams,
} from '../../utils/pagination';
import { NotFoundError } from '../../utils/errors';

export async function sendBatchNotification(
  executor: DbExecutor,
  input: {
    batchId: number;
    title: string;
    message: string;
    category: string;
    createdById: number | null;
  },
): Promise<{ notificationId: number; recipientCount: number }> {
  const notifRes = await executeStatement(
    executor,
    'INSERT INTO notifications (batch_id, title, message, category, created_by_id) VALUES (?, ?, ?, ?, ?)',
    [input.batchId, input.title, input.message, input.category, input.createdById],
  );
  const notificationId = Number(notifRes.insertId);

  const studentUserRows = await queryRows<RowDataPacket & { user_id: number }>(
    executor,
    `SELECT DISTINCT s.user_id
     FROM student_batch_assignments sba
     INNER JOIN students s ON s.id = sba.student_id AND s.deleted_at IS NULL
     INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
     WHERE sba.batch_id = ? AND sba.is_current = 1`,
    [input.batchId],
  );

  for (const row of studentUserRows) {
    await executeStatement(
      executor,
      'INSERT IGNORE INTO notification_recipients (notification_id, user_id) VALUES (?, ?)',
      [notificationId, row.user_id],
    );
  }

  return { notificationId, recipientCount: studentUserRows.length };
}

interface NotificationRow extends RowDataPacket {
  id: number;
  title: string;
  message: string;
  category: string;
  reference_type: string | null;
  reference_id: number | null;
  target_path: string | null;
  is_read: number;
  read_at: Date | null;
  created_at: Date;
}

export async function listUserNotifications(userId: number, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    { createdAt: 'nr.created_at', id: 'nr.id' },
    'createdAt',
  );
  const pool = getPool();
  const conditions = ['nr.user_id = ?'];
  const values: unknown[] = [userId];

  if (params.status === 'UNREAD') {
    conditions.push('nr.is_read = 0');
  } else if (params.status === 'READ') {
    conditions.push('nr.is_read = 1');
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM notification_recipients nr WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const cursor = decodeCursor((rawQuery as { cursor?: string })?.cursor);
  let sql = `
    SELECT nr.id, n.title, n.message, n.category,
           n.reference_type, n.reference_id, n.target_path,
           nr.is_read, nr.read_at, nr.created_at
    FROM notification_recipients nr
    INNER JOIN notifications n ON n.id = nr.notification_id
    WHERE ${where}
  `;
  const dataValues = [...values];

  if (cursor) {
    sql += ' AND (nr.created_at < ? OR (nr.created_at = ? AND nr.id < ?))';
    dataValues.push(new Date(cursor.createdAt), new Date(cursor.createdAt), cursor.id);
    sql += ' ORDER BY nr.created_at DESC, nr.id DESC LIMIT ?';
    dataValues.push(params.limit);
  } else {
    sql += ' ORDER BY nr.created_at DESC, nr.id DESC LIMIT ? OFFSET ?';
    dataValues.push(params.limit, params.offset);
  }

  const rows = await queryRows<NotificationRow>(pool, sql, dataValues);
  const data: NotificationDto[] = rows.map((r) => ({
    id: Number(r.id),
    title: r.title,
    message: r.message,
    category: r.category,
    referenceType: r.reference_type ? String(r.reference_type) : null,
    referenceId: r.reference_id ? Number(r.reference_id) : null,
    targetPath: r.target_path ? String(r.target_path) : null,
    isRead: Boolean(r.is_read),
    readAt: r.read_at ? new Date(r.read_at).toISOString() : null,
    createdAt: new Date(r.created_at).toISOString(),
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

export async function markNotificationRead(userId: number, recipientId: number) {
  const pool = getPool();
  const res = await executeStatement(
    pool,
    'UPDATE notification_recipients SET is_read = 1, read_at = COALESCE(read_at, NOW()) WHERE id = ? AND user_id = ?',
    [recipientId, userId],
  );
  if (res.affectedRows === 0) {
    throw new NotFoundError('Notification not found');
  }
  return { id: recipientId, isRead: true };
}
