-- NEC Elite Student Training Platform - Department-Wise Master Timetable & Curriculum
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

CREATE TABLE IF NOT EXISTS master_timetable_imports (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uploaded_by_id BIGINT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  workbook_title VARCHAR(255) NULL,
  sheets_json JSON NOT NULL,
  parsed_payload_json LONGTEXT NOT NULL,
  validation_errors_json JSON NOT NULL,
  status ENUM('STAGED', 'VALIDATED', 'COMMITTED', 'FAILED') NOT NULL DEFAULT 'STAGED',
  courses_count INT UNSIGNED NOT NULL DEFAULT 0,
  day_entries_count INT UNSIGNED NOT NULL DEFAULT 0,
  matched_students_count INT UNSIGNED NOT NULL DEFAULT 0,
  allocated_tasks_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  committed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_mti_uploader_created (uploaded_by_id, created_at DESC),
  CONSTRAINT fk_mti_uploader FOREIGN KEY (uploaded_by_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS curriculum_courses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  canonical_key VARCHAR(180) NOT NULL,
  primary_code VARCHAR(32) NULL,
  course_name VARCHAR(200) NOT NULL,
  department_scope VARCHAR(32) NOT NULL,
  days_label VARCHAR(80) NOT NULL,
  duration_label VARCHAR(80) NOT NULL,
  is_daily_recurring TINYINT(1) NOT NULL DEFAULT 0,
  daily_start_day SMALLINT UNSIGNED NULL,
  daily_end_day SMALLINT UNSIGNED NULL,
  online_courses TEXT NULL,
  practice_resources TEXT NULL,
  company_problems TEXT NULL,
  assessment_details TEXT NULL,
  last_import_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cc_canonical_scope (canonical_key, department_scope),
  KEY idx_cc_scope (department_scope, id),
  CONSTRAINT fk_cc_import FOREIGN KEY (last_import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS curriculum_course_aliases (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  course_code VARCHAR(32) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cca_code_course (course_code, course_id),
  KEY idx_cca_code (course_code),
  CONSTRAINT fk_cca_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS curriculum_course_departments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ccd_course_dept (course_id, department_id),
  KEY idx_ccd_dept (department_id, course_id),
  CONSTRAINT fk_ccd_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_ccd_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS curriculum_day_schedules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  course_id BIGINT UNSIGNED NOT NULL,
  department_scope VARCHAR(32) NOT NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  course_label VARCHAR(200) NOT NULL,
  topic_and_activity TEXT NOT NULL,
  import_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cds_scope_day_course (department_scope, academic_day_number, course_id),
  KEY idx_cds_day (academic_day_number, department_scope),
  CONSTRAINT fk_cds_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE CASCADE,
  CONSTRAINT fk_cds_import FOREIGN KEY (import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Extend student_study_plans non-destructively to store curriculum course links, department & rich workbook resources
ALTER TABLE student_study_plans
  MODIFY COLUMN topic_name VARCHAR(255) NOT NULL,
  ADD COLUMN department_id BIGINT UNSIGNED NULL AFTER student_id,
  ADD COLUMN course_id BIGINT UNSIGNED NULL AFTER department_id,
  ADD COLUMN master_import_id BIGINT UNSIGNED NULL AFTER import_batch_id,
  ADD COLUMN course_code VARCHAR(64) NULL AFTER subject_name,
  ADD COLUMN online_courses TEXT NULL AFTER task_description,
  ADD COLUMN practice_resources TEXT NULL AFTER online_courses,
  ADD COLUMN company_problems TEXT NULL AFTER practice_resources,
  ADD COLUMN assessment_details TEXT NULL AFTER company_problems,
  ADD KEY idx_ssp_dept_day (department_id, academic_day_number, id),
  ADD CONSTRAINT fk_ssp_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT,
  ADD CONSTRAINT fk_ssp_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE SET NULL,
  ADD CONSTRAINT fk_ssp_master_import FOREIGN KEY (master_import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL;
