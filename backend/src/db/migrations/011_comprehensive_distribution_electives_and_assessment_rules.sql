-- NEC Elite Student Training Platform
-- Migration 011: Elective Registrations (Days 54-66), Daily Aptitude Attempts & Question Bank Linkage,
-- Assessment Opened-Question & Submitted-Code Persistence, and Cross-Contest Coding Signature Indexing.
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Elective course tagging & student elective registrations
ALTER TABLE curriculum_courses
  ADD COLUMN is_elective TINYINT(1) NOT NULL DEFAULT 0 AFTER is_daily_recurring,
  ADD COLUMN allow_student_self_select TINYINT(1) NOT NULL DEFAULT 1 AFTER is_elective;

UPDATE curriculum_courses
SET is_elective = 1
WHERE primary_code IN ('23SH01E', '23SH02E', '23SH03E', '23SH06E')
   OR LOWER(course_name) LIKE '%(elective)%';

CREATE TABLE IF NOT EXISTS student_elective_registrations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  course_code VARCHAR(32) NOT NULL,
  status ENUM('REGISTERED', 'DROPPED') NOT NULL DEFAULT 'REGISTERED',
  source ENUM('EXCEL_IMPORT', 'ADMIN_ASSIGNED', 'STUDENT_SELECTED') NOT NULL DEFAULT 'ADMIN_ASSIGNED',
  assigned_by_id BIGINT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ser_batch_student_course (batch_id, student_id, course_code),
  KEY idx_ser_batch_course (batch_id, course_code, status),
  KEY idx_ser_student (student_id, status),
  CONSTRAINT fk_ser_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_ser_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_ser_assigned_by FOREIGN KEY (assigned_by_id) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

ALTER TABLE batch_college_schedule_items
  ADD COLUMN elective_course_code VARCHAR(32) NULL AFTER course_id,
  MODIFY COLUMN source_tag ENUM('WORKBOOK_RESOURCE', 'SYLLABUS_DERIVED', 'GENERATED_HOME_COMPLEMENT', 'SYSTEM_SUPPLEMENTARY')
    NOT NULL DEFAULT 'WORKBOOK_RESOURCE',
  ADD KEY idx_bcsi_elective (batch_id, academic_day_number, elective_course_code);

ALTER TABLE home_study_tasks
  ADD COLUMN elective_course_code VARCHAR(32) NULL AFTER course_id,
  ADD COLUMN provenance_note VARCHAR(255) NULL AFTER source_tag,
  MODIFY COLUMN source_tag ENUM('WORKBOOK_RESOURCE', 'SYLLABUS_DERIVED', 'GENERATED_HOME_COMPLEMENT', 'SYSTEM_SUPPLEMENTARY')
    NOT NULL DEFAULT 'GENERATED_HOME_COMPLEMENT',
  ADD KEY idx_hst_elective (batch_id, academic_day_number, elective_course_code);

ALTER TABLE assessments
  ADD COLUMN elective_course_code VARCHAR(32) NULL AFTER course_id,
  ADD KEY idx_assess_elective (batch_id, academic_day_number, elective_course_code);

-- 2. Daily Aptitude 10-Question Bank Support & Student Daily Practice Attempts
ALTER TABLE mcq_questions
  ADD COLUMN scope_type ENUM('ASSESSMENT', 'CONTEST', 'DAILY_APTITUDE') NOT NULL DEFAULT 'ASSESSMENT' AFTER contest_id,
  ADD COLUMN academic_day_number INT UNSIGNED NULL AFTER scope_type,
  ADD COLUMN week_number INT UNSIGNED NULL AFTER academic_day_number,
  ADD COLUMN subtopic_slug VARCHAR(120) NULL AFTER topic_id,
  ADD COLUMN subtopic_name VARCHAR(180) NULL AFTER subtopic_slug,
  ADD COLUMN prompt_hash CHAR(64) NULL AFTER explanation,
  ADD KEY idx_mcq_daily_apt (batch_id, scope_type, academic_day_number),
  ADD KEY idx_mcq_prompt_hash (batch_id, prompt_hash);

CREATE TABLE IF NOT EXISTS daily_aptitude_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  answers_json JSON NOT NULL,
  correct_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  total_questions SMALLINT UNSIGNED NOT NULL DEFAULT 10,
  score_percent DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_daa_student_day (batch_id, student_id, academic_day_number),
  KEY idx_daa_student_time (student_id, submitted_at DESC),
  CONSTRAINT fk_daa_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_daa_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Strict Past-Assessment Visibility & Submitted Solution Tracking
ALTER TABLE assessment_attempts
  ADD COLUMN opened_mcq_ids_json JSON NULL AFTER mcq_answers_json,
  ADD COLUMN opened_coding_ids_json JSON NULL AFTER coding_answers_json,
  ADD COLUMN started_at DATETIME NULL AFTER attempt_status;

CREATE TABLE IF NOT EXISTS assessment_question_opens (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  question_kind ENUM('MCQ', 'CODING') NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  opened_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_aqo_assess_student_q (assessment_id, student_id, question_kind, question_id),
  KEY idx_aqo_lookup (assessment_id, student_id),
  CONSTRAINT fk_aqo_assess FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_aqo_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Coding problem normalized signature for cross-contest / duplicate prevention
ALTER TABLE ai_questions
  ADD COLUMN normalized_signature VARCHAR(255) NULL AFTER content_hash,
  ADD KEY idx_aq_signature (normalized_signature);

-- 5. Optional electives mapping support on Excel student staging rows
ALTER TABLE excel_import_rows
  ADD COLUMN electives_text VARCHAR(255) NULL AFTER phone;
