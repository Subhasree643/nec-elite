import { Router } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { ROLES } from '@nec-elite/constants';
import {
  createActivitySchema,
  createStudentSchema,
  createTimetableEntrySchema,
  holidayConfigSchema,
  sendNotificationSchema,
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
import { sendBatchNotification } from '../notifications/notifications.service';
import {
  createStudentWithBatch,
  listStudents,
  updateStudent,
} from '../students/students.service';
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
