import { RowDataPacket } from 'mysql2/promise';
import type { BadgeDto, StudentStreakDto, TopicMetricDto } from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { ForbiddenError, NotFoundError } from '../../utils/errors';
import { RequestUser } from '../../middleware/auth';
import { updateStreakInTx } from '../submissions/submissions.service';

export async function getStudentAnalytics(studentId: number) {
  const pool = getPool();

  const topicRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT t.id AS topic_id, t.name AS topic_name,
            COALESCE(stm.attempted_count, 0) AS attempted_count,
            COALESCE(stm.solved_count, 0) AS solved_count,
            COALESCE(stm.accuracy_percent, 0) AS accuracy_percent
     FROM topics t
     LEFT JOIN student_topic_metrics stm ON stm.topic_id = t.id AND stm.student_id = ?
     ORDER BY t.id ASC`,
    [studentId],
  );

  const topics: TopicMetricDto[] = topicRows.map((r) => {
    const attempted = Number(r.attempted_count ?? 0);
    const accuracy = Number(r.accuracy_percent ?? 0);
    return {
      topicId: Number(r.topic_id),
      topicName: String(r.topic_name),
      attemptedCount: attempted,
      solvedCount: Number(r.solved_count ?? 0),
      accuracyPercent: accuracy,
      isWeakTopic: attempted > 0 && accuracy < 60,
    };
  });

  const weakTopics = topics.filter((t) => t.isWeakTopic);

  const badgeRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT b.id, b.code, b.name, b.description, sb.earned_at
     FROM badges b
     LEFT JOIN student_badges sb ON sb.badge_id = b.id AND sb.student_id = ?
     ORDER BY b.id ASC`,
    [studentId],
  );
  const badges: BadgeDto[] = badgeRows.map((b) => ({
    id: Number(b.id),
    code: String(b.code),
    name: String(b.name),
    description: String(b.description),
    earnedAt: b.earned_at ? new Date(b.earned_at as Date).toISOString() : null,
  }));

  const streakRows = await queryRows<RowDataPacket>(
    pool,
    'SELECT current_streak, longest_streak, last_activity_date FROM student_streaks WHERE student_id = ?',
    [studentId],
  );
  const s = streakRows[0];
  const streak: StudentStreakDto = {
    currentStreak: Number(s?.current_streak ?? 0),
    longestStreak: Number(s?.longest_streak ?? 0),
    lastActivityDate: s?.last_activity_date
      ? new Date(s.last_activity_date as Date).toISOString().slice(0, 10)
      : null,
  };

  return { topics, weakTopics, badges, streak };
}

export async function getAiPracticeRecommendations(studentId: number) {
  const analytics = await getStudentAnalytics(studentId);
  const targetTopics =
    analytics.weakTopics.length > 0 ? analytics.weakTopics : analytics.topics.slice(0, 2);

  const pool = getPool();
  const topicIds = targetTopics.map((t) => t.topicId);
  if (topicIds.length === 0) {
    return { weakTopics: [], recommendedQuestions: [] };
  }
  const placeholders = topicIds.map(() => '?').join(',');
  const questions = await queryRows<RowDataPacket>(
    pool,
    `SELECT aq.id, aq.title, aq.difficulty, aq.constraints_text, t.name AS topic_name
     FROM ai_questions aq
     INNER JOIN topics t ON t.id = aq.topic_id
     WHERE aq.topic_id IN (${placeholders}) AND aq.review_status = 'APPROVED' AND aq.deleted_at IS NULL
     ORDER BY aq.id DESC LIMIT 6`,
    topicIds,
  );

  return {
    weakTopics: analytics.weakTopics,
    recommendedQuestions: questions.map((q) => ({
      id: Number(q.id),
      title: String(q.title),
      difficulty: String(q.difficulty),
      topicName: String(q.topic_name),
      constraintsText: String(q.constraints_text),
    })),
  };
}

export async function completeStudentActivity(user: RequestUser, activityId: number) {
  if (!user.studentId || !user.batchId) {
    throw new ForbiddenError('Active student profile required');
  }

  return withTransaction(async (conn) => {
    const actRows = await queryRows<
      RowDataPacket & {
        batch_id: number;
        academic_day_number: number;
        is_locked: number;
        current_academic_day: number;
        allow_future_tasks: number;
      }
    >(
      conn,
      `SELECT la.id, la.batch_id, te.academic_day_number, te.is_locked,
              b.current_academic_day, b.allow_future_tasks
       FROM learning_activities la
       INNER JOIN timetable_entries te ON te.id = la.timetable_entry_id
       INNER JOIN batches b ON b.id = la.batch_id
       WHERE la.id = ? AND la.deleted_at IS NULL`,
      [activityId],
    );
    const act = actRows[0];
    if (!act) {
      throw new NotFoundError('Learning activity not found');
    }
    if (Number(act.batch_id) !== user.batchId) {
      throw new ForbiddenError('Cannot complete activity for another batch');
    }

    const allowFuture = Boolean(act.allow_future_tasks);
    const isFutureDay = Number(act.academic_day_number) > Number(act.current_academic_day);
    if (!allowFuture && (Boolean(act.is_locked) || isFutureDay)) {
      throw new ForbiddenError('Future roadmap activities are locked');
    }

    await executeStatement(
      conn,
      'INSERT IGNORE INTO student_activity_progress (student_id, activity_id) VALUES (?, ?)',
      [user.studentId, activityId],
    );

    const streak = await updateStreakInTx(conn, user.studentId!);
    return { completed: true, streak };
  });
}
