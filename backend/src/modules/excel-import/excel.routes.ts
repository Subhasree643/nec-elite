import { Router } from 'express';
import multer from 'multer';
import { ROLES } from '@nec-elite/constants';
import { excelMappingSchema, studyPlanMappingSchema } from '@nec-elite/validation';
import { authenticate, authorizeRoles, validateBody } from '../../middleware/auth';
import { asyncHandler, ValidationError } from '../../utils/errors';
import { commitExcelImport, previewExcelImport, stageExcelUpload } from './excel.service';
import {
  commitStudyPlanExcel,
  previewStudyPlanExcel,
  stageStudyPlanExcel,
} from '../study-plan/study-plan.service';
import {
  analyzeMasterTimetableUpload,
  commitMasterTimetableImport,
  uploadAndGenerateMasterTimetable,
} from '../study-plan/master-timetable.service';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowedExt = /\.(xlsx|xls|csv)$/i.test(file.originalname);
    if (!allowedExt) {
      cb(new ValidationError('Only .xlsx, .xls, or .csv files are permitted'));
      return;
    }
    cb(null, true);
  },
});

export const excelImportRouter = Router();

excelImportRouter.use(authenticate, authorizeRoles(ROLES.ADMIN, ROLES.COORDINATOR));

excelImportRouter.post(
  '/students/stage',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Excel file field "file" is required');
    }
    const staged = await stageExcelUpload(
      req.user!,
      req.file.originalname,
      req.file.buffer,
    );
    res.status(201).json({ success: true, data: staged });
  }),
);

excelImportRouter.post(
  '/students/:importBatchId/preview',
  validateBody(excelMappingSchema),
  asyncHandler(async (req, res) => {
    const importBatchId = Number(req.params.importBatchId);
    const preview = await previewExcelImport(req.user!, importBatchId, req.body, req.query);
    res.json({ success: true, data: preview });
  }),
);

excelImportRouter.post(
  '/students/:importBatchId/commit',
  asyncHandler(async (req, res) => {
    const importBatchId = Number(req.params.importBatchId);
    const result = await commitExcelImport(req.user!, importBatchId, req.ip ?? null);
    res.json({ success: true, data: result });
  }),
);

// Personalized Timetable & Study Schedule Excel Allocation
excelImportRouter.post(
  '/study-plan/stage',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Excel file field "file" is required');
    }
    const staged = await stageStudyPlanExcel(
      req.user!,
      req.file.originalname,
      req.file.buffer,
    );
    res.status(201).json({ success: true, data: staged });
  }),
);

excelImportRouter.post(
  '/study-plan/:importBatchId/preview',
  validateBody(studyPlanMappingSchema),
  asyncHandler(async (req, res) => {
    const importBatchId = Number(req.params.importBatchId);
    const preview = await previewStudyPlanExcel(req.user!, importBatchId, req.body, req.query);
    res.json({ success: true, data: preview });
  }),
);

excelImportRouter.post(
  '/study-plan/:importBatchId/commit',
  asyncHandler(async (req, res) => {
    const importBatchId = Number(req.params.importBatchId);
    const result = await commitStudyPlanExcel(req.user!, importBatchId, req.ip ?? null);
    res.json({ success: true, data: result });
  }),
);

// Department-Wise Master Timetable Workbook (Admin or assigned Batch Coordinator)
excelImportRouter.post(
  '/master-timetable/analyze',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Excel file field "file" is required');
    }
    const rawBatchId = (req.body as { batchId?: string | number })?.batchId ?? req.query.batchId;
    const batchId = rawBatchId !== undefined && rawBatchId !== '' ? Number(rawBatchId) : null;
    if (batchId !== null && (!Number.isInteger(batchId) || batchId <= 0)) {
      throw new ValidationError('Invalid batchId');
    }
    const analysis = await analyzeMasterTimetableUpload(
      req.user!,
      req.file.originalname,
      req.file.buffer,
      batchId,
    );
    res.status(201).json({ success: true, data: analysis });
  }),
);

excelImportRouter.post(
  '/master-timetable/upload-and-generate',
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw new ValidationError('Excel file field "file" is required');
    }
    const rawBatchId = (req.body as { batchId?: string | number })?.batchId ?? req.query.batchId;
    const batchId = rawBatchId !== undefined && rawBatchId !== '' ? Number(rawBatchId) : null;
    if (batchId !== null && (!Number.isInteger(batchId) || batchId <= 0)) {
      throw new ValidationError('Invalid batchId');
    }
    const data = await uploadAndGenerateMasterTimetable(
      req.user!,
      req.file.originalname,
      req.file.buffer,
      batchId,
      req.ip ?? null,
    );
    res.status(201).json({ success: true, data });
  }),
);

excelImportRouter.post(
  '/master-timetable/:importId/commit',
  asyncHandler(async (req, res) => {
    const importId = Number(req.params.importId);
    const result = await commitMasterTimetableImport(req.user!, importId, req.ip ?? null);
    res.json({ success: true, data: result });
  }),
);
