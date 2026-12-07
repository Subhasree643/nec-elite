import { Router } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { ROLES } from '@nec-elite/constants';
import {
  assignStudentElectivesSchema,
  proctoringEventSchema,
  proctoringSnapshotSchema,
  proctoringStartSchema,
  recordAssessmentQuestionOpenSchema,
  studentHeartbeatSchema,
  studentSelfProfileUpdateSchema,
  submitAssessmentSchema,
  submitCodeSchema,
  submitContestMcqSchema,
  submitDailyAptitudeSchema,
  updateStudyTaskStatusSchema,
} from '@nec-elite/validation';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { authenticate, authorizeRoles, validateBody } from '../../middleware/auth';
import { asyncHandler, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordStudentHeartbeat } from '../activity/login-activity.service';
import {
  completeStudentActivity,
  getAiPracticeRecommendations,
  getStudentAnalytics,
} from '../analytics/analytics.service';
import {
  endProctoringSession,
  recordProctoringEvent,
  startProctoringSession,
  uploadProctoringSnapshot,
} from '../proctoring/proctoring.service';
import {
  getStudentAssessmentDetail,
  listStudentAssessments,
  recordAssessmentQuestionOpen,
  submitStudentAssessment,
} from '../assessments/assessments.service';
import {
  getStudentContestDetail,
  listContests,
  submitContestMcqs,
} from '../contests/contests.service';
import {
  getDailyAptitudeQuiz,
  getStudentCollegeSchedule,
  getStudentHomeStudyPlan,
  submitDailyAptitudeQuiz,
  toggleCollegeTaskProgress,
  toggleHomeStudyTaskProgress,
} from '../study-plan/student-schedules.service';
import { getMyElectives, updateMyElectives } from '../study-plan/electives.service';
import {
  getStudentRoadmapControl,
  listStudentStudyPlan,
  updateStudentStudyTaskStatus,
} from '../study-plan/study-plan.service';
import {
  getContestLeaderboard,
  listStudentSubmissions,
  submitContestSolution,
} from '../submissions/submissions.service';
import { getBatchTimetable } from '../timetable/timetable.service';

export const studentRouter = Router();

studentRouter.use(authenticate, authorizeRoles(ROLES.STUDENT));

studentRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (!user.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const analytics = await getStudentAnalytics(user.studentId);
    const timetable = user.batchId ? await getBatchTimetable(user.batchId, user.studentId) : [];
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayPlan = timetable.find((d) => d.scheduledDate === todayStr) ?? timetable[0] ?? null;
    const contests = await listContests(user, { page: 1, limit: 5 });

    const control = await getStudentRoadmapControl(getPool(), user.studentId);
    const dayFilterSql = control.allowFutureTasks ? '' : ' AND academic_day_number <= ?';
    const dayFilterParams = control.allowFutureTasks
      ? [user.studentId]
      : [user.studentId, control.currentAcademicDay];

    const [planAgg] = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT COUNT(*) AS totalTasks,
              SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS completedTasks,
              SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pendingTasks
       FROM student_study_plans
       WHERE student_id = ?${dayFilterSql}`,
      dayFilterParams,
    );
    const totalTasks = Number(planAgg?.totalTasks ?? 0);
    const completedTasks = Number(planAgg?.completedTasks ?? 0);
    const pendingTasks = Number(planAgg?.pendingTasks ?? 0);
    const nextStudyTasks = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT id, academic_day_number AS academicDayNumber, subject_name AS subjectName,
              course_code AS courseCode, topic_name AS topicName, status
       FROM student_study_plans
       WHERE student_id = ? AND status = 'PENDING'${dayFilterSql}
       ORDER BY academic_day_number ASC, id ASC
       LIMIT 3`,
      dayFilterParams,
    );

    res.json({
      success: true,
      data: {
        user,
        streak: analytics.streak,
        weakTopics: analytics.weakTopics,
        badgesEarnedCount: analytics.badges.filter((b) => b.earnedAt !== null).length,
        todayPlan,
        activeContests: contests.data,
        roadmapMeta: control,
        studyPlanStats: {
          totalTasks,
          completedTasks,
          pendingTasks,
          completionPercent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
          nextTasks: nextStudyTasks,
        },
      },
    });
  }),
);

studentRouter.get(
  '/roadmap',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    if (!user.batchId || !user.studentId) {
      res.json({ success: true, data: [] });
      return;
    }
    const data = await getBatchTimetable(user.batchId, user.studentId);
    res.json({ success: true, data });
  }),
);

studentRouter.get(
  '/study-plan',
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const result = await listStudentStudyPlan(req.user!.studentId, req.query);
    res.json({ success: true, ...result });
  }),
);

