import { RowDataPacket } from 'mysql2/promise';
import { DbExecutor, executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';

export interface ScopedNotificationInput {
  batchId: number | null;
  departmentId?: number | null;
  targetUserIds?: number[];
  title: string;
  message: string;
  category: string;
  referenceType?: string | null;
  referenceId?: number | null;
  targetPath?: string | null;
  dedupeKey?: string | null;
  createdById: number | null;
}

/**
 * Reusable scoped notification dispatcher supporting Individual, Batch+Department, and Batch-wide delivery,
 * with MySQL unique dedupeKey enforcement so duplicate reminders are never sent.
 */
export async function dispatchScopedNotification(
  executor: DbExecutor,
  input: ScopedNotificationInput,
): Promise<{ notificationId: number | null; recipientCount: number }> {
  if (input.dedupeKey) {
    const existing = await queryRows<RowDataPacket & { id: number }>(
      executor,
      'SELECT id FROM notifications WHERE dedupe_key = ? LIMIT 1',
      [input.dedupeKey],
    );
    if (existing[0]) {
      return { notificationId: Number(existing[0].id), recipientCount: 0 };
    }
  }

  let recipientUserIds = input.targetUserIds ?? [];
  if (recipientUserIds.length === 0 && input.batchId) {
    const conds = [
      'sba.batch_id = ?',
      'sba.is_current = 1',
      's.deleted_at IS NULL',
      'u.deleted_at IS NULL',
      "u.status = 'ACTIVE'",
    ];
    const params: unknown[] = [input.batchId];
    if (input.departmentId) {
      conds.push('s.department_id = ?');
      params.push(input.departmentId);
    }
    const rows = await queryRows<RowDataPacket & { user_id: number }>(
      executor,
      `SELECT DISTINCT s.user_id
       FROM student_batch_assignments sba
       INNER JOIN students s ON s.id = sba.student_id
       INNER JOIN users u ON u.id = s.user_id
       WHERE ${conds.join(' AND ')}`,
      params,
    );
    recipientUserIds = rows.map((r) => Number(r.user_id));
  }

  if (recipientUserIds.length === 0) {
    return { notificationId: null, recipientCount: 0 };
  }

  const res = await executeStatement(
    executor,
    `INSERT IGNORE INTO notifications
      (batch_id, department_id, title, message, category, reference_type, reference_id, target_path, created_by_id, dedupe_key, dispatched_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())`,
    [
      input.batchId,
      input.departmentId ?? null,
      input.title.slice(0, 160),
      input.message.slice(0, 2000),
      input.category.slice(0, 40),
      input.referenceType ?? null,
      input.referenceId ?? null,
      input.targetPath ?? null,
      input.createdById,
      input.dedupeKey ?? null,
    ],
  );
  if (res.affectedRows === 0) {
    return { notificationId: null, recipientCount: 0 };
  }
  const notificationId = Number(res.insertId);

  const ph = recipientUserIds.map(() => "(?, ?, 'DELIVERED', NOW())").join(', ');
  const rParams: unknown[] = [];
  for (const uid of recipientUserIds) {
    rParams.push(notificationId, uid);
  }
  await executeStatement(
    executor,
    `INSERT IGNORE INTO notification_recipients (notification_id, user_id, delivery_status, delivered_at) VALUES ${ph}`,
    rParams,
  );

  return { notificationId, recipientCount: recipientUserIds.length };
}

function extractResourceUrlsFromJson(raw: unknown): string[] {
  if (!raw) return [];
  try {
    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(parsed)) return [];
    const urls: string[] = [];
    for (const r of parsed) {
      if (r && typeof r === 'object' && (r as { linkAvailable?: boolean; url?: string }).linkAvailable && (r as { url?: string }).url) {
        const u = String((r as { url: string }).url).trim();
        if (u && !urls.includes(u)) urls.push(u);
      }
    }
    return urls;
  } catch {
    return [];
  }
}

/**
 * Generates daily batch & department notifications for a single active published batch and local calendar date.
 * Sunday CONTEST_REMINDER strictly verifies an existing PUBLISHED + VALID contest whose live window matches Student Contests visibility.
 */
