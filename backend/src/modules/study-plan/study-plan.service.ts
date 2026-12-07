import crypto from 'node:crypto';
import { RowDataPacket } from 'mysql2/promise';
import * as XLSX from 'xlsx';
import {
  EXCEL_IMPORT_STATUS,
  STUDY_PLAN_MATCH_SCOPE,
  STUDY_TASK_STATUS,
  type StudyPlanMatchScope,
  type StudyTaskStatus,
} from '@nec-elite/constants';
import type {
  ExcelStageResponse,
  PersonalizedStudyTaskDto,
  StudyPlanCommitResponse,
  StudyPlanPreviewResponse,
  StudyPlanPreviewRowDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  VersionConflictError,
} from '../../utils/errors';
import {
  buildPaginationMeta,
  escapeLikePattern,
  parsePaginationParams,
} from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';
import { getNowInTimezone } from '../../utils/timezone';
import { updateStreakInTx } from '../submissions/submissions.service';
import { getStudentRegisteredElectiveCodes } from './electives.service';

function normalizeCell(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

function parseAcademicDay(raw: string, fallbackIndex: number): number | null {
  const cleaned = raw.replace(/[^0-9]/g, '');
  if (!cleaned) return fallbackIndex > 0 ? fallbackIndex : null;
  const num = Number(cleaned);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function parseOptionalDate(raw: string): string | null {
  if (!raw) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toISOString().slice(0, 10);
  }
  return null;
}

export async function stageStudyPlanExcel(
  actor: RequestUser,
  fileName: string,
  buffer: Buffer,
): Promise<ExcelStageResponse> {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false, cellText: true });
  const sheets = workbook.SheetNames;
  if (sheets.length === 0) {
    throw new ValidationError('Uploaded timetable workbook contains no sheets');
  }

  const selectedSheet = sheets[0]!;
  const allSheetsData: Record<string, Array<Record<string, string>>> = {};
  for (const sheetName of sheets) {
    const s = workbook.Sheets[sheetName]!;
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(s, {
      raw: false,
      defval: '',
    });
    allSheetsData[sheetName] = rows.map((row) => {
      const clean: Record<string, string> = {};
      for (const [k, v] of Object.entries(row)) {
        clean[k.trim()] = normalizeCell(v);
      }
      return clean;
    });
  }

  const firstRows = allSheetsData[selectedSheet] ?? [];
  const headers = Array.from(new Set(firstRows.flatMap((r) => Object.keys(r))));

  const pool = getPool();
  const res = await executeStatement(
    pool,
    `INSERT INTO study_plan_import_batches
      (uploaded_by_id, file_name, selected_sheet, headers_json, raw_rows_json, status, total_rows)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actor.id,
      fileName,
      selectedSheet,
      JSON.stringify(headers),
      JSON.stringify(allSheetsData),
      EXCEL_IMPORT_STATUS.STAGED,
      firstRows.length,
    ],
  );

  return {
    importBatchId: Number(res.insertId),
    fileName,
    sheets,
    selectedSheet,
    headers,
    sampleRows: firstRows.slice(0, 5),
    totalRows: firstRows.length,
  };
}

interface StudentLookupRow extends RowDataPacket {
  student_id: number;
  roll_number: string;
  email: string;
  batch_name: string | null;
  department_code: string;
}

export async function previewStudyPlanExcel(
  _actor: RequestUser,
  importBatchId: number,
  body: {
    sheetName: string;
    columnMapping: {
      rollNumber?: string;
      email?: string;
      batchName?: string;
      departmentCode?: string;
      academicDay: string;
      scheduledDate?: string;
      subjectName: string;
      topicName: string;
      taskTitle?: string;
      taskDescription?: string;
      durationMinutes?: string;
    };
  },
  rawQuery: unknown,
): Promise<StudyPlanPreviewResponse> {
  const pool = getPool();
  const batchRows = await queryRows<RowDataPacket>(
    pool,
    'SELECT * FROM study_plan_import_batches WHERE id = ? LIMIT 1',
    [importBatchId],
  );
  const staged = batchRows[0];
  if (!staged) {
    throw new NotFoundError('Staged study plan batch not found');
  }
  if (staged.status === EXCEL_IMPORT_STATUS.COMMITTED) {
    throw new ConflictError('This study plan import has already been committed');
  }

  const allSheets = JSON.parse(String(staged.raw_rows_json || '{}')) as Record<
    string,
    Array<Record<string, string>>
  >;
  const sheetRows = allSheets[body.sheetName];
  if (!sheetRows) {
    throw new ValidationError(`Sheet "${body.sheetName}" was not found`);
  }

  const activeStudents = await queryRows<StudentLookupRow>(
    pool,
    `SELECT s.id AS student_id, s.roll_number, LOWER(u.email) AS email,
            b.name AS batch_name, d.code AS department_code
     FROM students s
     INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
     INNER JOIN departments d ON d.id = s.department_id
     LEFT JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
     LEFT JOIN batches b ON b.id = sba.batch_id AND b.deleted_at IS NULL
     WHERE s.deleted_at IS NULL`,
  );

  const byRoll = new Map<string, number>();
  const byEmail = new Map<string, number>();
  const byBatch = new Map<string, number[]>();
  const byDept = new Map<string, number[]>();

  for (const s of activeStudents) {
    const sId = Number(s.student_id);
    byRoll.set(s.roll_number.trim(), sId);
    byEmail.set(s.email.trim().toLowerCase(), sId);
    if (s.batch_name) {
      const key = s.batch_name.trim().toLowerCase();
      const arr = byBatch.get(key) ?? [];
      arr.push(sId);
      byBatch.set(key, arr);
    }
    const dKey = s.department_code.trim().toUpperCase();
    const dArr = byDept.get(dKey) ?? [];
    dArr.push(sId);
    byDept.set(dKey, dArr);
  }

  const analyzedRows: Array<{
    sheetRowNumber: number;
    targetIdentifier: string;
    matchScope: StudyPlanMatchScope;
    academicDayNumber: number;
    scheduledDate: string | null;
    subjectName: string;
    topicName: string;
    taskTitle: string;
    taskDescription: string | null;
    durationMinutes: number;
    matchedStudentIds: number[];
    errors: string[];
  }> = [];

  const uniqueStudentsSet = new Set<number>();
  let matchedRows = 0;
  let unmatchedRows = 0;
  let invalidRows = 0;
  let totalTasksToAllocate = 0;

  sheetRows.forEach((raw, idx) => {
    const sheetRowNumber = idx + 2;
    const rollVal = body.columnMapping.rollNumber ? normalizeCell(raw[body.columnMapping.rollNumber]) : '';
    const emailVal = body.columnMapping.email
      ? normalizeCell(raw[body.columnMapping.email]).toLowerCase()
      : '';
    const batchVal = body.columnMapping.batchName
      ? normalizeCell(raw[body.columnMapping.batchName])
      : '';
    const deptVal = body.columnMapping.departmentCode
      ? normalizeCell(raw[body.columnMapping.departmentCode])
      : '';

    const academicDayNumber = parseAcademicDay(
      normalizeCell(raw[body.columnMapping.academicDay]),
      idx + 1,
    );
    const scheduledDate = body.columnMapping.scheduledDate
      ? parseOptionalDate(normalizeCell(raw[body.columnMapping.scheduledDate]))
      : null;
    const subjectName = normalizeCell(raw[body.columnMapping.subjectName]);
    const topicName = normalizeCell(raw[body.columnMapping.topicName]);
    const rawTitle = body.columnMapping.taskTitle
      ? normalizeCell(raw[body.columnMapping.taskTitle])
      : '';
    const taskTitle = rawTitle || (topicName ? `${subjectName}: ${topicName}` : subjectName);
    const taskDescription = body.columnMapping.taskDescription
      ? normalizeCell(raw[body.columnMapping.taskDescription]) || null
      : null;
    const durRaw = body.columnMapping.durationMinutes
      ? Number(normalizeCell(raw[body.columnMapping.durationMinutes]))
      : 60;
    const durationMinutes = Number.isFinite(durRaw) && durRaw >= 5 && durRaw <= 480 ? Math.round(durRaw) : 60;

    const errors: string[] = [];
    if (!academicDayNumber) errors.push('Invalid academic day number');
    if (!subjectName) errors.push('Subject is required');
    if (!topicName) errors.push('Topic is required');

    let matchScope: StudyPlanMatchScope = STUDY_PLAN_MATCH_SCOPE.UNMATCHED;
    let matchedStudentIds: number[] = [];
    let targetIdentifier = rollVal || emailVal || batchVal || deptVal || '—';

    if (errors.length > 0) {
      matchScope = STUDY_PLAN_MATCH_SCOPE.INVALID;
      invalidRows++;
    } else if (rollVal && byRoll.has(rollVal)) {
      matchScope = STUDY_PLAN_MATCH_SCOPE.STUDENT_ROLL;
      matchedStudentIds = [byRoll.get(rollVal)!];
      targetIdentifier = rollVal;
    } else if (emailVal && byEmail.has(emailVal)) {
      matchScope = STUDY_PLAN_MATCH_SCOPE.STUDENT_EMAIL;
      matchedStudentIds = [byEmail.get(emailVal)!];
      targetIdentifier = emailVal;
    } else if (batchVal && byBatch.has(batchVal.toLowerCase())) {
      matchScope = STUDY_PLAN_MATCH_SCOPE.BATCH;
      matchedStudentIds = byBatch.get(batchVal.toLowerCase())!;
      targetIdentifier = batchVal;
    } else if (deptVal && byDept.has(deptVal.toUpperCase())) {
      matchScope = STUDY_PLAN_MATCH_SCOPE.DEPARTMENT;
      matchedStudentIds = byDept.get(deptVal.toUpperCase())!;
      targetIdentifier = deptVal.toUpperCase();
    } else {
      matchScope = STUDY_PLAN_MATCH_SCOPE.UNMATCHED;
      errors.push(`No active student, batch, or department matched "${targetIdentifier}"`);
      unmatchedRows++;
    }

    if (matchedStudentIds.length > 0) {
      matchedRows++;
      totalTasksToAllocate += matchedStudentIds.length;
      for (const sid of matchedStudentIds) uniqueStudentsSet.add(sid);
    }

    analyzedRows.push({
      sheetRowNumber,
      targetIdentifier,
      matchScope,
      academicDayNumber: academicDayNumber ?? 1,
      scheduledDate,
      subjectName,
      topicName,
      taskTitle,
      taskDescription,
      durationMinutes,
      matchedStudentIds,
      errors,
    });
  });

  await withTransaction(async (conn) => {
    await executeStatement(conn, 'DELETE FROM study_plan_import_rows WHERE import_batch_id = ?', [
      importBatchId,
    ]);

    for (const r of analyzedRows) {
      await executeStatement(
        conn,
        `INSERT INTO study_plan_import_rows
          (import_batch_id, sheet_row_number, target_identifier, match_scope, academic_day_number,
           scheduled_date, subject_name, topic_name, task_title, task_description, duration_minutes,
           matched_student_count, matched_student_ids_json, errors_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          importBatchId,
          r.sheetRowNumber,
          r.targetIdentifier,
          r.matchScope,
          r.academicDayNumber,
          r.scheduledDate,
          r.subjectName,
          r.topicName,
          r.taskTitle,
          r.taskDescription,
          r.durationMinutes,
          r.matchedStudentIds.length,
          JSON.stringify(r.matchedStudentIds),
          JSON.stringify(r.errors),
        ],
      );
    }

    await executeStatement(
      conn,
      `UPDATE study_plan_import_batches
       SET selected_sheet = ?, status = ?, total_rows = ?, matched_students_count = ?, allocated_tasks_count = ?
       WHERE id = ?`,
      [
        body.sheetName,
        EXCEL_IMPORT_STATUS.VALIDATED,
        analyzedRows.length,
        uniqueStudentsSet.size,
        totalTasksToAllocate,
        importBatchId,
      ],
    );
  });

  const paginationParams = parsePaginationParams(
    rawQuery,
    { rowNumber: 'sheet_row_number' },
    'rowNumber',
  );
  const pagedRows = await queryRows<RowDataPacket>(
    pool,
    `SELECT id, sheet_row_number, target_identifier, match_scope, academic_day_number, scheduled_date,
            subject_name, topic_name, task_title, duration_minutes, matched_student_count, errors_json
     FROM study_plan_import_rows
     WHERE import_batch_id = ?
     ORDER BY sheet_row_number ASC, id ASC
     LIMIT ? OFFSET ?`,
    [importBatchId, paginationParams.limit, paginationParams.offset],
  );

  const rowsDto: StudyPlanPreviewRowDto[] = pagedRows.map((r) => ({
    id: Number(r.id),
    rowNumber: Number(r.sheet_row_number),
    targetIdentifier: String(r.target_identifier),
    matchScope: r.match_scope as StudyPlanMatchScope,
    academicDayNumber: Number(r.academic_day_number),
    scheduledDate: r.scheduled_date
      ? new Date(r.scheduled_date as Date).toISOString().slice(0, 10)
      : null,
    subjectName: String(r.subject_name),
    topicName: String(r.topic_name),
    taskTitle: String(r.task_title),
    durationMinutes: Number(r.duration_minutes),
    matchedStudentCount: Number(r.matched_student_count),
    errors:
      typeof r.errors_json === 'string'
        ? (JSON.parse(r.errors_json) as string[])
        : (r.errors_json as string[]),
  }));

  return {
    importBatchId,
    status: EXCEL_IMPORT_STATUS.VALIDATED,
    summary: {
      totalRows: analyzedRows.length,
      matchedRows,
      unmatchedRows,
      invalidRows,
      uniqueStudentsMatched: uniqueStudentsSet.size,
      totalTasksToAllocate,
    },
    rows: rowsDto,
    pagination: buildPaginationMeta(
      paginationParams.page,
      paginationParams.limit,
      analyzedRows.length,
    ),
  };
}

