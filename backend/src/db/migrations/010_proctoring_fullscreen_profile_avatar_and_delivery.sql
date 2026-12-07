-- NEC Elite Student Training Platform
-- Migration 010: Fullscreen 3-Exit Termination Policy & Blocking, Profile Avatars,
-- Structured Schedule Details, and Notification Delivery Tracking
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. User profile avatar storage (safe base64 data URI, shared across Web & Mobile)
ALTER TABLE users
  ADD COLUMN avatar_data MEDIUMTEXT NULL AFTER full_name;

-- 2. Proctoring session fullscreen exit tracking, permanent termination, and admin reset metadata
ALTER TABLE proctoring_sessions
  ADD COLUMN fullscreen_exit_count INT UNSIGNED NOT NULL DEFAULT 0 AFTER violation_count,
  ADD COLUMN is_terminated TINYINT(1) NOT NULL DEFAULT 0 AFTER flagged_for_review,
  ADD COLUMN terminated_reason VARCHAR(180) NULL AFTER is_terminated,
  ADD COLUMN terminated_at DATETIME NULL AFTER terminated_reason,
  ADD COLUMN reset_by_id BIGINT UNSIGNED NULL AFTER terminated_at,
  ADD COLUMN reset_at DATETIME NULL AFTER reset_by_id,
  ADD COLUMN reset_reason VARCHAR(255) NULL AFTER reset_at,
  ADD KEY idx_ps_terminated_lookup (student_id, assessment_id, contest_id, is_terminated, reset_at),
  ADD CONSTRAINT fk_ps_reset_by FOREIGN KEY (reset_by_id) REFERENCES users (id) ON DELETE SET NULL;

-- 3. Assessment attempt termination & permanent block state until explicit admin reset
ALTER TABLE assessment_attempts
  ADD COLUMN is_blocked TINYINT(1) NOT NULL DEFAULT 0 AFTER passed,
  ADD COLUMN blocked_reason VARCHAR(180) NULL AFTER is_blocked,
  ADD COLUMN blocked_at DATETIME NULL AFTER blocked_reason,
  ADD COLUMN attempt_status ENUM('IN_PROGRESS', 'SUBMITTED', 'TERMINATED_BLOCKED')
    NOT NULL DEFAULT 'SUBMITTED' AFTER blocked_at;

-- 4. Structured full detail metadata for in-college schedule activities (no truncation)
ALTER TABLE batch_college_schedule_items
  ADD COLUMN details_json JSON NULL AFTER topics_json;

-- 5. Notification dispatch & per-recipient delivery timestamps
ALTER TABLE notifications
  ADD COLUMN scheduled_for DATETIME NULL AFTER target_path,
  ADD COLUMN dispatched_at DATETIME NULL AFTER scheduled_for;

UPDATE notifications
SET dispatched_at = created_at
WHERE dispatched_at IS NULL;

ALTER TABLE notification_recipients
  ADD COLUMN delivery_status ENUM('QUEUED', 'DELIVERED') NOT NULL DEFAULT 'DELIVERED' AFTER user_id,
  ADD COLUMN delivered_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP AFTER delivery_status;
