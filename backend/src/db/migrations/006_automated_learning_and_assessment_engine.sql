-- NEC Elite Student Training Platform - Automated Batch-Wise Learning, Home Study, Assessments & Feedback Engine
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Support EASY/MEDIUM/HARD coding problems & 6 coding problems + 15 MCQs per Sunday contest
ALTER TABLE ai_questions
  MODIFY COLUMN difficulty ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL;

ALTER TABLE contest_questions
  DROP CHECK chk_cq_slot,
  ADD CONSTRAINT chk_cq_slot CHECK (slot_order BETWEEN 1 AND 6);

ALTER TABLE contests
  ADD COLUMN week_number INT UNSIGNED NULL AFTER batch_id,
  ADD COLUMN academic_day_start INT UNSIGNED NULL AFTER week_number,
  ADD COLUMN academic_day_end INT UNSIGNED NULL AFTER academic_day_start,
  ADD COLUMN easy_count TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER end_time,
  ADD COLUMN mcq_count TINYINT UNSIGNED NOT NULL DEFAULT 0 AFTER easy_count,
  ADD COLUMN is_auto_generated TINYINT(1) NOT NULL DEFAULT 0 AFTER mcq_count,
  ADD COLUMN leaderboard_publish_at DATETIME NULL AFTER is_auto_generated,
  ADD KEY idx_contests_batch_week (batch_id, week_number, deleted_at);

