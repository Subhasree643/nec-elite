-- NEC Elite Student Training Platform
-- Migration 009: Batch Timezones & Configurable Notification Time,
-- Batch Calendar Recalculation Support, Notification Deep Links, & Cohort Year Distinction
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Platform-wide configurable settings (e.g., global daily notification time & timezone)
CREATE TABLE IF NOT EXISTS platform_settings (
  setting_key VARCHAR(80) NOT NULL,
  setting_value VARCHAR(500) NOT NULL,
  updated_by_id BIGINT UNSIGNED NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (setting_key),
  CONSTRAINT fk_ps_updated_by FOREIGN KEY (updated_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO platform_settings (setting_key, setting_value) VALUES
  ('daily_notification_time', '00:00'),
  ('default_timezone', 'Asia/Kolkata');

-- 2. Per-batch timezone, daily notification time, and working Saturday rules
ALTER TABLE batches
  ADD COLUMN timezone VARCHAR(64) NOT NULL DEFAULT 'Asia/Kolkata' AFTER end_date,
  ADD COLUMN daily_notification_time TIME NOT NULL DEFAULT '00:00:00' AFTER timezone,
  ADD COLUMN include_saturdays TINYINT(1) NOT NULL DEFAULT 1 AFTER daily_notification_time;

-- Batch 2025 represents the 2025-2029 cohort duration cleanly (distinct from timetable academic dates)
UPDATE batches
SET academic_year = '2025-2029'
WHERE name = '2025' AND academic_year = '2025-2026' AND deleted_at IS NULL;

-- 3. Deep-link reference metadata on notifications (e.g. direct navigation to Contest IDE)
ALTER TABLE notifications
  ADD COLUMN reference_type VARCHAR(40) NULL AFTER category,
  ADD COLUMN reference_id BIGINT UNSIGNED NULL AFTER reference_type,
  ADD COLUMN target_path VARCHAR(160) NULL AFTER reference_id;

-- 4. Align any existing auto-generated Sunday contests that used 09:00 UTC to full-day IST Sunday (00:00 IST -> 23:59 IST)
UPDATE contests
SET leaderboard_publish_at = DATE_SUB(DATE_ADD(DATE(start_time), INTERVAL 1440 MINUTE), INTERVAL 330 MINUTE),
    end_time = DATE_SUB(DATE_ADD(DATE(start_time), INTERVAL 1439 MINUTE), INTERVAL 330 MINUTE),
    start_time = DATE_SUB(DATE(start_time), INTERVAL 330 MINUTE)
WHERE is_auto_generated = 1
  AND TIME(start_time) = '09:00:00'
  AND deleted_at IS NULL;
