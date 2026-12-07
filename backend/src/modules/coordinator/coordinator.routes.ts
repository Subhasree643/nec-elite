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
  createStudentSchema,
  createTimetableEntrySchema,
  editCollegeScheduleItemSchema,
  editHomeStudyTaskSchema,
  holidayConfigSchema,
  moveScheduleItemSchema,
  rescheduleAssessmentSchema,
  sendNotificationSchema,
  swapScheduleDaysSchema,
  updateStudentSchema,
  updateTimetableEntrySchema,
} from '@nec-elite/validation';
import { getPool, queryRows, withTransaction } from '../../db/pool';
import {
  assertBatchScope,
  authenticate,
  authorizeRoles,
  validateBody,
} from '../../middleware/auth';
import { asyncHandler, ValidationError } from '../../utils/errors';
import { listBatches } from '../academic/academic.service';
import { listContests, publishContest, reviewContest } from '../contests/contests.service';
import { sendBatchNotification } from '../notifications/notifications.service';
import {
  getInvigilationSessionEvents,
  listInvigilationSessions,
} from '../proctoring/proctoring.service';
import {
  approvePendingStudents,
  createStudentWithBatch,
  listStudents,
  updateStudent,
} from '../students/students.service';
import {
  assignStudentElectives,
  bulkAssignElectives,
  listStudentElectives,
} from '../study-plan/electives.service';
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

export const coordinatorRouter = Router();

coordinatorRouter.use(authenticate, authorizeRoles(ROLES.COORDINATOR));