-- 2. Structured Learning & Practice Resources with verified URLs
CREATE TABLE IF NOT EXISTS curriculum_resources (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NULL,
  batch_scope_key BIGINT UNSIGNED GENERATED ALWAYS AS (IFNULL(batch_id, 0)) STORED,
  course_id BIGINT UNSIGNED NOT NULL,
  department_scope VARCHAR(32) NOT NULL,
  resource_type ENUM(
    'ONLINE_COURSE',
    'LEETCODE',
    'CODEFORCES',
    'CSES',
    'CODECHEF',
    'HACKERRANK',
    'COMPANY_PROBLEM',
    'LAB',
    'QUIZ',
    'BOOK',
    'OTHER'
  ) NOT NULL,
  title VARCHAR(255) NOT NULL,
  title_hash CHAR(64) NOT NULL,
  external_id VARCHAR(64) NULL,
  url VARCHAR(500) NULL,
  link_available TINYINT(1) NOT NULL DEFAULT 0,
  topic_hint VARCHAR(180) NULL,
  company_tags VARCHAR(255) NULL,
  difficulty_hint ENUM('EASY', 'MEDIUM', 'HARD', 'MIXED') NOT NULL DEFAULT 'MIXED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cr_batch_course_type_hash (batch_scope_key, course_id, resource_type, title_hash),
  KEY idx_cr_course (course_id, resource_type),
  KEY idx_cr_batch (batch_id, department_scope),
  CONSTRAINT fk_cr_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE RESTRICT,
  CONSTRAINT fk_cr_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. In-College Daily Learning Schedule (9:15 AM - 5:15 PM, Lunch 12:50 PM - 1:50 PM)
CREATE TABLE IF NOT EXISTS batch_college_schedule_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NULL,
  import_id BIGINT UNSIGNED NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  scheduled_date DATE NOT NULL,
  start_time TIME NOT NULL,
  end_time TIME NOT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL,
  slot_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  item_type ENUM(
    'ONLINE_COURSE',
    'TOPIC_LEARNING',
    'CODING_PRACTICE',
    'COMPANY_PROBLEM',
    'PRACTICAL',
    'ASSESSMENT',
    'APTITUDE'
  ) NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NULL,
  resource_id BIGINT UNSIGNED NULL,
  resources_json JSON NULL,
  topics_json JSON NULL,
  is_system_generated TINYINT(1) NOT NULL DEFAULT 0,
  source_tag ENUM('WORKBOOK_RESOURCE', 'SYLLABUS_DERIVED', 'SYSTEM_SUPPLEMENTARY') NOT NULL DEFAULT 'WORKBOOK_RESOURCE',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_bcsi_batch_dept_day_slot (batch_id, department_id, academic_day_number, slot_order),
  KEY idx_bcsi_lookup (batch_id, department_id, academic_day_number, start_time),
  KEY idx_bcsi_date (batch_id, scheduled_date),
  CONSTRAINT fk_bcsi_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_bcsi_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_bcsi_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE SET NULL,
  CONSTRAINT fk_bcsi_import FOREIGN KEY (import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL,
  CONSTRAINT fk_bcsi_resource FOREIGN KEY (resource_id) REFERENCES curriculum_resources (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_college_task_progress (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  schedule_item_id BIGINT UNSIGNED NOT NULL,
  status ENUM('PENDING', 'COMPLETED') NOT NULL DEFAULT 'COMPLETED',
  completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_sctp_student_item (student_id, schedule_item_id),
  CONSTRAINT fk_sctp_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_sctp_item FOREIGN KEY (schedule_item_id) REFERENCES batch_college_schedule_items (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Separate 5-6 Hour (300-360 min) Daily Home Study Plans & Tasks
CREATE TABLE IF NOT EXISTS home_study_plans (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  import_id BIGINT UNSIGNED NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  scheduled_date DATE NOT NULL,
  total_minutes SMALLINT UNSIGNED NOT NULL DEFAULT 330,
  syllabus_topics_json JSON NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hsp_batch_dept_day (batch_id, department_id, academic_day_number),
  KEY idx_hsp_date (batch_id, scheduled_date),
  CONSTRAINT fk_hsp_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_hsp_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_hsp_import FOREIGN KEY (import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS home_study_tasks (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  home_study_plan_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  course_id BIGINT UNSIGNED NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  task_order SMALLINT UNSIGNED NOT NULL DEFAULT 1,
  task_type ENUM(
    'REVISION',
    'ONLINE_RESOURCE',
    'CODING_PROBLEM',
    'COMPANY_PROBLEM',
    'CONCEPTUAL_MCQ',
    'PRACTICE'
  ) NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NULL,
  topic_name VARCHAR(200) NOT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL,
  resource_id BIGINT UNSIGNED NULL,
  resources_json JSON NULL,
  source_tag ENUM('WORKBOOK_RESOURCE', 'SYLLABUS_DERIVED', 'SYSTEM_SUPPLEMENTARY') NOT NULL DEFAULT 'SYLLABUS_DERIVED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_hst_plan_order (home_study_plan_id, task_order),
  KEY idx_hst_batch_dept_day (batch_id, department_id, academic_day_number),
  CONSTRAINT fk_hst_plan FOREIGN KEY (home_study_plan_id) REFERENCES home_study_plans (id) ON DELETE CASCADE,
  CONSTRAINT fk_hst_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_hst_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_hst_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE SET NULL,
  CONSTRAINT fk_hst_resource FOREIGN KEY (resource_id) REFERENCES curriculum_resources (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_home_task_progress (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  home_task_id BIGINT UNSIGNED NOT NULL,
  status ENUM('PENDING', 'COMPLETED') NOT NULL DEFAULT 'COMPLETED',
  completed_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_shtp_student_task (student_id, home_task_id),
  CONSTRAINT fk_shtp_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_shtp_task FOREIGN KEY (home_task_id) REFERENCES home_study_tasks (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Course-Wise, Saturday Aptitude, Monthly Mock & Conceptual Assessments
CREATE TABLE IF NOT EXISTS assessments (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  batch_id BIGINT UNSIGNED NOT NULL,
  department_id BIGINT UNSIGNED NULL,
  course_id BIGINT UNSIGNED NULL,
  import_id BIGINT UNSIGNED NULL,
  assessment_kind ENUM(
    'COURSE_ASSESSMENT',
    'SATURDAY_APTITUDE',
    'MONTHLY_APTITUDE_MOCK',
    'CONCEPTUAL_MCQ'
  ) NOT NULL,
  title VARCHAR(200) NOT NULL,
  description TEXT NULL,
  academic_day_number INT UNSIGNED NOT NULL,
  scheduled_date DATE NOT NULL,
  duration_minutes SMALLINT UNSIGNED NOT NULL,
  coding_question_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  mcq_question_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  passing_criteria VARCHAR(180) NULL,
  passing_percent DECIMAL(5,2) NOT NULL DEFAULT 70.00,
  target_percent DECIMAL(5,2) NULL,
  proctoring_mode VARCHAR(255) NULL,
  topics_text TEXT NULL,
  mock_source VARCHAR(160) NULL,
  status ENUM('SCHEDULED', 'PENDING_APPROVAL', 'APPROVED', 'PUBLISHED', 'COMPLETED') NOT NULL DEFAULT 'PUBLISHED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_assess_batch_dept_kind_day_title (batch_id, academic_day_number, assessment_kind, title),
  KEY idx_assess_batch_date (batch_id, department_id, scheduled_date),
  CONSTRAINT fk_assess_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_assess_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT,
  CONSTRAINT fk_assess_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE SET NULL,
  CONSTRAINT fk_assess_import FOREIGN KEY (import_id) REFERENCES master_timetable_imports (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessment_coding_questions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  question_id BIGINT UNSIGNED NOT NULL,
  slot_order TINYINT UNSIGNED NOT NULL,
  max_score SMALLINT UNSIGNED NOT NULL DEFAULT 100,
  PRIMARY KEY (id),
  UNIQUE KEY uq_acq_assess_q (assessment_id, question_id),
  CONSTRAINT fk_acq_assess FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_acq_question FOREIGN KEY (question_id) REFERENCES ai_questions (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS mcq_questions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  topic_id BIGINT UNSIGNED NULL,
  batch_id BIGINT UNSIGNED NULL,
  course_id BIGINT UNSIGNED NULL,
  assessment_id BIGINT UNSIGNED NULL,
  contest_id BIGINT UNSIGNED NULL,
  difficulty ENUM('EASY', 'MEDIUM', 'HARD') NOT NULL DEFAULT 'MEDIUM',
  question_text TEXT NOT NULL,
  options_json JSON NOT NULL,
  correct_option_index TINYINT UNSIGNED NOT NULL,
  explanation TEXT NOT NULL,
  source_reference VARCHAR(255) NULL,
  created_by_source ENUM('AI', 'SYSTEM') NOT NULL DEFAULT 'SYSTEM',
  review_status ENUM('PENDING', 'APPROVED', 'REJECTED') NOT NULL DEFAULT 'APPROVED',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_mcq_assessment (assessment_id, id),
  KEY idx_mcq_contest (contest_id, id),
  CONSTRAINT fk_mcq_topic FOREIGN KEY (topic_id) REFERENCES topics (id) ON DELETE SET NULL,
  CONSTRAINT fk_mcq_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE CASCADE,
  CONSTRAINT fk_mcq_course FOREIGN KEY (course_id) REFERENCES curriculum_courses (id) ON DELETE SET NULL,
  CONSTRAINT fk_mcq_assess FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_mcq_contest FOREIGN KEY (contest_id) REFERENCES contests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS assessment_attempts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  assessment_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  mcq_answers_json JSON NULL,
  coding_answers_json JSON NULL,
  mcq_score DECIMAL(7,2) NOT NULL DEFAULT 0.00,
  coding_score DECIMAL(7,2) NOT NULL DEFAULT 0.00,
  total_score DECIMAL(7,2) NOT NULL DEFAULT 0.00,
  max_score DECIMAL(7,2) NOT NULL DEFAULT 100.00,
  percent_score DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  passed TINYINT(1) NOT NULL DEFAULT 0,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_aa_assess_student (assessment_id, student_id),
  KEY idx_aa_student (student_id, submitted_at DESC),
  CONSTRAINT fk_aa_assess FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_aa_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 6. Sunday Contest MCQ Submissions & Unified Coding + MCQ Results
CREATE TABLE IF NOT EXISTS contest_mcq_submissions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  contest_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  answers_json JSON NOT NULL,
  correct_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  total_questions SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  mcq_score DECIMAL(7,2) NOT NULL DEFAULT 0.00,
  submitted_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_cms_contest_student (contest_id, student_id),
  CONSTRAINT fk_cms_contest FOREIGN KEY (contest_id) REFERENCES contests (id) ON DELETE CASCADE,
  CONSTRAINT fk_cms_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 7. Admin Result Analysis & Targeted Feedback (Individual, Batch/Group, Department)
CREATE TABLE IF NOT EXISTS admin_feedback (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  sender_id BIGINT UNSIGNED NOT NULL,
  target_scope ENUM('INDIVIDUAL', 'BATCH', 'DEPARTMENT') NOT NULL,
  batch_id BIGINT UNSIGNED NULL,
  department_id BIGINT UNSIGNED NULL,
  student_id BIGINT UNSIGNED NULL,
  contest_id BIGINT UNSIGNED NULL,
  title VARCHAR(160) NOT NULL,
  message TEXT NOT NULL,
  recipient_count INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_af_batch_created (batch_id, created_at DESC),
  KEY idx_af_dept_created (department_id, created_at DESC),
  KEY idx_af_student_created (student_id, created_at DESC),
  CONSTRAINT fk_af_sender FOREIGN KEY (sender_id) REFERENCES users (id) ON DELETE RESTRICT,
  CONSTRAINT fk_af_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE SET NULL,
  CONSTRAINT fk_af_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE SET NULL,
  CONSTRAINT fk_af_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_af_contest FOREIGN KEY (contest_id) REFERENCES contests (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