export async function runDailyNotificationsForBatchAndDate(
  batchId: number,
  targetDateStr: string,
): Promise<{ sentNotifications: number; recipientsCount: number }> {
  const pool = getPool();
  const calRows = await queryRows<
    RowDataPacket & { day_type: string; academic_day_number: number | null; week_number: number }
  >(
    pool,
    `SELECT day_type, academic_day_number, week_number
     FROM batch_academic_calendar
     WHERE batch_id = ? AND calendar_date = ?
     LIMIT 1`,
    [batchId, targetDateStr],
  );
  const cal = calRows[0];
  if (!cal) return { sentNotifications: 0, recipientsCount: 0 };

  let sentNotifications = 0;
  let recipientsCount = 0;

  if (cal.day_type === 'SUNDAY') {
    // Only notify when an actual PUBLISHED + VALID contest with questions & active window is already visible on the Student Contests page
    const contestRows = await queryRows<RowDataPacket & { id: number; title: string; mcq_count: number; q_cnt: number }>(
      pool,
      `SELECT c.id, c.title, c.mcq_count, COUNT(cq.id) AS q_cnt
       FROM contests c
       LEFT JOIN contest_questions cq ON cq.contest_id = c.id
       WHERE c.batch_id = ?
         AND c.deleted_at IS NULL
         AND c.status = 'PUBLISHED'
         AND c.validation_status = 'VALID'
         AND c.start_time <= NOW()
         AND c.end_time >= NOW()
       GROUP BY c.id
       HAVING q_cnt >= 6 AND c.mcq_count >= 15`,
      [batchId],
    );
    for (const c of contestRows) {
      const contestId = Number(c.id);
      const res = await withTransaction((conn) =>
        dispatchScopedNotification(conn, {
          batchId,
          title: `Contest Open Today: ${c.title}`,
          message: `Your Weekly Sunday Contest (${c.title}) is live today. Complete all 6 coding problems (2 Easy, 2 Medium, 2 Hard) and 15 conceptual MCQs.`,
          category: 'CONTEST_REMINDER',
          referenceType: 'CONTEST',
          referenceId: contestId,
          targetPath: `/student/contests/${contestId}`,
          dedupeKey: `SUNDAY_CONTEST::${targetDateStr}::B${batchId}::C${contestId}`,
          createdById: null,
        }),
      );
      if (res.recipientCount > 0) {
        sentNotifications++;
        recipientsCount += res.recipientCount;
      }
    }
    return { sentNotifications, recipientsCount };
  }

  if (cal.day_type !== 'WORKING' || !cal.academic_day_number) {
    return { sentNotifications: 0, recipientsCount: 0 };
  }
  const dayNum = Number(cal.academic_day_number);

  const depts = await queryRows<RowDataPacket & { id: number; code: string }>(
    pool,
    `SELECT d.id, d.code
     FROM batch_departments bd
     INNER JOIN departments d ON d.id = bd.department_id AND d.deleted_at IS NULL
     WHERE bd.batch_id = ?`,
    [batchId],
  );

  for (const d of depts) {
    const collegeItems = await queryRows<
      RowDataPacket & { title: string; item_type: string; resources_json: unknown }
    >(
      pool,
      `SELECT title, item_type, resources_json FROM batch_college_schedule_items
       WHERE batch_id = ? AND department_id = ? AND academic_day_number = ?
         AND approval_status IN ('APPROVED', 'PUBLISHED')
       ORDER BY slot_order ASC LIMIT 10`,
      [batchId, d.id, dayNum],
    );
    const homeTasks = await queryRows<
      RowDataPacket & { title: string; duration_minutes: number; resources_json: unknown }
    >(
      pool,
      `SELECT hst.title, hst.duration_minutes, hst.resources_json
       FROM home_study_tasks hst
       INNER JOIN home_study_plans hsp ON hsp.id = hst.home_study_plan_id
       WHERE hsp.batch_id = ? AND hsp.department_id = ? AND hsp.academic_day_number = ?
         AND hsp.approval_status IN ('APPROVED', 'PUBLISHED')
       ORDER BY hst.task_order ASC LIMIT 8`,
      [batchId, d.id, dayNum],
    );
    const assessmentsDue = await queryRows<
      RowDataPacket & { title: string; assessment_kind: string; duration_minutes: number }
    >(
      pool,
      `SELECT title, assessment_kind, duration_minutes FROM assessments
       WHERE batch_id = ? AND (department_id IS NULL OR department_id = ?)
         AND scheduled_date = ? AND status IN ('APPROVED', 'PUBLISHED') AND validation_status = 'VALID'`,
      [batchId, d.id, targetDateStr],
    );

    if (collegeItems.length === 0 && homeTasks.length === 0 && assessmentsDue.length === 0) {
      continue;
    }

    const learningModules = collegeItems.filter((x) => x.item_type !== 'APTITUDE');
    const aptitudeItem = collegeItems.find((x) => x.item_type === 'APTITUDE');
    const resourceLinks = Array.from(
      new Set([
        ...collegeItems.flatMap((x) => extractResourceUrlsFromJson(x.resources_json)),
        ...homeTasks.flatMap((x) => extractResourceUrlsFromJson(x.resources_json)),
      ]),
    ).slice(0, 4);

    const parts: string[] = [];
    if (learningModules.length > 0) {
      parts.push(
        `Learning Modules: ${learningModules.slice(0, 3).map((x) => x.title).join('; ')}`,
      );
    }
    if (homeTasks.length > 0) {
      const homeMins = homeTasks.reduce((s, x) => s + Number(x.duration_minutes), 0);
      parts.push(
        `Home Study (${homeMins}m): ${homeTasks.map((x) => x.title).slice(0, 3).join('; ')}`,
      );
    }
    if (aptitudeItem) {
      parts.push(`Aptitude Task: ${aptitudeItem.title}`);
    }
    if (assessmentsDue.length > 0) {
      parts.push(
        `Assessment Today: ${assessmentsDue.map((a) => `${a.title} (${a.duration_minutes}m)`).join(', ')}`,
      );
    }
    if (resourceLinks.length > 0) {
      parts.push(`Resources: ${resourceLinks.join(' , ')}`);
    }

    const res = await withTransaction((conn) =>
      dispatchScopedNotification(conn, {
        batchId,
        departmentId: Number(d.id),
        title: `Day ${dayNum} Daily Learning Plan — ${d.code} (${targetDateStr})`,
        message: parts.join(' | '),
        category: 'DAILY_TASK_REMINDER',
        referenceType: assessmentsDue.length > 0 ? 'ASSESSMENT' : 'ROADMAP',
        targetPath: assessmentsDue.length > 0 ? '/student/assessments' : '/student/roadmap',
        dedupeKey: `DAILY_TASK::${targetDateStr}::B${batchId}::D${d.id}`,
        createdById: null,
      }),
    );
    if (res.recipientCount > 0) {
      sentNotifications++;
      recipientsCount += res.recipientCount;
    }
  }

  return { sentNotifications, recipientsCount };
}

/**
 * Manual / batch sweep across all active approved batches for a given target YYYY-MM-DD date.
 */
export async function runDailyMidnightNotificationsForDate(
  targetDateStr: string = new Date().toISOString().slice(0, 10),
): Promise<{ sentNotifications: number; recipientsCount: number }> {
  const pool = getPool();
  const batches = await queryRows<RowDataPacket & { id: number; name: string }>(
    pool,
    `SELECT id, name FROM batches
     WHERE deleted_at IS NULL AND status = 'ACTIVE' AND schedule_approval_status IN ('APPROVED', 'PUBLISHED')`,
  );

  let sentNotifications = 0;
  let recipientsCount = 0;

  for (const b of batches) {
    const res = await runDailyNotificationsForBatchAndDate(Number(b.id), targetDateStr);
    sentNotifications += res.sentNotifications;
    recipientsCount += res.recipientsCount;
  }

  return { sentNotifications, recipientsCount };
}