coordinatorRouter.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const batchIds = req.user!.assignedBatchIds;
    if (batchIds.length === 0) {
      res.json({
        success: true,
        data: { assignedBatches: 0, totalStudents: 0, totalSubmissions: 0 },
      });
      return;
    }
    const placeholders = batchIds.map(() => '?').join(',');
    const [stats] = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT
         ${batchIds.length} AS assignedBatches,
         (SELECT COUNT(*) FROM student_batch_assignments WHERE batch_id IN (${placeholders}) AND is_current = 1) AS totalStudents,
         (SELECT COUNT(*) FROM submissions sub
          INNER JOIN student_batch_assignments sba ON sba.student_id = sub.student_id AND sba.is_current = 1
          WHERE sba.batch_id IN (${placeholders})) AS totalSubmissions`,
      [...batchIds, ...batchIds],
    );
    res.json({ success: true, data: stats ?? {} });
  }),
);

coordinatorRouter.get(
  '/batches',
  asyncHandler(async (req, res) => {
    const result = await listBatches(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

coordinatorRouter.get(
  '/students',
  asyncHandler(async (req, res) => {
    if (req.query.batchId) {
      assertBatchScope(req.user!, Number(req.query.batchId));
    }
    const result = await listStudents(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

coordinatorRouter.post(
  '/students',
  validateBody(createStudentSchema),
  asyncHandler(async (req, res) => {
    const data = await createStudentWithBatch(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

coordinatorRouter.patch(
  '/students/:id',
  validateBody(updateStudentSchema),
  asyncHandler(async (req, res) => {
    const data = await updateStudent(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

coordinatorRouter.post(
  '/students/approve-pending',
  validateBody(approvePendingStudentsSchema),
  asyncHandler(async (req, res) => {
    const data = await approvePendingStudents(req.user!, req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

coordinatorRouter.get(
  '/students/:studentId/electives',
  asyncHandler(async (req, res) => {
    const data = await listStudentElectives(req.user!, Number(req.params.studentId));
    res.json({ success: true, data });
  }),
);

coordinatorRouter.put(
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

coordinatorRouter.post(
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

// Coordinator Automated Schedule Management (scoped to assigned batches)
coordinatorRouter.get(
  '/schedule/:batchId',
  asyncHandler(async (req, res) => {
    const data = await getBatchScheduleOverview(req.user!, Number(req.params.batchId), {
      departmentId: req.query.departmentId ? Number(req.query.departmentId) : undefined,
      academicDay: req.query.academicDay ? Number(req.query.academicDay) : undefined,
    });
    res.json({ success: true, data });
  }),
);

coordinatorRouter.patch(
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

coordinatorRouter.post(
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

coordinatorRouter.delete(
  '/schedule/college-items/:itemId',
  asyncHandler(async (req, res) => {
    const reason = String((req.body as { reason?: string })?.reason ?? 'Removed by coordinator');
    const data = await deleteCollegeScheduleItem(
      req.user!,
      Number(req.params.itemId),
      reason,
      req.ip ?? null,
    );
    res.json({ success: true, data });
  }),
);

coordinatorRouter.post(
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

coordinatorRouter.post(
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

coordinatorRouter.patch(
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

coordinatorRouter.patch(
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

coordinatorRouter.post(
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

coordinatorRouter.get(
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

coordinatorRouter.put(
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

coordinatorRouter.get(
  '/timetable',
  asyncHandler(async (req, res) => {
    const batchId = Number(req.query.batchId);
    if (!Number.isInteger(batchId) || batchId <= 0) {
      throw new ValidationError('Valid batchId query parameter is required');
    }
    assertBatchScope(req.user!, batchId);
    const data = await getBatchTimetable(batchId);
    res.json({ success: true, data });
  }),
);

coordinatorRouter.post(
  '/timetable',
  validateBody(createTimetableEntrySchema),
  asyncHandler(async (req, res) => {
    const data = await createTimetableEntry(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

coordinatorRouter.patch(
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

coordinatorRouter.post(
  '/activities',
  validateBody(createActivitySchema),
  asyncHandler(async (req, res) => {
    const data = await createLearningActivity(req.user!, req.body, req.ip ?? null);
    res.status(201).json({ success: true, data });
  }),
);

coordinatorRouter.get(
  '/schedule-history',
  asyncHandler(async (req, res) => {
    const result = await listScheduleHistory(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

coordinatorRouter.post(
  '/notifications',
  validateBody(sendNotificationSchema),
  asyncHandler(async (req, res) => {
    assertBatchScope(req.user!, Number(req.body.batchId));
    const result = await withTransaction(async (conn) =>
      sendBatchNotification(conn, { ...req.body, createdById: req.user!.id }),
    );
    res.status(201).json({ success: true, data: result });
  }),
);

coordinatorRouter.get(
  '/reports',
  asyncHandler(async (req, res) => {
    const batchIds = req.user!.assignedBatchIds;
    if (batchIds.length === 0) {
      res.json({ success: true, data: [] });
      return;
    }
    const placeholders = batchIds.map(() => '?').join(',');
    const rows = await queryRows<RowDataPacket>(
      getPool(),
      `SELECT b.id AS batchId, b.name AS batchName,
              COUNT(DISTINCT sba.student_id) AS studentCount,
              COUNT(DISTINCT sub.id) AS totalSubmissions,
              ROUND(AVG(sub.score), 2) AS averageScore
       FROM batches b
       LEFT JOIN student_batch_assignments sba ON sba.batch_id = b.id AND sba.is_current = 1
       LEFT JOIN submissions sub ON sub.student_id = sba.student_id
       WHERE b.id IN (${placeholders}) AND b.deleted_at IS NULL
       GROUP BY b.id, b.name`,
      batchIds,
    );
    res.json({ success: true, data: rows });
  }),
);

// Weekly Contest Review & Publish (Coordinator scoped to assigned batches)
coordinatorRouter.get(
  '/contests',
  asyncHandler(async (req, res) => {
    const result = await listContests(req.user!, req.query);
    res.json({ success: true, ...result });
  }),
);

coordinatorRouter.patch(
  '/contests/:id/review',
  validateBody(contestApprovalSchema),
  asyncHandler(async (req, res) => {
    const data = await reviewContest(req.user!, Number(req.params.id), req.body, req.ip ?? null);
    res.json({ success: true, data });
  }),
);

coordinatorRouter.post(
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

// Authorized Invigilation Monitoring (Coordinator scoped to assigned batches)
coordinatorRouter.get(
  '/invigilation/sessions',
  asyncHandler(async (req, res) => {
    const data = await listInvigilationSessions(req.user!, {
      batchId: req.query.batchId ? Number(req.query.batchId) : undefined,
      activeOnly: req.query.activeOnly === 'true',
    });
    res.json({ success: true, data });
  }),
);

coordinatorRouter.get(
  '/invigilation/sessions/:id/events',
  asyncHandler(async (req, res) => {
    const data = await getInvigilationSessionEvents(req.user!, Number(req.params.id));
    res.json({ success: true, data });
  }),
);