export async function commitStudyPlanExcel(
  actor: RequestUser,
  importBatchId: number,
  ipAddress: string | null,
): Promise<StudyPlanCommitResponse> {
  return withTransaction(async (conn) => {
    const batchRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM study_plan_import_batches WHERE id = ? FOR UPDATE',
      [importBatchId],
    );
    const staged = batchRows[0];
    if (!staged) {
      throw new NotFoundError('Staged study plan batch not found');
    }
    if (staged.status === EXCEL_IMPORT_STATUS.COMMITTED) {
      throw new ConflictError('Study plan import has already been committed');
    }
    if (staged.status !== EXCEL_IMPORT_STATUS.VALIDATED) {
      throw new ValidationError('Analyze and preview the Excel timetable before committing');
    }

    const rowData = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM study_plan_import_rows WHERE import_batch_id = ? AND matched_student_count > 0',
      [importBatchId],
    );

    const affectedStudentIds = new Set<number>();
    let allocatedTasksCount = 0;

    for (const r of rowData) {
      const studentIds =
        typeof r.matched_student_ids_json === 'string'
          ? (JSON.parse(r.matched_student_ids_json) as number[])
          : (r.matched_student_ids_json as number[]);

      for (const studentId of studentIds) {
        await executeStatement(
          conn,
          `INSERT INTO student_study_plans
            (student_id, import_batch_id, academic_day_number, scheduled_date, subject_name, topic_name, task_title, task_description, duration_minutes, status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
           ON DUPLICATE KEY UPDATE
             import_batch_id = VALUES(import_batch_id),
             scheduled_date = VALUES(scheduled_date),
             subject_name = VALUES(subject_name),
             task_title = VALUES(task_title),
             task_description = VALUES(task_description),
             duration_minutes = VALUES(duration_minutes),
             version = version + 1`,
          [
            studentId,
            importBatchId,
            r.academic_day_number,
            r.scheduled_date ?? null,
            r.subject_name,
            r.topic_name,
            r.task_title,
            r.task_description ?? null,
            r.duration_minutes,
          ],
        );
        affectedStudentIds.add(studentId);
        allocatedTasksCount++;
      }
    }

    let notifiedStudentsCount = 0;
    if (affectedStudentIds.size > 0) {
      const notifRes = await executeStatement(
        conn,
        'INSERT INTO notifications (batch_id, title, message, category, created_by_id) VALUES (NULL, ?, ?, ?, ?)',
        [
          'Personalized Study Plan Allocated',
          'Your day-wise personalized study timetable has been updated from the uploaded schedule.',
          'STUDY_PLAN',
          actor.id,
        ],
      );
      const notificationId = Number(notifRes.insertId);
      const sIds = Array.from(affectedStudentIds);
      const placeholders = sIds.map(() => '?').join(',');
      const userRows = await queryRows<RowDataPacket & { user_id: number }>(
        conn,
        `SELECT user_id FROM students WHERE id IN (${placeholders}) AND deleted_at IS NULL`,
        sIds,
      );
      for (const u of userRows) {
        await executeStatement(
          conn,
          'INSERT IGNORE INTO notification_recipients (notification_id, user_id) VALUES (?, ?)',
          [notificationId, u.user_id],
        );
        notifiedStudentsCount++;
      }
    }

    await executeStatement(
      conn,
      `UPDATE study_plan_import_batches
       SET status = 'COMMITTED', matched_students_count = ?, allocated_tasks_count = ?, committed_at = NOW()
       WHERE id = ?`,
      [affectedStudentIds.size, allocatedTasksCount, importBatchId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'STUDY_PLAN_EXCEL_ALLOCATED',
      entityType: 'STUDY_PLAN_IMPORT',
      entityId: importBatchId,
      details: {
        matchedStudentsCount: affectedStudentIds.size,
        allocatedTasksCount,
      },
      ipAddress,
    });

    return {
      importBatchId,
      status: EXCEL_IMPORT_STATUS.COMMITTED,
      matchedStudentsCount: affectedStudentIds.size,
      allocatedTasksCount,
      notifiedStudentsCount,
    };
  });
}

