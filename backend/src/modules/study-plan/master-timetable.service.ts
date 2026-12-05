import { RowDataPacket } from 'mysql2/promise';
import { EXCEL_IMPORT_STATUS } from '@nec-elite/constants';
import type {
  MasterTimetableCommitResponse,
  MasterTimetableCoursePreviewDto,
  MasterTimetableDepartmentSummaryDto,
  MasterTimetablePreviewResponse,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { RequestUser } from '../../middleware/auth';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import {
  normalizeDeptToken,
  parseMasterTimetableWorkbook,
  type ParsedMasterWorkbook,
} from './master-timetable.parser';

interface DepartmentDbRow extends RowDataPacket {
  id: number;
  code: string;
  name: string;
}

interface ActiveStudentRow extends RowDataPacket {
  student_id: number;
  user_id: number;
  department_id: number;
}

function buildDeptLookup(dbDepartments: DepartmentDbRow[]) {
  const byNormalized = new Map<string, DepartmentDbRow>();
  // Pass 1: exact and normalized department codes take highest priority
  for (const d of dbDepartments) {
    byNormalized.set(d.code.trim().toUpperCase(), d);
    const normCode = normalizeDeptToken(d.code);
    if (normCode && !byNormalized.has(normCode)) {
      byNormalized.set(normCode, d);
    }
  }
  // Pass 2: fallback to normalized department names only if not already mapped by code
  for (const d of dbDepartments) {
    const normName = normalizeDeptToken(d.name);
    if (normName && !byNormalized.has(normName)) {
      byNormalized.set(normName, d);
    }
  }
  return byNormalized;
}

async function computeAllocationAnalysis(parsed: ParsedMasterWorkbook, batchId: number | null) {
  const pool = getPool();
  let batchName: string | null = null;
  let dbDepartments: DepartmentDbRow[];

  if (batchId) {
    const batchRows = await queryRows<
      RowDataPacket & { id: number; name: string; department_id: number | null }
    >(
      pool,
      'SELECT id, name, department_id FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
      [batchId],
    );
    const targetBatch = batchRows[0];
    if (!targetBatch) {
      throw new NotFoundError('Target batch not found');
    }
    batchName = targetBatch.name;

    const linkedDepts = await queryRows<DepartmentDbRow>(
      pool,
      `SELECT d.id, d.code, d.name
       FROM departments d
       WHERE d.deleted_at IS NULL
         AND (
           d.id = ?
           OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id)
         )`,
      [targetBatch.department_id ?? 0, batchId],
    );
    dbDepartments = linkedDepts.length > 0
      ? linkedDepts
      : await queryRows<DepartmentDbRow>(pool, 'SELECT id, code, name FROM departments WHERE deleted_at IS NULL');
  } else {
    dbDepartments = await queryRows<DepartmentDbRow>(
      pool,
      'SELECT id, code, name FROM departments WHERE deleted_at IS NULL',
    );
  }
  const deptLookup = buildDeptLookup(dbDepartments);

  const activeStudents = batchId
    ? await queryRows<ActiveStudentRow>(
        pool,
        `SELECT s.id AS student_id, s.user_id, s.department_id
         FROM students s
         INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
         INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
         WHERE s.deleted_at IS NULL AND sba.batch_id = ?`,
        [batchId],
      )
    : await queryRows<ActiveStudentRow>(
        pool,
        `SELECT s.id AS student_id, s.user_id, s.department_id
         FROM students s
         INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
         WHERE s.deleted_at IS NULL`,
      );

  const studentsByDeptId = new Map<number, ActiveStudentRow[]>();
  for (const s of activeStudents) {
    const list = studentsByDeptId.get(Number(s.department_id)) ?? [];
    list.push(s);
    studentsByDeptId.set(Number(s.department_id), list);
  }

  const extraErrors: string[] = [...parsed.validationErrors];
  const deptCodes = Array.from(
    new Set([
      ...parsed.applicableDepartments,
      ...parsed.courses.flatMap((c) => c.applicableDepartments),
    ]),
  );

  for (const code of deptCodes) {
    if (!deptLookup.get(code)) {
      extraErrors.push(
        batchName
          ? `Department "${code}" referenced in workbook is not linked to Batch "${batchName}".`
          : `Department "${code}" referenced in workbook does not exist in Departments table.`,
      );
    }
  }

  const dayTopicsCountByCourse = new Map<string, number>();
  for (const dr of parsed.dayRows) {
    dayTopicsCountByCourse.set(
      dr.resolvedCourseKey,
      (dayTopicsCountByCourse.get(dr.resolvedCourseKey) ?? 0) + 1,
    );
  }

  const departmentBreakdown: MasterTimetableDepartmentSummaryDto[] = deptCodes.map((code) => {
    const dept = deptLookup.get(code) ?? null;
    const deptStudents = dept ? studentsByDeptId.get(Number(dept.id)) ?? [] : [];
    const deptCourses = parsed.courses.filter((c) => c.applicableDepartments.includes(code));
    const deptDayEntries = parsed.dayRows.filter((d) => d.applicableDepartments.includes(code));

    // Add daily recurring course days (e.g., 23GN04C Aptitude Excellence across Days 1-89)
    const recurringDaysCount = deptCourses
      .filter((c) => c.isDailyRecurring && c.dailyStartDay && c.dailyEndDay)
      .reduce((sum, c) => sum + (c.dailyEndDay! - c.dailyStartDay! + 1), 0);

    const totalEntriesForDept = deptDayEntries.length + recurringDaysCount;
    return {
      departmentCode: code,
      departmentId: dept ? Number(dept.id) : null,
      departmentName: dept ? dept.name : null,
      eligibleStudentsCount: deptStudents.length,
      coursesCount: deptCourses.length,
      dayEntriesCount: totalEntriesForDept,
      tasksToAllocateCount: totalEntriesForDept * deptStudents.length,
    };
  });

  const coursesPreview: MasterTimetableCoursePreviewDto[] = parsed.courses.map((c) => ({
    courseName: c.courseName,
    codes: c.codes,
    departmentScope: c.departmentScope,
    applicableDepartments: c.applicableDepartments,
    daysLabel: c.daysLabel,
    durationLabel: c.durationLabel,
    isDailyRecurring: c.isDailyRecurring,
    dayTopicsCount:
      c.isDailyRecurring && c.dailyStartDay && c.dailyEndDay
        ? c.dailyEndDay - c.dailyStartDay + 1
        : dayTopicsCountByCourse.get(c.canonicalKey) ?? 0,
  }));

  const matchedStudentsCount = departmentBreakdown.reduce(
    (sum, d) => sum + d.eligibleStudentsCount,
    0,
  );
  const totalTasksToAllocate = departmentBreakdown.reduce(
    (sum, d) => sum + d.tasksToAllocateCount,
    0,
  );

  return {
    batchName,
    validationErrors: extraErrors,
    departmentBreakdown,
    coursesPreview,
    matchedStudentsCount,
    totalTasksToAllocate,
  };
}

export async function analyzeMasterTimetableUpload(
  actor: RequestUser,
  fileName: string,
  buffer: Buffer,
  batchId: number | null = null,
): Promise<MasterTimetablePreviewResponse> {
  const parsed = parseMasterTimetableWorkbook(buffer);
  const analysis = await computeAllocationAnalysis(parsed, batchId);

  const status =
    analysis.validationErrors.length === 0
      ? EXCEL_IMPORT_STATUS.VALIDATED
      : EXCEL_IMPORT_STATUS.FAILED;

  const pool = getPool();
  const res = await executeStatement(
    pool,
    `INSERT INTO master_timetable_imports
      (uploaded_by_id, batch_id, file_name, workbook_title, sheets_json, parsed_payload_json, validation_errors_json, status, courses_count, day_entries_count, matched_students_count, allocated_tasks_count)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      actor.id,
      batchId,
      fileName,
      parsed.workbookTitle,
      JSON.stringify(parsed.sheets),
      JSON.stringify(parsed),
      JSON.stringify(analysis.validationErrors),
      status,
      parsed.courses.length,
      parsed.dayRows.length,
      analysis.matchedStudentsCount,
      analysis.totalTasksToAllocate,
    ],
  );

  return {
    importId: Number(res.insertId),
    batchId,
    batchName: analysis.batchName,
    fileName,
    workbookTitle: parsed.workbookTitle,
    status,
    sheets: parsed.sheets,
    coursesCount: parsed.courses.length,
    dayEntriesCount: parsed.dayRows.length,
    totalTasksToAllocate: analysis.totalTasksToAllocate,
    matchedStudentsCount: analysis.matchedStudentsCount,
    validationErrors: analysis.validationErrors,
    departmentBreakdown: analysis.departmentBreakdown,
    courses: analysis.coursesPreview,
  };
}

export async function commitMasterTimetableImport(
  actor: RequestUser,
  importId: number,
  ipAddress: string | null,
): Promise<MasterTimetableCommitResponse> {
  return withTransaction(async (conn) => {
    const importRows = await queryRows<RowDataPacket>(
      conn,
      'SELECT * FROM master_timetable_imports WHERE id = ? FOR UPDATE',
      [importId],
    );
    const staged = importRows[0];
    if (!staged) {
      throw new NotFoundError('Master timetable import record not found');
    }
    if (staged.status === EXCEL_IMPORT_STATUS.COMMITTED) {
      throw new ConflictError('This master timetable import has already been committed');
    }

    const batchId = staged.batch_id ? Number(staged.batch_id) : null;
    let batchName: string | null = null;
    const parsed = JSON.parse(String(staged.parsed_payload_json)) as ParsedMasterWorkbook;
    let dbDepartments: DepartmentDbRow[];

    if (batchId) {
      const bRows = await queryRows<
        RowDataPacket & { id: number; name: string; department_id: number | null }
      >(
        conn,
        'SELECT id, name, department_id FROM batches WHERE id = ? AND deleted_at IS NULL FOR SHARE',
        [batchId],
      );
      const targetBatch = bRows[0];
      if (!targetBatch) {
        throw new NotFoundError('Target batch no longer exists');
      }
      batchName = targetBatch.name;
      const linkedDepts = await queryRows<DepartmentDbRow>(
        conn,
        `SELECT d.id, d.code, d.name
         FROM departments d
         WHERE d.deleted_at IS NULL
           AND (
             d.id = ?
             OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id)
           )
         FOR SHARE`,
        [targetBatch.department_id ?? 0, batchId],
      );
      dbDepartments =
        linkedDepts.length > 0
          ? linkedDepts
          : await queryRows<DepartmentDbRow>(
              conn,
              'SELECT id, code, name FROM departments WHERE deleted_at IS NULL FOR SHARE',
            );
    } else {
      dbDepartments = await queryRows<DepartmentDbRow>(
        conn,
        'SELECT id, code, name FROM departments WHERE deleted_at IS NULL FOR SHARE',
      );
    }
    const deptLookup = buildDeptLookup(dbDepartments);

    // Re-validate department mappings inside transaction to enforce ACID consistency
    const missingDepts: string[] = [];
    const requiredDeptCodes = Array.from(
      new Set([
        ...parsed.applicableDepartments,
        ...parsed.courses.flatMap((c) => c.applicableDepartments),
      ]),
    );
    for (const code of requiredDeptCodes) {
      if (!deptLookup.get(code)) {
        missingDepts.push(code);
      }
    }
    if (parsed.validationErrors.length > 0 || missingDepts.length > 0) {
      const errs = [
        ...parsed.validationErrors,
        ...missingDepts.map((c) => `Missing department in DB: ${c}`),
      ];
      throw new ValidationError(`Cannot commit master timetable: ${errs.join('; ')}`);
    }

    // 1. Upsert all courses, aliases, and department applicability mappings (scoped by batchId)
    const courseIdByKey = new Map<string, number>();
    const courseMetaByKey = new Map<string, (typeof parsed.courses)[number]>();
    let coursesUpserted = 0;

    for (const c of parsed.courses) {
      await executeStatement(
        conn,
        `INSERT INTO curriculum_courses
          (batch_id, canonical_key, primary_code, course_name, department_scope, days_label, duration_label,
           is_daily_recurring, daily_start_day, daily_end_day, online_courses, practice_resources,
           company_problems, assessment_details, last_import_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           primary_code = VALUES(primary_code),
           course_name = VALUES(course_name),
           days_label = VALUES(days_label),
           duration_label = VALUES(duration_label),
           is_daily_recurring = VALUES(is_daily_recurring),
           daily_start_day = VALUES(daily_start_day),
           daily_end_day = VALUES(daily_end_day),
           online_courses = VALUES(online_courses),
           practice_resources = VALUES(practice_resources),
           company_problems = VALUES(company_problems),
           assessment_details = VALUES(assessment_details),
           last_import_id = VALUES(last_import_id)`,
        [
          batchId,
          c.canonicalKey,
          c.primaryCode,
          c.courseName,
          c.departmentScope,
          c.daysLabel,
          c.durationLabel,
          c.isDailyRecurring ? 1 : 0,
          c.dailyStartDay,
          c.dailyEndDay,
          c.onlineCourses,
          c.practiceResources,
          c.companyProblems,
          c.assessmentDetails,
          importId,
        ],
      );

      const idRows = await queryRows<RowDataPacket & { id: number }>(
        conn,
        'SELECT id FROM curriculum_courses WHERE batch_scope_key = IFNULL(?, 0) AND canonical_key = ? AND department_scope = ? LIMIT 1',
        [batchId, c.canonicalKey, c.departmentScope],
      );
      const courseId = Number(idRows[0]!.id);
      courseIdByKey.set(c.canonicalKey, courseId);
      courseMetaByKey.set(c.canonicalKey, c);
      coursesUpserted++;

      for (const aliasCode of c.codes) {
        await executeStatement(
          conn,
          'INSERT IGNORE INTO curriculum_course_aliases (course_id, course_code) VALUES (?, ?)',
          [courseId, aliasCode],
        );
      }

      for (const deptCode of c.applicableDepartments) {
        const dept = deptLookup.get(deptCode)!;
        await executeStatement(
          conn,
          'INSERT IGNORE INTO curriculum_course_departments (course_id, department_id) VALUES (?, ?)',
          [courseId, dept.id],
        );
      }
    }

    // 2. Upsert day-wise curriculum schedule rows
    let dayEntriesUpserted = 0;
    for (const d of parsed.dayRows) {
      const courseId = courseIdByKey.get(d.resolvedCourseKey);
      if (!courseId) {
        throw new ValidationError(`Unresolved course key "${d.resolvedCourseKey}" on Day ${d.academicDayNumber}`);
      }
      await executeStatement(
        conn,
        `INSERT INTO curriculum_day_schedules
          (batch_id, course_id, department_scope, academic_day_number, course_label, topic_and_activity, import_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           course_label = VALUES(course_label),
           topic_and_activity = VALUES(topic_and_activity),
           import_id = VALUES(import_id)`,
        [batchId, courseId, d.departmentScope, d.academicDayNumber, d.rawCourseLabel, d.topicAndActivity, importId],
      );
      dayEntriesUpserted++;
    }

    // 3. Allocate tasks dynamically per department to eligible active students (scoped to batch if provided)
    const activeStudents = batchId
      ? await queryRows<ActiveStudentRow>(
          conn,
          `SELECT s.id AS student_id, s.user_id, s.department_id
           FROM students s
           INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
           INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
           WHERE s.deleted_at IS NULL AND sba.batch_id = ?
           FOR SHARE`,
          [batchId],
        )
      : await queryRows<ActiveStudentRow>(
          conn,
          `SELECT s.id AS student_id, s.user_id, s.department_id
           FROM students s
           INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
           WHERE s.deleted_at IS NULL
           FOR SHARE`,
        );

    const studentsByDeptId = new Map<number, ActiveStudentRow[]>();
    for (const s of activeStudents) {
      const arr = studentsByDeptId.get(Number(s.department_id)) ?? [];
      arr.push(s);
      studentsByDeptId.set(Number(s.department_id), arr);
    }

    const allocatedStudentUserIds = new Set<number>();
    const allocatedStudentIds = new Set<number>();
    let allocatedTasksCount = 0;
    const deptTaskCounts = new Map<string, number>();

    const allocateTask = async (
      student: ActiveStudentRow,
      courseId: number,
      course: (typeof parsed.courses)[number],
      academicDayNumber: number,
      topicName: string,
      taskTitle: string,
    ) => {
      const codeStr = course.codes.length > 0 ? course.codes.join(' / ') : null;
      await executeStatement(
        conn,
        `INSERT INTO student_study_plans
          (student_id, department_id, course_id, master_import_id, academic_day_number,
           subject_name, course_code, topic_name, task_title, task_description,
           online_courses, practice_resources, company_problems, assessment_details,
           duration_minutes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')
         ON DUPLICATE KEY UPDATE
           department_id = VALUES(department_id),
           course_id = VALUES(course_id),
           master_import_id = VALUES(master_import_id),
           subject_name = VALUES(subject_name),
           course_code = VALUES(course_code),
           task_title = VALUES(task_title),
           task_description = VALUES(task_description),
           online_courses = VALUES(online_courses),
           practice_resources = VALUES(practice_resources),
           company_problems = VALUES(company_problems),
           assessment_details = VALUES(assessment_details),
           duration_minutes = VALUES(duration_minutes),
           version = version + 1`,
        [
          student.student_id,
          student.department_id,
          courseId,
          importId,
          academicDayNumber,
          course.courseName,
          codeStr,
          topicName.slice(0, 255),
          taskTitle.slice(0, 200),
          course.durationLabel || null,
          course.onlineCourses,
          course.practiceResources,
          course.companyProblems,
          course.assessmentDetails,
          course.durationMinutes,
        ],
      );
      allocatedTasksCount++;
      allocatedStudentIds.add(Number(student.student_id));
      allocatedStudentUserIds.add(Number(student.user_id));
    };

    // Allocate day-by-day syllabus entries ONLY to students in applicable departments
    for (const d of parsed.dayRows) {
      const courseId = courseIdByKey.get(d.resolvedCourseKey)!;
      const course = courseMetaByKey.get(d.resolvedCourseKey)!;
      for (const deptCode of d.applicableDepartments) {
        const dept = deptLookup.get(deptCode)!;
        const students = studentsByDeptId.get(Number(dept.id)) ?? [];
        for (const student of students) {
          await allocateTask(
            student,
            courseId,
            course,
            d.academicDayNumber,
            d.topicAndActivity,
            `${course.courseName}: ${d.topicAndActivity}`,
          );
          deptTaskCounts.set(deptCode, (deptTaskCounts.get(deptCode) ?? 0) + 1);
        }
      }
    }

    // Allocate daily recurring courses (e.g., 23GN04C Aptitude Excellence across Days 1-89)
    for (const c of parsed.courses.filter((x) => x.isDailyRecurring && x.dailyStartDay && x.dailyEndDay)) {
      const courseId = courseIdByKey.get(c.canonicalKey)!;
      for (const deptCode of c.applicableDepartments) {
        const dept = deptLookup.get(deptCode)!;
        const students = studentsByDeptId.get(Number(dept.id)) ?? [];
        for (let day = c.dailyStartDay!; day <= c.dailyEndDay!; day++) {
          const isSaturdayMock = day % 7 === 6;
          const topic = isSaturdayMock
            ? `${c.courseName} — Daily Drill + Weekly Saturday Test`
            : `${c.courseName} — Daily 45-min Practice (Day ${day})`;
          for (const student of students) {
            await allocateTask(student, courseId, c, day, topic, topic);
            deptTaskCounts.set(deptCode, (deptTaskCounts.get(deptCode) ?? 0) + 1);
          }
        }
      }
    }

    // 4. Notify affected students atomically
    let notifiedStudentsCount = 0;
    if (allocatedStudentUserIds.size > 0) {
      const notifRes = await executeStatement(
        conn,
        'INSERT INTO notifications (batch_id, title, message, category, created_by_id) VALUES (?, ?, ?, ?, ?)',
        [
          batchId,
          'Department-Wise Study Plan Allocated',
          `Your ${parsed.workbookTitle ?? 'Master Timetable'} day-wise study schedule and resources are now ready.`,
          'MASTER_TIMETABLE',
          actor.id,
        ],
      );
      const notificationId = Number(notifRes.insertId);
      for (const userId of allocatedStudentUserIds) {
        await executeStatement(
          conn,
          'INSERT IGNORE INTO notification_recipients (notification_id, user_id) VALUES (?, ?)',
          [notificationId, userId],
        );
        notifiedStudentsCount++;
      }
    }

    await executeStatement(
      conn,
      `UPDATE master_timetable_imports
       SET status = 'COMMITTED', matched_students_count = ?, allocated_tasks_count = ?, committed_at = NOW()
       WHERE id = ?`,
      [allocatedStudentIds.size, allocatedTasksCount, importId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'MASTER_TIMETABLE_ALLOCATED',
      entityType: 'MASTER_TIMETABLE_IMPORT',
      entityId: importId,
      details: {
        workbookTitle: parsed.workbookTitle,
        coursesUpserted,
        dayEntriesUpserted,
        matchedStudentsCount: allocatedStudentIds.size,
        allocatedTasksCount,
      },
      ipAddress,
    });

    const departmentBreakdown: MasterTimetableDepartmentSummaryDto[] = requiredDeptCodes.map(
      (code) => {
        const dept = deptLookup.get(code)!;
        const deptStudents = studentsByDeptId.get(Number(dept.id)) ?? [];
        const deptCourses = parsed.courses.filter((c) => c.applicableDepartments.includes(code));
        const deptDays = parsed.dayRows.filter((d) => d.applicableDepartments.includes(code));
        const recurringDays = deptCourses
          .filter((c) => c.isDailyRecurring && c.dailyStartDay && c.dailyEndDay)
          .reduce((sum, c) => sum + (c.dailyEndDay! - c.dailyStartDay! + 1), 0);
        return {
          departmentCode: code,
          departmentId: Number(dept.id),
          departmentName: dept.name,
          eligibleStudentsCount: deptStudents.length,
          coursesCount: deptCourses.length,
          dayEntriesCount: deptDays.length + recurringDays,
          tasksToAllocateCount: deptTaskCounts.get(code) ?? 0,
        };
      },
    );

    return {
      importId,
      batchId,
      batchName,
      status: EXCEL_IMPORT_STATUS.COMMITTED,
      coursesUpserted,
      dayEntriesUpserted,
      matchedStudentsCount: allocatedStudentIds.size,
      allocatedTasksCount,
      notifiedStudentsCount,
      departmentBreakdown,
    };
  });
}
