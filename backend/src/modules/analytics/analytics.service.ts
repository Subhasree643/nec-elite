import { RowDataPacket } from 'mysql2/promise';
import type {
  AiPracticeRecommendationItemDto,
  AiPracticeRecommendationsDto,
  BadgeDto,
  StudentStreakDto,
  TopicMetricDto,
} from '@nec-elite/shared-types';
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

  const memberRows = await queryRows<RowDataPacket & { batch_id: number; department_id: number }>(
    pool,
    `SELECT sba.batch_id, s.department_id
     FROM students s
     INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     WHERE s.id = ? AND s.deleted_at IS NULL
     LIMIT 1`,
    [studentId],
  );
  const membership = memberRows[0] ?? null;

  // Assessment performance aggregated cleanly per topic/course
  const assessRows = await queryRows<
    RowDataPacket & {
      title: string;
      topics_text: string | null;
      course_name: string | null;
      percent_score: number;
      passed: number;
      duration_minutes: number;
    }
  >(
    pool,
    `SELECT a.title, a.topics_text, cc.course_name, aa.percent_score, aa.passed, a.duration_minutes
     FROM assessment_attempts aa
     INNER JOIN assessments a ON a.id = aa.assessment_id
     LEFT JOIN curriculum_courses cc ON cc.id = a.course_id
     WHERE aa.student_id = ? AND aa.attempt_status = 'SUBMITTED'`,
    [studentId],
  );

  // Completed college schedule tasks & home study tasks
  const completedCollegeRows = await queryRows<
    RowDataPacket & { title: string; duration_minutes: number; topics_json: unknown }
  >(
    pool,
    `SELECT bcsi.title, bcsi.duration_minutes, bcsi.topics_json
     FROM student_college_task_progress sctp
     INNER JOIN batch_college_schedule_items bcsi ON bcsi.id = sctp.schedule_item_id
     WHERE sctp.student_id = ? AND sctp.status = 'COMPLETED'`,
    [studentId],
  );
  const completedHomeRows = await queryRows<
    RowDataPacket & { title: string; topic_name: string; duration_minutes: number }
  >(
    pool,
    `SELECT hst.title, hst.topic_name, hst.duration_minutes
     FROM student_home_task_progress shtp
     INNER JOIN home_study_tasks hst ON hst.id = shtp.home_task_id
     WHERE shtp.student_id = ? AND shtp.status = 'COMPLETED'`,
    [studentId],
  );

  // Active login usage + completed task duration
  const [sessionTimeRow] = await queryRows<RowDataPacket & { total_secs: number }>(
    pool,
    'SELECT COALESCE(SUM(active_seconds), 0) AS total_secs FROM student_login_sessions WHERE student_id = ?',
    [studentId],
  );
  const [subAggRow] = await queryRows<
    RowDataPacket & { total_subs: number; ac_subs: number }
  >(
    pool,
    `SELECT COUNT(*) AS total_subs,
            SUM(CASE WHEN verdict = 'ACCEPTED' THEN 1 ELSE 0 END) AS ac_subs
     FROM submissions WHERE student_id = ?`,
    [studentId],
  );

  const roadmapCompletedCount = completedCollegeRows.length + completedHomeRows.length;
  const taskStudyMinutes =
    completedCollegeRows.reduce((acc, r) => acc + Number(r.duration_minutes ?? 0), 0) +
    completedHomeRows.reduce((acc, r) => acc + Number(r.duration_minutes ?? 0), 0) +
    assessRows.reduce((acc, r) => acc + Number(r.duration_minutes ?? 0), 0);
  const activeSessionMinutes = Math.round(Number(sessionTimeRow?.total_secs ?? 0) / 60);
  const studyMinutesTotal = Math.max(taskStudyMinutes, activeSessionMinutes);

  const avgAssessmentPercent =
    assessRows.length > 0
      ? Math.round(
          (assessRows.reduce((acc, r) => acc + Number(r.percent_score ?? 0), 0) / assessRows.length) *
            100,
        ) / 100
      : null;

  const topics: TopicMetricDto[] = topicRows.map((r) => {
    const tName = String(r.topic_name);
    const tLower = tName.toLowerCase();
    const baseAttempted = Number(r.attempted_count ?? 0);
    const baseSolved = Number(r.solved_count ?? 0);

    const matchingAssess = assessRows.filter(
      (a) =>
        `${a.title} ${a.topics_text ?? ''} ${a.course_name ?? ''}`.toLowerCase().includes(tLower) ||
        tLower.includes(String(a.course_name ?? '').toLowerCase() || '___'),
    );
    const matchingCollege = completedCollegeRows.filter((c) =>
      `${c.title} ${typeof c.topics_json === 'string' ? c.topics_json : JSON.stringify(c.topics_json ?? '')}`
        .toLowerCase()
        .includes(tLower),
    );
    const matchingHome = completedHomeRows.filter((h) =>
      `${h.title} ${h.topic_name}`.toLowerCase().includes(tLower),
    );

    const assessAttemptCount = matchingAssess.length;
    const roadmapHits = matchingCollege.length + matchingHome.length;
    const topicMinutes =
      matchingCollege.reduce((s, c) => s + Number(c.duration_minutes ?? 0), 0) +
      matchingHome.reduce((s, h) => s + Number(h.duration_minutes ?? 0), 0);

    let accuracy = Number(r.accuracy_percent ?? 0);
    if (baseAttempted === 0 && assessAttemptCount > 0) {
      accuracy =
        Math.round(
          (matchingAssess.reduce((s, a) => s + Number(a.percent_score ?? 0), 0) / assessAttemptCount) *
            100,
        ) / 100;
    } else if (baseAttempted > 0 && assessAttemptCount > 0) {
      const assessAvg =
        matchingAssess.reduce((s, a) => s + Number(a.percent_score ?? 0), 0) / assessAttemptCount;
      accuracy = Math.round(((accuracy + assessAvg) / 2) * 100) / 100;
    } else if (baseAttempted === 0 && roadmapHits > 0) {
      accuracy = 100;
    }

    const totalSignalCount = baseAttempted + assessAttemptCount + roadmapHits;
    const isWeak =
      (baseAttempted > 0 && accuracy < 70) ||
      (assessAttemptCount > 0 && accuracy < 70);
    const isStrong =
      !isWeak &&
      ((baseSolved > 0 && accuracy >= 75) ||
        (assessAttemptCount > 0 && accuracy >= 80) ||
        (roadmapHits >= 2 && accuracy >= 75));

    return {
      topicId: Number(r.topic_id),
      topicName: tName,
      attemptedCount: baseAttempted + assessAttemptCount,
      solvedCount: baseSolved + matchingAssess.filter((a) => Boolean(a.passed)).length,
      assessmentAttempts: assessAttemptCount,
      roadmapCompletedCount: roadmapHits,
      studyMinutes: topicMinutes,
      accuracyPercent: totalSignalCount > 0 ? accuracy : 0,
      isWeakTopic: isWeak,
      isStrongTopic: isStrong,
    };
  });

  // Also include syllabus/assessment topics not yet in `topics` if assessments scored low
  const existingTopicNames = new Set(topics.map((t) => t.topicName.toLowerCase()));
  for (const a of assessRows) {
    const label = a.course_name || a.title;
    if (!existingTopicNames.has(label.toLowerCase()) && !topics.some((t) => label.toLowerCase().includes(t.topicName.toLowerCase()))) {
      const pct = Number(a.percent_score ?? 0);
      topics.push({
        topicId: 9000 + topics.length,
        topicName: label,
        attemptedCount: 1,
        solvedCount: a.passed ? 1 : 0,
        assessmentAttempts: 1,
        roadmapCompletedCount: 0,
        studyMinutes: Number(a.duration_minutes ?? 30),
        accuracyPercent: pct,
        isWeakTopic: pct < 70,
        isStrongTopic: pct >= 80,
      });
      existingTopicNames.add(label.toLowerCase());
    }
  }

  const weakTopics = topics
    .filter((t) => t.isWeakTopic)
    .sort((a, b) => a.accuracyPercent - b.accuracyPercent);
  const strongTopics = topics
    .filter((t) => t.isStrongTopic)
    .sort((a, b) => b.accuracyPercent - a.accuracyPercent);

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

  return {
    topics,
    weakTopics,
    strongTopics,
    badges,
    streak,
    overview: {
      averageAssessmentPercent: avgAssessmentPercent,
      totalAssessmentsCompleted: assessRows.length,
      totalCodingSubmissions: Number(subAggRow?.total_subs ?? 0),
      acceptedCodingSubmissions: Number(subAggRow?.ac_subs ?? 0),
      completedRoadmapTasks: roadmapCompletedCount,
      studyMinutes48hOrTotal: studyMinutesTotal,
    },
    _membership: membership,
  };
}