export async function getStudentRoadmapControl(
  executor: Parameters<typeof queryRows>[0],
  studentId: number,
): Promise<{
  currentAcademicDay: number;
  allowFutureTasks: boolean;
  scheduleApprovalStatus: string;
  batchId: number | null;
  timezone: string;
  todayDateStr: string;
  isSaturday: boolean;
  isSunday: boolean;
}> {
  const rows = await queryRows<
    RowDataPacket & {
      batch_id: number;
      timezone: string | null;
      current_academic_day: number;
      allow_future_tasks: number;
      schedule_approval_status: string;
    }
  >(
    executor,
    `SELECT b.id AS batch_id, b.timezone, b.current_academic_day, b.allow_future_tasks, b.schedule_approval_status
     FROM student_batch_assignments sba
     INNER JOIN batches b ON b.id = sba.batch_id AND b.deleted_at IS NULL
     WHERE sba.student_id = ? AND sba.is_current = 1
     LIMIT 1`,
    [studentId],
  );
  const row = rows[0];
  const timezone = row?.timezone?.trim() || 'Asia/Kolkata';
  const nowTz = getNowInTimezone(timezone);
  const batchId = row?.batch_id ? Number(row.batch_id) : null;

  let currentAcademicDay = Number(row?.current_academic_day ?? 1);
  if (batchId) {
    const hasCalRows = await queryRows<RowDataPacket & { cnt: number }>(
      executor,
      'SELECT COUNT(*) AS cnt FROM batch_academic_calendar WHERE batch_id = ?',
      [batchId],
    );
    if (Number(hasCalRows[0]?.cnt ?? 0) > 0) {
      const calRows = await queryRows<RowDataPacket & { academic_day_number: number }>(
        executor,
        `SELECT academic_day_number
         FROM batch_academic_calendar
         WHERE batch_id = ? AND calendar_date <= ? AND academic_day_number IS NOT NULL
         ORDER BY calendar_date DESC
         LIMIT 1`,
        [batchId, nowTz.dateStr],
      );
      // Automatically tracks exact calendar day in batch timezone at midnight rollover (0 if before startDate)
      currentAcademicDay = calRows[0] ? Number(calRows[0].academic_day_number) : 0;
    }
  }

  return {
    currentAcademicDay,
    allowFutureTasks: Boolean(row?.allow_future_tasks),
    scheduleApprovalStatus: String(row?.schedule_approval_status ?? 'NONE'),
    batchId,
    timezone,
    todayDateStr: nowTz.dateStr,
    isSaturday: nowTz.isSaturday,
    isSunday: nowTz.isSunday,
  };
}