studentRouter.patch(
  '/study-plan/:taskId/status',
  validateBody(updateStudyTaskStatusSchema),
  asyncHandler(async (req, res) => {
    const { status, version } = req.body as {
      status: 'PENDING' | 'COMPLETED';
      version: number;
    };
    const data = await updateStudentStudyTaskStatus(
      req.user!,
      Number(req.params.taskId),
      status,
      version,
    );
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/activities/:activityId/complete',
  asyncHandler(async (req, res) => {
    const data = await completeStudentActivity(req.user!, Number(req.params.activityId));
    res.json({ success: true, data });
  }),
);

// Automated In-College Schedule (9:15 AM - 5:15 PM, Lunch 12:50 - 1:50)
studentRouter.get(
  '/college-schedule',
  asyncHandler(async (req, res) => {
    const data = await getStudentCollegeSchedule(req.user!, req.query);
    res.json({ success: true, data });
  }),
);

studentRouter.patch(
  '/college-schedule/:itemId/status',
  asyncHandler(async (req, res) => {
    const status = (req.body as { status?: string }).status === 'COMPLETED' ? 'COMPLETED' : 'PENDING';
    const data = await toggleCollegeTaskProgress(req.user!, Number(req.params.itemId), status);
    res.json({ success: true, data });
  }),
);

// Automated 5-6 Hour Home Study Plan
studentRouter.get(
  '/home-study-plan',
  asyncHandler(async (req, res) => {
    const data = await getStudentHomeStudyPlan(req.user!, req.query);
    res.json({ success: true, data });
  }),
);

studentRouter.patch(
  '/home-study-plan/tasks/:taskId/status',
  asyncHandler(async (req, res) => {
    const status = (req.body as { status?: string }).status === 'COMPLETED' ? 'COMPLETED' : 'PENDING';
    const data = await toggleHomeStudyTaskProgress(req.user!, Number(req.params.taskId), status);
    res.json({ success: true, data });
  }),
);

// In-App Course Assessments, Saturday Aptitude Tests & Monthly Aptitude Mocks
studentRouter.get(
  '/assessments',
  asyncHandler(async (req, res) => {
    const data = await listStudentAssessments(req.user!, req.query);
    res.json({ success: true, data });
  }),
);

studentRouter.get(
  '/assessments/:assessmentId',
  asyncHandler(async (req, res) => {
    const data = await getStudentAssessmentDetail(req.user!, Number(req.params.assessmentId));
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/assessments/:assessmentId/open-question',
  validateBody(recordAssessmentQuestionOpenSchema),
  asyncHandler(async (req, res) => {
    const data = await recordAssessmentQuestionOpen(
      req.user!,
      Number(req.params.assessmentId),
      req.body as { questionKind: 'MCQ' | 'CODING'; questionId: number },
    );
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/assessments/:assessmentId/submit',
  validateBody(submitAssessmentSchema),
  asyncHandler(async (req, res) => {
    const data = await submitStudentAssessment(req.user!, Number(req.params.assessmentId), req.body);
    res.status(201).json({ success: true, data });
  }),
);

// Student Electives (Days 54-66)
studentRouter.get(
  '/electives',
  asyncHandler(async (req, res) => {
    const data = await getMyElectives(req.user!);
    res.json({ success: true, data });
  }),
);

studentRouter.put(
  '/electives',
  validateBody(assignStudentElectivesSchema),
  asyncHandler(async (req, res) => {
    const data = await updateMyElectives(req.user!, (req.body as { courseCodes: string[] }).courseCodes);
    res.json({ success: true, data });
  }),
);

// Daily 10-Question Aptitude Drill Practice & Scoring
studentRouter.get(
  '/aptitude/day/:academicDay',
  asyncHandler(async (req, res) => {
    const data = await getDailyAptitudeQuiz(req.user!, Number(req.params.academicDay));
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/aptitude/day/:academicDay/submit',
  validateBody(submitDailyAptitudeSchema),
  asyncHandler(async (req, res) => {
    const { answers } = req.body as { answers: Record<string, number> };
    const data = await submitDailyAptitudeQuiz(req.user!, Number(req.params.academicDay), answers);
    res.status(201).json({ success: true, data });
  }),
);

studentRouter.post(
  '/contests/:contestId/mcqs/submit',
  validateBody(submitContestMcqSchema),
  asyncHandler(async (req, res) => {
    const { answers } = req.body as { answers: Record<string, number> };
    const data = await submitContestMcqs(req.user!, Number(req.params.contestId), answers);
    res.status(201).json({ success: true, data });
  }),
);

studentRouter.get(
  '/contests',
  asyncHandler(async (req, res) => {
    const result = await listContests(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

studentRouter.get(
  '/contests/:contestId',
  asyncHandler(async (req, res) => {
    const data = await getStudentContestDetail(req.user!, Number(req.params.contestId));
    res.json({ success: true, data });
  }),
);

studentRouter.get(
  '/contests/:contestId/leaderboard',
  asyncHandler(async (req, res) => {
    const result = await getContestLeaderboard(req.user!, Number(req.params.contestId), req.query);
    res.json({ success: true, ...result });
  }),
);

studentRouter.post(
  '/submissions',
  validateBody(submitCodeSchema),
  asyncHandler(async (req, res) => {
    const data = await submitContestSolution(req.user!, req.body);
    res.status(201).json({ success: true, data });
  }),
);

studentRouter.get(
  '/submissions',
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const result = await listStudentSubmissions(req.user!.studentId, req.query);
    res.json({ success: true, ...result });
  }),
);

studentRouter.get(
  '/submissions/:submissionId',
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT id, contest_id, question_id, student_id, language, source_code, verdict, score,
              passed_test_cases, total_test_cases, execution_time_ms, memory_used_kb,
              compile_output, runtime_error, created_at
       FROM submissions
       WHERE id = ? AND student_id = ?
       LIMIT 1`,
      [Number(req.params.submissionId), req.user!.studentId],
    );
    if (!rows[0]) {
      throw new NotFoundError('Submission not found');
    }
    const r = rows[0];
    res.json({
      success: true,
      data: {
        id: Number(r.id),
        contestId: Number(r.contest_id),
        questionId: Number(r.question_id),
        studentId: Number(r.student_id),
        language: r.language,
        sourceCode: String(r.source_code),
        verdict: r.verdict,
        score: Number(r.score),
        passedTestCases: Number(r.passed_test_cases),
        totalTestCases: Number(r.total_test_cases),
        executionTimeMs: r.execution_time_ms !== null ? Number(r.execution_time_ms) : null,
        memoryUsedKb: r.memory_used_kb !== null ? Number(r.memory_used_kb) : null,
        compileOutput: r.compile_output ? String(r.compile_output) : null,
        runtimeError: r.runtime_error ? String(r.runtime_error) : null,
        createdAt: new Date(r.created_at as Date).toISOString(),
      },
    });
  }),
);

studentRouter.get(
  '/analytics/topics',
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const data = await getStudentAnalytics(req.user!.studentId);
    res.json({ success: true, data });
  }),
);

studentRouter.get(
  '/practice/ai',
  asyncHandler(async (req, res) => {
    if (!req.user!.studentId) {
      throw new ForbiddenError('Student profile required');
    }
    const data = await getAiPracticeRecommendations(req.user!.studentId);
    res.json({ success: true, data });
  }),
);

studentRouter.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT s.id, s.roll_number, u.email, u.full_name, u.avatar_data, s.phone, d.code AS department_code,
              d.name AS department_name, b.name AS batch_name
       FROM students s
       INNER JOIN users u ON u.id = s.user_id
       INNER JOIN departments d ON d.id = s.department_id
       LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
       LEFT JOIN batches b ON b.id = sba.batch_id
       WHERE s.user_id = ? AND s.deleted_at IS NULL`,
      [req.user!.id],
    );
    if (!rows[0]) {
      throw new NotFoundError('Student profile not found');
    }
    res.json({ success: true, data: rows[0] });
  }),
);

studentRouter.patch(
  '/profile',
  validateBody(studentSelfProfileUpdateSchema),
  asyncHandler(async (req, res) => {
    const { fullName, phone } = req.body as { fullName?: string; phone?: string | null };
    await withTransaction(async (conn) => {
      if (fullName !== undefined) {
        await executeStatement(conn, 'UPDATE users SET full_name = ? WHERE id = ?', [
          fullName,
          req.user!.id,
        ]);
      }
      if (phone !== undefined) {
        const normalizedPhone = phone && phone.trim().length > 0 ? phone.trim() : null;
        await executeStatement(conn, 'UPDATE students SET phone = ? WHERE user_id = ?', [
          normalizedPhone,
          req.user!.id,
        ]);
      }
    });
    res.json({ success: true, data: { updated: true } });
  }),
);

// Session Activity Heartbeat (48h retention & accurate active-usage tracking)
studentRouter.post(
  '/activity/heartbeat',
  validateBody(studentHeartbeatSchema),
  asyncHandler(async (req, res) => {
    const data = await recordStudentHeartbeat(req.user!, req.body);
    res.json({ success: true, data });
  }),
);

// Assessment & Contest Proctoring + Webcam Invigilation
studentRouter.post(
  '/proctoring/session/start',
  validateBody(proctoringStartSchema),
  asyncHandler(async (req, res) => {
    const data = await startProctoringSession(req.user!, req.body);
    res.status(201).json({ success: true, data });
  }),
);

studentRouter.post(
  '/proctoring/session/:id/event',
  validateBody(proctoringEventSchema),
  asyncHandler(async (req, res) => {
    const data = await recordProctoringEvent(req.user!, Number(req.params.id), req.body);
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/proctoring/session/:id/snapshot',
  validateBody(proctoringSnapshotSchema),
  asyncHandler(async (req, res) => {
    const data = await uploadProctoringSnapshot(req.user!, Number(req.params.id), req.body);
    res.json({ success: true, data });
  }),
);

studentRouter.post(
  '/proctoring/session/:id/end',
  asyncHandler(async (req, res) => {
    const data = await endProctoringSession(req.user!, Number(req.params.id));
    res.json({ success: true, data });
  }),
);
