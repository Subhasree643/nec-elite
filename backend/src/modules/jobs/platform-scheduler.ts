import { RowDataPacket } from 'mysql2/promise';
import { getPool, queryRows } from '../../db/pool';
import { getNowInTimezone } from '../../utils/timezone';
import { purgeExpiredStudentLoginActivity } from '../activity/login-activity.service';
import { runDailyNotificationsForBatchAndDate } from '../notifications/notification-dispatcher.service';

let schedulerHandle: NodeJS.Timeout | null = null;
let lastPurgeAt = 0;

export function startPlatformScheduler(): void {
  if (schedulerHandle) return;

  const tick = async () => {
    try {
      // 1. Run 48-hour login activity retention purge hourly
      if (Date.now() - lastPurgeAt >= 60 * 60 * 1000) {
        lastPurgeAt = Date.now();
        await purgeExpiredStudentLoginActivity();
      }

      // 2. Check each active published batch using its configured timezone & daily notification time
      const pool = getPool();
      const globalRows = await queryRows<RowDataPacket & { setting_value: string }>(
        pool,
        "SELECT setting_value FROM platform_settings WHERE setting_key = 'daily_notification_time' LIMIT 1",
      );
      const globalTime = (globalRows[0]?.setting_value ?? '00:00').slice(0, 5);

      const batches = await queryRows<
        RowDataPacket & {
          id: number;
          timezone: string | null;
          daily_notification_time: string | null;
        }
      >(
        pool,
        `SELECT id, timezone, daily_notification_time
         FROM batches
         WHERE deleted_at IS NULL
           AND status = 'ACTIVE'
           AND schedule_approval_status IN ('APPROVED', 'PUBLISHED')`,
      );

      for (const b of batches) {
        const tz = b.timezone?.trim() || 'Asia/Kolkata';
        const nowTz = getNowInTimezone(tz);
        const configuredTime = b.daily_notification_time
          ? String(b.daily_notification_time).slice(0, 5)
          : globalTime;

        if (nowTz.hhmm >= configuredTime) {
          // dedupe_key guarantees each day's notification is sent at most once per date/batch/dept
          await runDailyNotificationsForBatchAndDate(Number(b.id), nowTz.dateStr);
        }
      }
    } catch (err) {
      console.error('[PlatformScheduler] Background job error:', err);
    }
  };

  void tick();
  schedulerHandle = setInterval(() => {
    void tick();
  }, 60 * 1000);
}

export function stopPlatformScheduler(): void {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}
