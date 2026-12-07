import { Router } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { ROLES } from '@nec-elite/constants';
import {
  addCollegeScheduleItemSchema,
  approvePendingStudentsSchema,
  assignStudentElectivesSchema,
  batchScheduleApprovalSchema,
  bulkAssignElectivesSchema,
  contestApprovalSchema,
  createActivitySchema,
  createBatchSchema,
  createCoordinatorSchema,
  createDepartmentSchema,
  createStudentSchema,
  createTimetableEntrySchema,
  deleteBatchConfirmSchema,
  editCollegeScheduleItemSchema,
  editHomeStudyTaskSchema,
  generateAiQuestionsSchema,
  generateContestSchema,
  globalFutureTasksToggleSchema,
  holidayConfigSchema,
  moveScheduleItemSchema,
  notificationSettingsSchema,
  rescheduleAssessmentSchema,
  resetProctoringAttemptSchema,
  resetStudentPasswordSchema,
  reviewQuestionSchema,
  sendAdminFeedbackSchema,
  sendNotificationSchema,
  swapScheduleDaysSchema,
  updateAccountStatusSchema,
  updateBatchSchema,
  updateCoordinatorSchema,
  updateDepartmentSchema,
  updateStudentSchema,
  updateTimetableEntrySchema,
} from '@nec-elite/validation';
import { getPool, queryRows, withTransaction } from '../../db/pool';
import { authenticate, authorizeRoles, validateBody } from '../../middleware/auth';
import { asyncHandler, ValidationError } from '../../utils/errors';
import {
  assignCoordinatorsToBatch,
  createBatch,
  createCoordinator,
  createDepartment,
  deleteBatch,
  getAdminDashboardSummary,
  getNotificationSettings,
  listBatches,
  listCoordinators,
  listDepartments,
  previewBatchDeleteImpact,
  setGlobalFutureTasksVisibility,
  updateBatch,
  updateCoordinator,
  updateCoordinatorStatus,
  updateDepartment,
  updateNotificationSettings,
} from '../academic/academic.service';
import {
  assignStudentElectives,
  bulkAssignElectives,
  listStudentElectives,
} from '../study-plan/electives.service';
import { previewBatchEditImpact } from '../academic/batch-calendar.service';
import { listAuditLogs } from '../audit/audit.service';
import {
  exportAdminLoginActivityExcelBuffer,
  listAdminStudentLoginActivity,
} from '../activity/login-activity.service';
import {
  generateWeeklyContest,
  listContests,
  publishContest,
  reviewContest,
} from '../contests/contests.service';
import {
  getAdminContestAnalysis,
  getAdminContestLeaderboard,
  listAdminFeedbackHistory,
  sendAdminFeedback,
} from '../feedback/feedback.service';
import { runDailyMidnightNotificationsForDate } from '../notifications/notification-dispatcher.service';
import {
  listAdminNotificationHistory,
  sendBatchNotification,
} from '../notifications/notifications.service';
import {
  getInvigilationSessionEvents,
  listInvigilationSessions,
  resetStudentAssessmentAttempt,
  resetStudentContestLock,
} from '../proctoring/proctoring.service';
import {
  generateAiQuestions,
  listAdminQuestions,
  reviewAiQuestion,
} from '../questions/questions.service';
import {
  approvePendingStudents,
  createStudentWithBatch,
  listStudents,
  resetStudentPassword,
  softDeleteStudent,
  updateStudent,
  updateStudentAccountStatus,
} from '../students/students.service';
import {
  addCollegeScheduleItem,
  approveAndPublishBatchSchedule,
  deleteCollegeScheduleItem,
  editCollegeScheduleItem,
  editHomeStudyTask,
  getBatchScheduleOverview,
  moveCollegeScheduleItem,
  rescheduleAssessment,
  swapScheduleDays,
} from '../study-plan/schedule-management.service';
import {
  createLearningActivity,
  createTimetableEntry,
  getBatchTimetable,
  listBatchHolidays,
  listScheduleHistory,
  updateTimetableEntryWithHistory,
  upsertBatchHoliday,
} from '../timetable/timetable.service';

export const adminRouter = Router();

