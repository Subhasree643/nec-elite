# NEC Elite Platform — MySQL InnoDB Schema & Indexing Guide

- **Engine**: `InnoDB` across all tables with `utf8mb4_unicode_ci`.
- **Migrations**: Forward-only SQL files in `backend/src/db/migrations/` tracked by `schema_migrations`.
- **Roles**: Strictly `ADMIN`, `COORDINATOR`, `STUDENT` via `ENUM('ADMIN', 'COORDINATOR', 'STUDENT')`.
- **Optimistic Locking**: `version INT UNSIGNED NOT NULL DEFAULT 1` on `batches`, `students`, `timetable_entries`, `contests`, `student_streaks`.
- **Soft Deletion**: `deleted_at DATETIME NULL` + generated `active_flag` column so unique business keys (`email`, `roll_number`, `(department_id, name, academic_year)`) remain unique among active records while preserving history.
- **Leading Zeros**: `students.roll_number` is `VARCHAR(32) NOT NULL`.
- **Composite Indexes**:
  - `students`: `uq_students_roll_active (roll_number, active_flag)`
  - `batch_coordinators`: `uq_batch_coord (batch_id, coordinator_id)`, `idx_coord_batch (coordinator_id, batch_id)`
  - `student_batch_assignments`: `uq_sba_student_current (student_id, active_assignment_flag)`, `idx_sba_batch_active (batch_id, is_current, student_id)`
  - `contests`: `idx_contests_batch_status_start (batch_id, status, start_time, deleted_at, id)`
  - `submissions`: `idx_sub_student_created (student_id, created_at DESC, id DESC)`, `idx_sub_contest_student_q (contest_id, student_id, question_id, score DESC)`
  - `notification_recipients`: `idx_notif_user_read_created (user_id, is_read, created_at DESC, id DESC)`
  - `schedule_change_history`: `idx_sched_hist_batch_time (batch_id, created_at DESC, id DESC)`
  - `audit_logs`: `idx_audit_actor_time (actor_id, created_at DESC, id DESC)`, `idx_audit_entity (entity_type, entity_id, created_at DESC)`
