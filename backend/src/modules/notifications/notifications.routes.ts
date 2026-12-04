import { Router } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { executeStatement, getPool, queryRows } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { asyncHandler } from '../../utils/errors';
import { listUserNotifications, markNotificationRead } from './notifications.service';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get(
  '/',
  asyncHandler(async (req, res) => {
    const result = await listUserNotifications(req.user!.id, req.query);
    res.json({ success: true, ...result });
  }),
);

notificationsRouter.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const rows = await queryRows<RowDataPacket & { unreadCount: number }>(
      getPool(),
      'SELECT COUNT(*) AS unreadCount FROM notification_recipients WHERE user_id = ? AND is_read = 0',
      [req.user!.id],
    );
    res.json({ success: true, data: { unreadCount: Number(rows[0]?.unreadCount ?? 0) } });
  }),
);

notificationsRouter.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const data = await markNotificationRead(req.user!.id, Number(req.params.id));
    res.json({ success: true, data });
  }),
);

notificationsRouter.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await executeStatement(
      getPool(),
      'UPDATE notification_recipients SET is_read = 1, read_at = COALESCE(read_at, NOW()) WHERE user_id = ? AND is_read = 0',
      [req.user!.id],
    );
    res.json({ success: true, data: { updated: true } });
  }),
);