adminRouter.use(authenticate, authorizeRoles(ROLES.ADMIN));

adminRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const batchId = req.query.batchId ? Number(req.query.batchId) : undefined;
    const data = await getAdminDashboardSummary(batchId);
    res.json({ success: true, data });
  }),
);

// Topics lookup
adminRouter.get(
  '/topics',
  asyncHandler(async (_req, res) => {
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      'SELECT id, slug, name, description FROM topics ORDER BY id ASC',
    );
    res.json({ success: true, data: rows });
  }),
);

// Departments
adminRouter.get(
  '/departments',
  asyncHandler(async (req, res) => {
    const result = await listDepartments(req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.post(
  '/departments',
  validateBody(createDepartmentSchema),
  asyncHandler(async (req, res) => {
    const data = await createDepartment(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.patch(
  '/departments/:id',
  validateBody(updateDepartmentSchema),
  asyncHandler(async (req, res) => {
    const data = await updateDepartment(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

// Batches
adminRouter.get(
  '/batches',
  asyncHandler(async (req, res) => {
    const result = await listBatches(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.post(
  '/batches',
  validateBody(createBatchSchema),
  asyncHandler(async (req, res) => {
    const data = await createBatch(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.post(
  '/batches/:id/edit-impact-preview',
  asyncHandler(async (req, res) => {
    const data = await previewBatchEditImpact(Number(req.params.id), req.body ?? {});
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/batches/:id',
  validateBody(updateBatchSchema),
  asyncHandler(async (req, res) => {
    const data = await updateBatch(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/batches/:id/delete-impact',
  asyncHandler(async (req, res) => {
    const data = await previewBatchDeleteImpact(Number(req.params.id));
    res.json({ success: true, data });
  }),
);

adminRouter.delete(
  '/batches/:id',
  validateBody(deleteBatchConfirmSchema),
  asyncHandler(async (req, res) => {
    const { confirmBatchName } = req.body as { confirmBatchName: string };
    const data = await deleteBatch(req.user!, Number(req.params.id), confirmBatchName, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/students/:studentId/electives',
  asyncHandler(async (req, res) => {
    const data = await listStudentElectives(req.user!, Number(req.params.studentId));
    res.json({ success: true, data });
  }),
);

adminRouter.put(
  '/students/:studentId/electives',
  validateBody(assignStudentElectivesSchema),
  asyncHandler(async (req, res) => {
    const data = await assignStudentElectives(
      req.user!,
      Number(req.params.studentId),
      (req.body as { courseCodes: string[] }).courseCodes,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/students/electives/bulk',
  validateBody(bulkAssignElectivesSchema),
  asyncHandler(async (req, res) => {
    const data = await bulkAssignElectives(
      req.user!,
      req.body as { batchId: number; studentIds: number[]; courseCodes: string[] },
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/settings/notifications',
  asyncHandler(async (req, res) => {
    const batchId = req.query.batchId ? Number(req.query.batchId) : undefined;
    const data = await getNotificationSettings(batchId);
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/settings/notifications',
  validateBody(notificationSettingsSchema),
  asyncHandler(async (req, res) => {
    const data = await updateNotificationSettings(req.user!, req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/settings/future-tasks',
  validateBody(globalFutureTasksToggleSchema),
  asyncHandler(async (req, res) => {
    const { allowFutureTasks } = req.body as { allowFutureTasks: boolean };
    const data = await setGlobalFutureTasksVisibility(
      req.user!,
      allowFutureTasks,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.put(
  '/batches/:id/coordinators',
  asyncHandler(async (req, res) => {
    const coordinatorIds = (req.body as { coordinatorIds?: number[] }).coordinatorIds;
    if (!Array.isArray(coordinatorIds)) {
      throw new ValidationError('coordinatorIds array is required');
    }
    await assignCoordinatorsToBatch(
      req.user!,
      Number(req.params.id),
      coordinatorIds,
      req.ip ?? null,
    );
    res.json({ success: true, data: { updated: true } });
  }),
);

// Coordinators
adminRouter.get(
  '/coordinators',
  asyncHandler(async (req, res) => {
    const result = await listCoordinators(req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.post(
  '/coordinators',
  validateBody(createCoordinatorSchema),
  asyncHandler(async (req, res) => {
    const data = await createCoordinator(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.patch(
  '/coordinators/:id',
  validateBody(updateCoordinatorSchema),
  asyncHandler(async (req, res) => {
    await updateCoordinator(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data: { updated: true } });
  }),
);

adminRouter.patch(
  '/coordinators/:id/status',
  validateBody(updateAccountStatusSchema),
  asyncHandler(async (req, res) => {
    const { status, reason } = req.body as { status: 'ACTIVE' | 'INACTIVE'; reason?: string };
    const data = await updateCoordinatorStatus(
      req.user!,
      Number(req.params.id),
      status,
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

// Students
adminRouter.get(
  '/students',
  asyncHandler(async (req, res) => {
    const result = await listStudents(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.post(
  '/students',
  validateBody(createStudentSchema),
  asyncHandler(async (req, res) => {
    const data = await createStudentWithBatch(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.patch(
  '/students/:id',
  validateBody(updateStudentSchema),
  asyncHandler(async (req, res) => {
    const data = await updateStudent(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/students/:id/status',
  validateBody(updateAccountStatusSchema),
  asyncHandler(async (req, res) => {
    const { status, reason } = req.body as { status: 'ACTIVE' | 'INACTIVE'; reason?: string };
    const data = await updateStudentAccountStatus(
      req.user!,
      Number(req.params.id),
      status,
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.delete(
  '/students/:id',
  asyncHandler(async (req, res) => {
    await softDeleteStudent(req.user!, Number(req.params.id), req.ip ?? null);
    res.json({ success: true, data: { deleted: true } });
  }),
);

adminRouter.post(
  '/students/:id/reset-password',
  validateBody(resetStudentPasswordSchema),
  asyncHandler(async (req, res) => {
    const { password } = req.body as { password?: string };
    const data = await resetStudentPassword(
      req.user!,
      Number(req.params.id),
      password,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/students/approve-pending',
  validateBody(approvePendingStudentsSchema),
  asyncHandler(async (req, res) => {
    const data = await approvePendingStudents(req.user!, req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

// Automated Batch Schedule Management (Day 1..N, Week, Course, Dept, Assessments, Contests, Home Study, Swaps & Edits)
adminRouter.get(
  '/schedule/:batchId',
  asyncHandler(async (req, res) => {
    const data = await getBatchScheduleOverview(req.user!, Number(req.params.batchId), {
      departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
      academicDay: req.query.academicDay ? Number(req.query.academicDay) : undefined,
    });
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/schedule/college-items/:itemId',
  validateBody(editCollegeScheduleItemSchema),
  asyncHandler(async (req, res) => {
    const data = await editCollegeScheduleItem(
      req.user!,
      Number(req.params.itemId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/schedule/:batchId/college-items',
  validateBody(addCollegeScheduleItemSchema),
  asyncHandler(async (req, res) => {
    const data = await addCollegeScheduleItem(
      req.user!,
      Number(req.params.batchId),
      req.body,
      req.ip ?? null,
    );
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.delete(
  '/schedule/college-items/:itemId',
  asyncHandler(async (req, res) => {
    const reason = String((req.body as { reason?: string })?.reason ?? 'Removed by administrator');
    const data = await deleteCollegeScheduleItem(
      req.user!,
      Number(req.params.itemId),
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/schedule/college-items/:itemId/move',
  validateBody(moveScheduleItemSchema),
  asyncHandler(async (req, res) => {
    const data = await moveCollegeScheduleItem(
      req.user!,
      Number(req.params.itemId),
      Number(req.body.targetDayNumber),
      String(req.body.reason),
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/schedule/:batchId/swap-days',
  validateBody(swapScheduleDaysSchema),
  asyncHandler(async (req, res) => {
    const data = await swapScheduleDays(
      req.user!,
      Number(req.params.batchId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/schedule/home-tasks/:taskId',
  validateBody(editHomeStudyTaskSchema),
  asyncHandler(async (req, res) => {
    const data = await editHomeStudyTask(
      req.user!,
      Number(req.params.taskId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.patch(
  '/schedule/assessments/:assessmentId/reschedule',
  validateBody(rescheduleAssessmentSchema),
  asyncHandler(async (req, res) => {
    const data = await rescheduleAssessment(
      req.user!,
      Number(req.params.assessmentId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/schedule/:batchId/approve-publish',
  validateBody(batchScheduleApprovalSchema),
  asyncHandler(async (req, res) => {
    const data = await approveAndPublishBatchSchedule(
      req.user!,
      Number(req.params.batchId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

// Calendar & Timetable
adminRouter.get(
  '/calendar/holidays',
  asyncHandler(async (req, res) => {
    const batchId = Number(req.query.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new ValidationError('Valid batchId query parameter is required');
    }
    const data = await listBatchHolidays(req.user!, batchId);
    res.json({ success: true, data });
  }),
);

adminRouter.put(
  '/calendar/holidays',
  validateBody(holidayConfigSchema),
  asyncHandler(async (req, res) => {
    const batchId = Number(req.query.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new ValidationError('Valid batchId query parameter is required');
    }
    const data = await upsertBatchHoliday(req.user!, batchId, req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/timetable',
  asyncHandler(async (req, res) => {
    const batchId = Number(req.query.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new ValidationError('Valid batchId query parameter is required');
    }
    const data = await getBatchTimetable(batchId);
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/timetable',
  validateBody(createTimetableEntrySchema),
  asyncHandler(async (req, res) => {
    const data = await createTimetableEntry(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.patch(
  '/timetable/:entryId',
  validateBody(updateTimetableEntrySchema),
  asyncHandler(async (req, res) => {
    const data = await updateTimetableEntryWithHistory(
      req.user!,
      Number(req.params.entryId),
      req.body,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/activities',
  validateBody(createActivitySchema),
  asyncHandler(async (req, res) => {
    const data = await createLearningActivity(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.get(
  '/schedule-history',
  asyncHandler(async (req, res) => {
    const result = await listScheduleHistory(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

// AI Questions (Generate & Review only — Admin cannot manually create questions)
adminRouter.post(
  '/questions/generate',
  validateBody(generateAiQuestionsSchema),
  asyncHandler(async (req, res) => {
    const data = await generateAiQuestions(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.get(
  '/questions',
  asyncHandler(async (req, res) => {
    const result = await listAdminQuestions(req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.patch(
  '/questions/:id/review',
  validateBody(reviewQuestionSchema),
  asyncHandler(async (req, res) => {
    const data = await reviewAiQuestion(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

// Contests
adminRouter.post(
  '/contests/generate',
  validateBody(generateContestSchema),
  asyncHandler(async (req, res) => {
    const data = await generateWeeklyContest(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.get(
  '/contests',
  asyncHandler(async (req, res) => {
    const result = await listContests(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.patch(
  '/contests/:id/review',
  validateBody(contestApprovalSchema),
  asyncHandler(async (req, res) => {
    const data = await reviewContest(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/contests/:id/publish',
  asyncHandler(async (req, res) => {
    const version = Number((req.body as { version?: number }).version);
    if (!Number.isInteger(version) || version <= 0) {
      throw new ValidationError('Valid version number is required');
    }
    const data = await publishContest(req.user!, Number(req.params.id), version, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/notifications',
  validateBody(sendNotificationSchema),
  asyncHandler(async (req, res) => {
    const result = await withTransaction(async (conn) =>
      sendBatchNotification(conn, { ...req.body, createdById: req.user!.id }),
    );
    res.status(201).json({ success: true, data: result });
  }),
);

adminRouter.get(
  '/audit-logs',
  asyncHandler(async (req, res) => {
    const result = await listAuditLogs(req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const pool = getPool();
    const batchId = req.query.batchId ? Number(req.query.batchId) : undefined;
    const batchStats = await queryRows<RowDataPacket>(
      pool,
      `SELECT b.id AS batchId, b.name AS batchName,
              COUNT(DISTINCT sba.student_id) AS studentCount,
              COUNT(DISTINCT sub.id) AS totalSubmissions,
              ROUND(AVG(sub.score), 2) AS averageScore
       FROM batches b
       LEFT JOIN student_batch_assignments sba ON sba.batch_id = b.id AND sba.is_current = 1
       LEFT JOIN submissions sub ON sub.student_id = sba.student_id
       WHERE b.deleted_at IS NULL${batchId ? ' AND b.id = ?' : ''}
       GROUP BY b.id, b.name
       ORDER BY b.id DESC`,
      batchId ? [batchId] : [],
    );
    res.json({ success: true, data: batchStats });
  }),
);

// Contest Result Analysis, Cross-Contest Leaderboard & Targeted Feedback (Individual / Batch / Department)
adminRouter.get(
  '/contests/leaderboard',
  asyncHandler(async (req, res) => {
    const data = await getAdminContestLeaderboard({
      contestId: req.query.contestId ? Number(req.query.contestId) : undefined,
      batchId: req.query.batchId ? Number(req.query.batchId) : undefined,
      departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
      weekNumber: req.query.weekNumber ? Number(req.query.weekNumber) : undefined,
    });
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/contests/:contestId/analysis',
  asyncHandler(async (req, res) => {
    const data = await getAdminContestAnalysis(Number(req.params.contestId));
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/feedback',
  validateBody(sendAdminFeedbackSchema),
  asyncHandler(async (req, res) => {
    const data = await sendAdminFeedback(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

adminRouter.get(
  '/feedback',
  asyncHandler(async (req, res) => {
    const result = await listAdminFeedbackHistory(req.query);
    res.json({ success: true, ...result });
  }),
);

// Student Login Activity Monitoring (48h retention + Excel Export)
adminRouter.get(
  '/login-activity',
  asyncHandler(async (req, res) => {
    const data = await listAdminStudentLoginActivity({
      batchId: req.query.batchId ? Number(req.query.batchId) : undefined,
      departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
    });
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/login-activity/export',
  asyncHandler(async (req, res) => {
    const buffer = await exportAdminLoginActivityExcelBuffer({
      batchId: req.query.batchId ? Number(req.query.batchId) : undefined,
      departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      date: typeof req.query.date === 'string' ? req.query.date : undefined,
    });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="student-login-activity-48h-${new Date().toISOString().slice(0, 10)}.xlsx"`,
    );
    res.send(buffer);
  }),
);

// Authorized Live Webcam & Anti-Cheat Invigilation Dashboard
adminRouter.get(
  '/invigilation/sessions',
  asyncHandler(async (req, res) => {
    const data = await listInvigilationSessions(req.user!, {
      batchId: req.query.batchId ? Number(req.query.batchId) : undefined,
      activeOnly: req.query.activeOnly === 'true',
    });
    res.json({ success: true, data });
  }),
);

adminRouter.get(
  '/invigilation/sessions/:id/events',
  asyncHandler(async (req, res) => {
    const data = await getInvigilationSessionEvents(req.user!, Number(req.params.id));
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/assessments/:assessmentId/students/:studentId/reset-attempt',
  validateBody(resetProctoringAttemptSchema),
  asyncHandler(async (req, res) => {
    const { reason } = req.body as { reason: string };
    const data = await resetStudentAssessmentAttempt(
      req.user!,
      Number(req.params.assessmentId),
      Number(req.params.studentId),
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

adminRouter.post(
  '/contests/:contestId/students/:studentId/reset-lock',
  validateBody(resetProctoringAttemptSchema),
  asyncHandler(async (req, res) => {
    const { reason } = req.body as { reason: string };
    const data = await resetStudentContestLock(
      req.user!,
      Number(req.params.contestId),
      Number(req.params.studentId),
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

// Daily Midnight Learning Notifications Trigger & Delivery Tracking
adminRouter.get(
  '/notifications/history',
  asyncHandler(async (req, res) => {
    const result = await listAdminNotificationHistory(req.query);
    res.json({ success: true, ...result });
  }),
);

adminRouter.post(
  '/notifications/run-daily-job',
  asyncHandler(async (req, res) => {
    const targetDate =
      typeof (req.body as { targetDate?: string })?.targetDate === 'string'
        ? (req.body as { targetDate: string }).targetDate
        : undefined;
    const data = await runDailyMidnightNotificationsForDate(targetDate);
    res.json({ success: true, data });
  }),
);