export async function getAiPracticeRecommendations(
  studentId: number,
): Promise<AiPracticeRecommendationsDto> {
  const analytics = await getStudentAnalytics(studentId);
  const pool = getPool();

  const dbTopics = analytics.topics.filter((t) => t.topicId < 9000);
  const prioritizedWeak = analytics.weakTopics.filter((t) => t.topicId < 9000);

  // If student has no weak topics yet, prioritize uncompleted curriculum topics in their batch
  let targetTopicIds = prioritizedWeak.map((t) => t.topicId);
  if (targetTopicIds.length === 0) {
    const unattempted = dbTopics.filter((t) => t.attemptedCount === 0 && (t.roadmapCompletedCount ?? 0) === 0);
    targetTopicIds = (unattempted.length > 0 ? unattempted : dbTopics).slice(0, 3).map((t) => t.topicId);
  }

  let questions: RowDataPacket[] = [];
  if (targetTopicIds.length > 0) {
    const placeholders = targetTopicIds.map(() => '?').join(',');
    questions = await queryRows<RowDataPacket>(
      pool,
      `SELECT aq.id, aq.title, aq.difficulty, t.name AS topic_name
       FROM ai_questions aq
       INNER JOIN topics t ON t.id = aq.topic_id
       WHERE aq.topic_id IN (${placeholders}) AND aq.review_status = 'APPROVED' AND aq.deleted_at IS NULL
         AND aq.id NOT IN (
           SELECT DISTINCT sub.question_id FROM submissions sub
           WHERE sub.student_id = ? AND sub.verdict = 'ACCEPTED'
         )
       ORDER BY FIELD(aq.difficulty, 'MEDIUM', 'HARD', 'EASY'), aq.id DESC
       LIMIT 6`,
      [...targetTopicIds, studentId],
    );
  }

  // Pull pending syllabus-aligned college & home tasks for student's batch/department
  const recommendedPracticeItems: AiPracticeRecommendationItemDto[] = [];
  if (analytics._membership) {
    const pendingHome = await queryRows<RowDataPacket>(
      pool,
      `SELECT hst.id, hst.title, hst.topic_name, hst.task_type, hst.resources_json, hst.academic_day_number
       FROM home_study_tasks hst
       INNER JOIN home_study_plans hsp ON hsp.id = hst.home_study_plan_id
       LEFT JOIN student_home_task_progress shtp ON shtp.home_task_id = hst.id AND shtp.student_id = ?
       WHERE hst.batch_id = ? AND hst.department_id = ?
         AND hsp.approval_status IN ('APPROVED', 'PUBLISHED')
         AND COALESCE(shtp.status, 'PENDING') = 'PENDING'
       ORDER BY hst.academic_day_number ASC, hst.task_order ASC
       LIMIT 6`,
      [studentId, analytics._membership.batch_id, analytics._membership.department_id],
    );

    const weakNameHints = analytics.weakTopics.map((w) => w.topicName.toLowerCase());
    pendingHome.sort((a, b) => {
      const aWeak = weakNameHints.some((h) => String(a.topic_name).toLowerCase().includes(h)) ? 0 : 1;
      const bWeak = weakNameHints.some((h) => String(b.topic_name).toLowerCase().includes(h)) ? 0 : 1;
      return aWeak - bWeak || Number(a.academic_day_number) - Number(b.academic_day_number);
    });

    for (const row of pendingHome.slice(0, 4)) {
      let firstUrl: string | null = null;
      let linkAvail = false;
      try {
        const resArr =
          typeof row.resources_json === 'string'
            ? (JSON.parse(row.resources_json) as Array<{ url?: string; linkAvailable?: boolean }>)
            : ((row.resources_json as Array<{ url?: string; linkAvailable?: boolean }>) ?? []);
        const valid = resArr.find((r) => r.linkAvailable && r.url);
        if (valid?.url) {
          firstUrl = valid.url;
          linkAvail = true;
        }
      } catch {
        // ignore JSON parse issues
      }
      const topicStr = String(row.topic_name);
      const isMatchedWeak = weakNameHints.some((h) => topicStr.toLowerCase().includes(h));
      recommendedPracticeItems.push({
        id: `home-${row.id}`,
        title: String(row.title),
        topicName: topicStr,
        sourceType: row.task_type === 'CODING_PROBLEM' || row.task_type === 'COMPANY_PROBLEM' ? 'CODING_PROBLEM' : 'CONCEPT',
        reason: isMatchedWeak
          ? `Recommended to strengthen weak area (${topicStr}) — Day ${row.academic_day_number}`
          : `Next syllabus priority from your Day ${row.academic_day_number} Home Study Plan`,
        url: firstUrl,
        linkAvailable: linkAvail,
      });
    }
  }

  const weakSummary =
    analytics.weakTopics.length > 0
      ? `Focus on ${analytics.weakTopics.slice(0, 3).map((w) => `${w.topicName} (${w.accuracyPercent}%)`).join(', ')} based on your recent assessments and contest submissions.`
      : analytics.overview.completedRoadmapTasks > 0 || analytics.overview.totalAssessmentsCompleted > 0
        ? `Strong progress so far (${analytics.overview.completedRoadmapTasks} roadmap tasks completed, ${analytics.overview.studyMinutes48hOrTotal} mins logged). Tackle next unattempted curriculum items below.`
        : 'Start completing your current batch In-College & Home Study tasks or take your scheduled assessment to unlock accuracy diagnostics.';

  return {
    studentId,
    summary: weakSummary,
    weakTopics: analytics.weakTopics,
    strongTopics: analytics.strongTopics,
    studyMinutesLast7Days: analytics.overview.studyMinutes48hOrTotal,
    completedRoadmapTasks: analytics.overview.completedRoadmapTasks,
    averageAssessmentPercent: analytics.overview.averageAssessmentPercent,
    recommendedPracticeItems,
    recommendedQuestions: questions.map((q) => ({
      id: Number(q.id),
      title: String(q.title),
      difficulty: q.difficulty,
      topicName: String(q.topic_name),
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