export async function listStudentStudyPlan(studentId: number, rawQuery: unknown) {
  const params = parsePaginationParams(
    rawQuery,
    {
      academicDay: 'ssp.academic_day_number',
      scheduledDate: 'ssp.scheduled_date',
      status: 'ssp.status',
      id: 'ssp.id',
    },
    'academicDay',
  );
  // Default ascending by academic day when sortOrder wasn't explicitly reversed
  const orderDir =
    (rawQuery as { sortOrder?: string })?.sortOrder === 'DESC' ? 'DESC' : 'ASC';

  const pool = getPool();
  const control = await getStudentRoadmapControl(pool, studentId);

  const hiddenCountRows = !control.allowFutureTasks
    ? await queryRows<RowDataPacket & { total: number }>(
        pool,
        'SELECT COUNT(*) AS total FROM student_study_plans WHERE student_id = ? AND academic_day_number > ?',
        [studentId, control.currentAcademicDay],
      )
    : [];
  const hiddenFutureTasksCount = Number(hiddenCountRows[0]?.total ?? 0);

  const conditions = ['ssp.student_id = ?'];
  const values: unknown[] = [studentId];

  if (control.batchId) {
    const regElectives = await getStudentRegisteredElectiveCodes(pool, control.batchId, studentId);
    const electiveList = ['23SH01E', '23SH02E', '23SH03E', '23SH06E'];
    const unregistered = electiveList.filter((code) => !regElectives.has(code));
    if (unregistered.length > 0) {
      const ph = unregistered.map(() => '?').join(',');
      conditions.push(`(ssp.course_code IS NULL OR ssp.course_code NOT IN (${ph}))`);
      values.push(...unregistered);
    }
  }

  // Unapproved master-timetable schedules stay hidden from students until approved & published
  if (!['NONE', 'APPROVED', 'PUBLISHED'].includes(control.scheduleApprovalStatus)) {
    conditions.push('ssp.master_import_id IS NULL');
  }

  if (!control.allowFutureTasks) {
    conditions.push('ssp.academic_day_number <= ?');
    values.push(control.currentAcademicDay);
    conditions.push('(ssp.scheduled_date IS NULL OR ssp.scheduled_date <= ?)');
    values.push(control.todayDateStr);
  }
  if (params.status) {
    conditions.push('ssp.status = ?');
    values.push(params.status);
  }
  if (params.search) {
    conditions.push('(ssp.subject_name LIKE ? OR ssp.topic_name LIKE ? OR ssp.task_title LIKE ?)');
    const like = escapeLikePattern(params.search);
    values.push(like, like, like);
  }

  const where = conditions.join(' AND ');
  const countRows = await queryRows<RowDataPacket & { total: number }>(
    pool,
    `SELECT COUNT(*) AS total FROM student_study_plans ssp WHERE ${where}`,
    values,
  );
  const totalRecords = Number(countRows[0]?.total ?? 0);

  const rows = await queryRows<RowDataPacket>(
    pool,
    `SELECT ssp.* FROM student_study_plans ssp
     WHERE ${where}
     ORDER BY ${params.sortColumn} ${orderDir}, ssp.id ASC
     LIMIT ? OFFSET ?`,
    [...values, params.limit, params.offset],
  );

  const data: PersonalizedStudyTaskDto[] = rows.map((r) => ({
    id: Number(r.id),
    studentId: Number(r.student_id),
    departmentId: r.department_id ? Number(r.department_id) : null,
    courseId: r.course_id ? Number(r.course_id) : null,
    courseCode: r.course_code ? String(r.course_code) : null,
    academicDayNumber: Number(r.academic_day_number),
    scheduledDate: r.scheduled_date
      ? new Date(r.scheduled_date as Date).toISOString().slice(0, 10)
      : null,
    subjectName: String(r.subject_name),
    topicName: String(r.topic_name),
    taskTitle: String(r.task_title),
    taskDescription: r.task_description ? String(r.task_description) : null,
    onlineCourses: r.online_courses ? String(r.online_courses) : null,
    practiceResources: r.practice_resources ? String(r.practice_resources) : null,
    companyProblems: r.company_problems ? String(r.company_problems) : null,
    assessmentDetails: r.assessment_details ? String(r.assessment_details) : null,
    durationMinutes: Number(r.duration_minutes),
    status: r.status as StudyTaskStatus,
    completedAt: r.completed_at ? new Date(r.completed_at as Date).toISOString() : null,
    isFutureDay: Number(r.academic_day_number) > control.currentAcademicDay,
    version: Number(r.version),
  }));

  return {
    data,
    pagination: buildPaginationMeta(params.page, params.limit, totalRecords),
    meta: {
      currentAcademicDay: control.currentAcademicDay,
      allowFutureTasks: control.allowFutureTasks,
      hiddenFutureTasksCount,
    },
  };
}

