-- NEC Elite Student Training Platform - Multi-Department Batches, Batch-Scoped Timetables & Auth Recovery
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Track first-login forced password change & email OTP password reset codes
ALTER TABLE users
  ADD COLUMN must_change_password TINYINT(1) NOT NULL DEFAULT 0 AFTER status;

CREATE TABLE IF NOT EXISTS password_reset_codes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id BIGINT UNSIGNED NOT NULL,
  email VARCHAR(190) NOT NULL,
  code_hash CHAR(64) NOT NULL,
  expires_at DATETIME NOT NULL,
  attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
  used_at DATETIME NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_prc_user_created (user_id, created_at DESC),
  KEY idx_prc_email_active (email, used_at, expires_at),
  CONSTRAINT fk_prc_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Allow a Batch (e.g. 2025, 2026, 2027) to hold multiple departments flexibly
ALTER TABLE batches
  MODIFY COLUMN department_id BIGINT UNSIGNED NULL,
  ADD UNIQUE KEY uq_batches_name_year_active (name, academic_year, active_flag);

CREATE TABLE IF NOT EXISTS batch_departments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bd_batch_dept (batch_id, department_id),
  KEY idx_bd_dept (department_id, batch_id),
  CONSTRAINT fk_bd_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_bd_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

INSERT IGNORE INTO batch_departments (batch_id, department_id)
SELECT id, department_id FROM batches WHERE department_id IS NOT NULL;

-- 3. Store per-row department & generated display username during Student Excel staging
ALTER TABLE excel_import_rows
  ADD COLUMN department_id BIGINT UNSIGNED NULL AFTER import_batch_id,
  ADD COLUMN department_code VARCHAR(32) NULL AFTER full_name,
  ADD COLUMN display_username VARCHAR(160) NULL AFTER department_code;

-- 4. Scope Master Timetable imports & curriculum courses/schedules per Batch
ALTER TABLE master_timetable_imports
  ADD COLUMN batch_id BIGINT UNSIGNED NULL AFTER uploaded_by_id,
  ADD KEY idx_mti_batch_created (batch_id, created_at DESC),
  ADD CONSTRAINT fk_mti_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE SET NULL;

ALTER TABLE curriculum_courses
  ADD COLUMN batch_id BIGINT UNSIGNED NULL AFTER id,
  ADD COLUMN batch_scope_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(batch_id, 0)) STORED AFTER batch_id,
  DROP INDEX uq_cc_canonical_scope,
  ADD UNIQUE KEY uq_cc_batch_canonical_scope (batch_scope_key, canonical_key, department_scope),
  ADD KEY idx_cc_batch (batch_id, id),
  ADD CONSTRAINT fk_cc_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE RESTRICT;

ALTER TABLE curriculum_day_schedules
  ADD COLUMN batch_id BIGINT UNSIGNED NULL AFTER id,
  ADD COLUMN batch_scope_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(batch_id, 0)) STORED AFTER batch_id,
  DROP INDEX uq_cds_scope_day_course,
  ADD UNIQUE KEY uq_cds_batch_scope_day_course (batch_scope_key, department_scope, academic_day_number, course_id),
  ADD KEY idx_cds_batch_day (batch_id, academic_day_number),
  ADD CONSTRAINT fk_cds_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE RESTRICT;
