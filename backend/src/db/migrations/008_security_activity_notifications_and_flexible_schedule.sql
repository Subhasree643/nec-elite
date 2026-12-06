-- NEC Elite Student Training Platform
-- Migration 008: Flexible Schedule Timings, Student Login Activity (48h Retention),
-- Assessment/Contest Proctoring & Webcam Invigilation, Deduplicated Scoped Notifications
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

-- 1. Remove mandatory fixed clock-time requirement on In-College schedule items
ALTER TABLE batch_college_schedule_items
  MODIFY COLUMN start_time TIME NULL,
  MODIFY COLUMN end_time TIME NULL;

-- 2. Student Login Activity & Active Session Tracking (48-hour retention policy)
CREATE TABLE IF NOT EXISTS student_login_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NULL,
  department_id BIGINT UNSIGNED NOT NULL,
  login_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  logout_at DATETIME NULL,
  last_activity_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  active_seconds INT UNSIGNED NOT NULL DEFAULT 0,
  is_active TINYINT(1) NOT NULL DEFAULT 1,
  close_reason ENUM('LOGOUT', 'IDLE_TIMEOUT', 'DISCONNECTED', 'EXPIRED') NULL,
  ip_address VARCHAR(64) NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sls_student_login (student_id, login_at DESC),
  KEY idx_sls_retention (login_at, last_activity_at),
  CONSTRAINT fk_sls_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_sls_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_sls_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE SET NULL,
  CONSTRAINT fk_sls_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS student_activity_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  session_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  event_type VARCHAR(48) NOT NULL,
  page_path VARCHAR(140) NOT NULL DEFAULT '/',
  details VARCHAR(255) NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_sae_session_time (session_id, occurred_at ASC),
  KEY idx_sae_retention (occurred_at),
  CONSTRAINT fk_sae_session FOREIGN KEY (session_id) REFERENCES student_login_sessions (id) ON DELETE CASCADE,
  CONSTRAINT fk_sae_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Assessment & Contest Proctoring + Authorized Live Webcam Invigilation
CREATE TABLE IF NOT EXISTS proctoring_sessions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  student_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  batch_id BIGINT UNSIGNED NULL,
  assessment_id BIGINT UNSIGNED NULL,
  contest_id BIGINT UNSIGNED NULL,
  camera_status ENUM('NOT_STARTED', 'ACTIVE', 'DENIED', 'DISCONNECTED', 'FAILED') NOT NULL DEFAULT 'NOT_STARTED',
  consent_accepted TINYINT(1) NOT NULL DEFAULT 0,
  latest_snapshot_base64 MEDIUMTEXT NULL,
  tab_switch_count INT UNSIGNED NOT NULL DEFAULT 0,
  copy_paste_count INT UNSIGNED NOT NULL DEFAULT 0,
  violation_count INT UNSIGNED NOT NULL DEFAULT 0,
  flagged_for_review TINYINT(1) NOT NULL DEFAULT 0,
  started_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_heartbeat_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ended_at DATETIME NULL,
  PRIMARY KEY (id),
  KEY idx_ps_batch_active (batch_id, ended_at, started_at DESC),
  KEY idx_ps_assess_student (assessment_id, student_id),
  KEY idx_ps_contest_student (contest_id, student_id),
  CONSTRAINT fk_ps_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_batch FOREIGN KEY (batch_id) REFERENCES batches (id) ON DELETE SET NULL,
  CONSTRAINT fk_ps_assess FOREIGN KEY (assessment_id) REFERENCES assessments (id) ON DELETE CASCADE,
  CONSTRAINT fk_ps_contest FOREIGN KEY (contest_id) REFERENCES contests (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS proctoring_events (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  proctoring_session_id BIGINT UNSIGNED NOT NULL,
  student_id BIGINT UNSIGNED NOT NULL,
  assessment_id BIGINT UNSIGNED NULL,
  contest_id BIGINT UNSIGNED NULL,
  event_type ENUM(
    'CAMERA_GRANTED',
    'CAMERA_DENIED',
    'CAMERA_DISCONNECTED',
    'TAB_SWITCH',
    'WINDOW_BLUR',
    'COPY_ATTEMPT',
    'PASTE_ATTEMPT',
    'CUT_ATTEMPT',
    'CONTEXT_MENU_ATTEMPT',
    'FULLSCREEN_EXIT',
    'SESSION_ENDED'
  ) NOT NULL,
  severity ENUM('INFO', 'WARNING', 'HIGH') NOT NULL DEFAULT 'INFO',
  details VARCHAR(255) NULL,
  occurred_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pe_session_time (proctoring_session_id, occurred_at DESC),
  CONSTRAINT fk_pe_session FOREIGN KEY (proctoring_session_id) REFERENCES proctoring_sessions (id) ON DELETE CASCADE,
  CONSTRAINT fk_pe_student FOREIGN KEY (student_id) REFERENCES students (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Department Scoping & Deduplication on Notifications
ALTER TABLE notifications
  ADD COLUMN department_id BIGINT UNSIGNED NULL AFTER batch_id,
  ADD COLUMN dedupe_key VARCHAR(160) NULL AFTER created_by_id,
  ADD UNIQUE KEY uq_notifications_dedupe (dedupe_key),
  ADD CONSTRAINT fk_notifications_dept FOREIGN KEY (department_id) REFERENCES departments (id) ON DELETE SET NULL;
