-- NEC Elite Student Training Platform
-- Migration 007: Batch Academic Calendar (Sunday Rule), Schedule Approval Workflow,
-- Schedule Edit/Swap History, Automated Question Validation, Pending Student Approval & Test Flag
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Support PENDING_APPROVAL for newly imported student accounts + test-account marker
ALTER TABLE users
  MODIFY COLUMN status ENUM('PENDING_APPROVAL', 'ACTIVE', 'INACTIVE', 'LOCKED') NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN is_test_account TINYINT(1) NOT NULL DEFAULT 0 AFTER must_change_password;

-- 2. Configurable department email mapping codes (preserving general rules without hardcoding)
ALTER TABLE departments
  ADD COLUMN email_code VARCHAR(32) NULL AFTER code;

UPDATE departments SET email_code = '104' WHERE code = 'CSE' AND email_code IS NULL;
UPDATE departments SET email_code = '105' WHERE code = 'IT' AND email_code IS NULL;
UPDATE departments SET email_code = '243' WHERE code = 'AI&DS' AND email_code IS NULL;

-- 3. Batch-level Schedule Approval workflow metadata
ALTER TABLE batches
  ADD COLUMN schedule_approval_status ENUM('NONE', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED')
    NOT NULL DEFAULT 'NONE' AFTER allow_future_tasks,
  ADD COLUMN schedule_approved_by BIGINT UNSIGNED NULL AFTER schedule_approval_status,
  ADD COLUMN schedule_approved_at DATETIME NULL AFTER schedule_approved_by,
  ADD COLUMN schedule_published_at DATETIME NULL AFTER schedule_approved_at,
  ADD CONSTRAINT fk_batches_sched_approved_by FOREIGN KEY (schedule_approved_by) REFERENCES users (id) ON DELETE SET NULL;

-- 4. Explicit Batch Academic Calendar (maps Working Days 1..N while excluding Sundays & Holidays from day numbering)
CREATE TABLE IF NOT EXISTS batch_academic_calendar (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  calendar_date DATE NOT NULL,
  day_type ENUM('WORKING', 'SUNDAY', 'HOLIDAY') NOT NULL DEFAULT 'WORKING',
  academic_day_number INT UNSIGNED NULL,
  week_number INT UNSIGNED NOT NULL DEFAULT 1,
  label VARCHAR(160) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bac_batch_date (batch_id, calendar_date),
  KEY idx_bac_batch_day (batch_id, academic_day_number),
  KEY idx_bac_batch_week (batch_id, week_number, day_type),
  CONSTRAINT fk_bac_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Schedule approval status on generated in-college items & home study plans
ALTER TABLE batch_college_schedule_items
  ADD COLUMN approval_status ENUM('PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED')
    NOT NULL DEFAULT 'PENDING_APPROVAL' AFTER source_tag,
  ADD KEY idx_bcsi_approval (batch_id, approval_status, scheduled_date);

ALTER TABLE home_study_plans
  ADD COLUMN approval_status ENUM('PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'REJECTED')
    NOT NULL DEFAULT 'PENDING_APPROVAL' AFTER syllabus_topics_json,
  ADD KEY idx_hsp_approval (batch_id, approval_status, scheduled_date);

-- 6. Automated question validation tracking on Assessments & Contests
ALTER TABLE assessments
  ADD COLUMN validation_status ENUM('VALID', 'FLAGGED') NOT NULL DEFAULT 'VALID' AFTER status,
  ADD COLUMN validation_issues_json JSON NULL AFTER validation_status;

ALTER TABLE contests
  ADD COLUMN validation_status ENUM('VALID', 'FLAGGED') NOT NULL DEFAULT 'VALID' AFTER leaderboard_publish_at,
  ADD COLUMN validation_issues_json JSON NULL AFTER validation_status;

-- 7. Full Schedule Edit / Swap / Reschedule Audit Trail
CREATE TABLE IF NOT EXISTS schedule_item_change_history (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  entity_kind ENUM('COLLEGE_ITEM', 'HOME_TASK', 'ASSESSMENT', 'BATCH_SCHEDULE') NOT NULL,
  entity_id BIGINT UNSIGNED NOT NULL,
  academic_day_number INT UNSIGNED NULL,
  action_type VARCHAR(48) NOT NULL,
  previous_value_json JSON NULL,
  new_value_json JSON NULL,
  changed_by_id BIGINT UNSIGNED NOT NULL,
  reason VARCHAR(300) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sich_batch_created (batch_id, created_at DESC),
  CONSTRAINT fk_sich_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_sich_user FOREIGN KEY (changed_by_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