export async function updateStudentStudyTaskStatus(
  user: RequestUser,
  taskId: number,
  status: StudyTaskStatus,
  version: number,
) {
  if (!user.studentId) {
    throw new ForbiddenError('Student profile required');
  }

  return withTransaction(async (conn) => {
    const existingRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM student_study_plans WHERE id = ? FOR UPDATE',
      [taskId],
    );
    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundError('Study task not found');
    }
    if (Number(existing.student_id) !== user.studentId) {
      throw new ForbiddenError('You cannot modify another student’s study plan');
    }

    const control = await getStudentRoadmapControl(conn, user.studentId);
    if (!control.allowFutureTasks && Number(existing.academic_day_number) > control.currentAcademicDay) {
      throw new ForbiddenError('Future day tasks are locked by Administrator');
    }

    const res = await executeStatement(
      conn,
      `UPDATE student_study_plans
       SET status = ?, completed_at = ?, version = version + 1
       WHERE id = ? AND student_id = ? AND version = ?`,
      [
        status,
        status === STUDY_TASK_STATUS.COMPLETED ? new Date() : null,
        taskId,
        user.studentId,
        version,
      ],
    );
    if (res.affectedRows === 0) {
      throw new VersionConflictError('Study task was modified concurrently');
    }

    const streak =
      status === STUDY_TASK_STATUS.COMPLETED
        ? await updateStreakInTx(conn, user.studentId)
        : undefined;

    const updatedRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM student_study_plans WHERE id = ?',
      [taskId],
    );
    const r = updatedRows[0]!;
    const task: PersonalizedStudyTaskDto = {
      id: Number(r.id),
      studentId: Number(r.student_id),
      departmentId: r.department_id ? Number(r.department_id) : null,
      courseId: r.course_id ? Number(r.course_id) : null,
      courseCode: r.course_code ? String(r.course_code) : null,
      academicDayNumber: Number(r.academic_day_number),
      scheduledDate: r.scheduled_date
        ? new Date(r.scheduled_date as Date).toISOString().slice(0, 10)
        : null,
      subjectName: String(r.subject_name),
      topicName: String(r.topic_name),
      taskTitle: String(r.task_title),
      taskDescription: r.task_description ? String(r.task_description) : null,
      onlineCourses: r.online_courses ? String(r.online_courses) : null,
      practiceResources: r.practice_resources ? String(r.practice_resources) : null,
      companyProblems: r.company_problems ? String(r.company_problems) : null,
      assessmentDetails: r.assessment_details ? String(r.assessment_details) : null,
      durationMinutes: Number(r.duration_minutes),
      status: r.status as StudyTaskStatus,
      completedAt: r.completed_at ? new Date(r.completed_at as Date).toISOString() : null,
      version: Number(r.version),
    };

    return { task, streak };
  });
}

export function generateSecureInitialPassword(rollNumber: string): string {
  const token = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `Nec@${rollNumber}-${token}`;
}
