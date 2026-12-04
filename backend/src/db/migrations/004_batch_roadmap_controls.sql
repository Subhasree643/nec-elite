-- NEC Elite Student Training Platform - Batch Academic Day & Future Task Visibility Controls
-- Safe, forward-only, non-destructive MySQL 8.0 InnoDB migration.

ALTER TABLE batches
  ADD COLUMN current_academic_day INT UNSIGNED NOT NULL DEFAULT 1 AFTER status,
  ADD COLUMN allow_future_tasks TINYINT(1) NOT NULL DEFAULT 0 AFTER current_academic_day;
