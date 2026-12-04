-- NEC Elite Student Training Platform - Personalized Study Plan Allocation & Staging
-- Safe, forward-only InnoDB migration.

CREATE TABLE IF NOT EXISTS study_plan_import_batches (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uploaded_by_id BIGINT UNSIGNED NOT NULL,
  file_name VARCHAR(255) NOT NULL,
  selected_sheet VARCHAR(120) NULL,
  headers_json JSON NULL,
  raw_rows_json MEDIUMTEXT NULL,
  status ENUM('STAGED', 'VALIDATED', 'COMMITTED', 'FAILED') NOT NULL DEFAULT 'STAGED',
  total_rows INT UNSIGNED NOT NULL DEFAULT 0,
  matched_students_count INT UNSIGNED NOT NULL DEFAULT 0,
  allocated_tasks_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  committed_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_spib_uploader_created (uploaded_by_id, created_at DESC),
  CONSTRAINT fk_spib_uploader FOREIGN KEY (uploaded_by_id) REFERENCES users (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS study_plan_import_rows (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  import_batch_id BIGINT UNSIGNED NOT NULL,
  sheet_row_number INT UNSIGNED NOT NULL,
  target_identifier VARCHAR(190) NOT NULL,
  match_scope ENUM('STUDENT_ROLL', 'STUDENT_EMAIL', 'BATCH', 'DEPARTMENT', 'UNMATCHED', 'INVALID') NOT NULL,
  academic_day_number INT UNSIGNED NOT NULL DEFAULT 1,
  scheduled_date DATE NULL,
  subject_name VARCHAR(120) NOT NULL,
  topic_name VARCHAR(180) NOT NULL,
  task_title VARCHAR(200) NOT NULL,
  task_description TEXT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  matched_student_count INT UNSIGNED NOT NULL DEFAULT 0,
  matched_student_ids_json JSON NOT NULL,
  errors_json JSON NOT NULL,
  PRIMARY KEY (id),
  KEY idx_spir_batch_scope (import_batch_id, match_scope, sheet_row_number, id),
  CONSTRAINT fk_spir_batch FOREIGN KEY (import_batch_id) REFERENCES study_plan_import_batches (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_study_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  import_batch_id BIGINT UNSIGNED NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  scheduled_date DATE NULL,
  subject_name VARCHAR(120) NOT NULL,
  topic_name VARCHAR(180) NOT NULL,
  task_title VARCHAR(200) NOT NULL,
  task_description TEXT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 60,
  status ENUM('PENDING', 'COMPLETED') NOT NULL DEFAULT 'PENDING',
  completed_at DATETIME NULL,
  version INT UNSIGNED NOT NULL DEFAULT 1,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ssp_student_day_topic (student_id, academic_day_number, topic_name),
  KEY idx_ssp_student_day_status (student_id, academic_day_number, status, id),
  KEY idx_ssp_student_date_status (student_id, scheduled_date, status, id),
  CONSTRAINT fk_ssp_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_ssp_import_batch FOREIGN KEY (import_batch_id) REFERENCES study_plan_import_batches (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
