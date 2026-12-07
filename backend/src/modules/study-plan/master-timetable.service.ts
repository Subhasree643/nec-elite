import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import {
  DEFAULT_STUDENT_PASSWORD,
  EXCEL_IMPORT_STATUS,
  ROLES,
  USER_STATUS,
} from '@nec-elite/constants';
import type {
  MasterTimetableCommitResponse,
  MasterTimetableCoursePreviewDto,
  MasterTimetableDepartmentSummaryDto,
  MasterTimetablePreviewResponse,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { formatStudentDisplayName } from '../students/student-identity';
import {
  generateAutomatedBatchSchedulesInTx,
  type BatchGenerationStats,
} from './batch-schedule-generator';
import { buildDailyAptitudeTask } from './aptitude-daily-generator';
import { extractElectiveCodeFromText } from './electives.service';
import {
  normalizeDeptToken,
  parseMasterTimetableWorkbook,
  type ParsedMasterWorkbook,
} from './master-timetable.parser';
import {
  distributeCourseResourcesAcrossDays,
  extractCourseDayRange,
  extractStructuredResources,
  parseCourseAssessmentSpec,
} from './resource-catalog';

interface DepartmentDbRow extends RowDataPacket {
  id: number;
  code: string;
  email_code?: string | null;
  name: string;
}

interface ActiveStudentRow extends RowDataPacket {
  student_id: number;
  user_id: number;
  department_id: number;
  status?: string;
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
      `SELECT d.id, d.code, d.email_code, d.name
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
      : await queryRows<DepartmentDbRow>(pool, 'SELECT id, code, email_code, name FROM departments WHERE deleted_at IS NULL');
  } else {
    dbDepartments = await queryRows<DepartmentDbRow>(
      pool,
      'SELECT id, code, email_code, name FROM departments WHERE deleted_at IS NULL',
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
  if (actor.role === 'COORDINATOR') {
    if (!batchId) {
      throw new ValidationError('Coordinators must select an assigned batch when uploading a Master Timetable');
    }
    assertBatchScope(actor, batchId);
  }
  const pool = getPool();
  let batchDeptCodes: string[] | undefined;
  if (batchId) {
    const deptRows = await queryRows<RowDataPacket & { code: string }>(
      pool,
      `SELECT d.code
       FROM departments d
       LEFT JOIN batches b ON b.id = ?
       WHERE d.deleted_at IS NULL
         AND (d.id = b.department_id OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id))`,
      [batchId, batchId],
    );
    if (deptRows.length > 0) {
      batchDeptCodes = deptRows.map((r) => String(r.code));
    }
  }
  const parsed = parseMasterTimetableWorkbook(buffer, batchDeptCodes);
  const analysis = await computeAllocationAnalysis(parsed, batchId);

  const status =
    analysis.validationErrors.length === 0
      ? EXCEL_IMPORT_STATUS.VALIDATED
      : EXCEL_IMPORT_STATUS.FAILED;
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
    if (actor.role === 'COORDINATOR') {
      if (!batchId) {
        throw new ValidationError('Target batch is required for Coordinator timetable commits');
      }
      assertBatchScope(actor, batchId);
    }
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
        `SELECT d.id, d.code, d.email_code, d.name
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
              'SELECT id, code, email_code, name FROM departments WHERE deleted_at IS NULL FOR SHARE',
            );
    } else {
      dbDepartments = await queryRows<DepartmentDbRow>(
        conn,
        'SELECT id, code, email_code, name FROM departments WHERE deleted_at IS NULL FOR SHARE',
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
      const electiveCode = extractElectiveCodeFromText(c.primaryCode ?? c.courseName);
      const isElectiveFlag = electiveCode !== null || /\(elective\)/i.test(c.courseName) ? 1 : 0;
      await executeStatement(
        conn,
        `INSERT INTO curriculum_courses
          (batch_id, canonical_key, primary_code, course_name, department_scope, days_label, duration_label,
           is_daily_recurring, is_elective, daily_start_day, daily_end_day, online_courses, practice_resources,
           company_problems, assessment_details, last_import_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           primary_code = VALUES(primary_code),
           course_name = VALUES(course_name),
           days_label = VALUES(days_label),
           duration_label = VALUES(duration_label),
           is_daily_recurring = VALUES(is_daily_recurring),
           is_elective = VALUES(is_elective),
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
          isElectiveFlag,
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

    // 2.5. If workbook contains a Student List worksheet, import/prepare accounts atomically in PENDING_APPROVAL state (zero duplicates)
    let studentsImportedPending = 0;
    if (batchId && parsed.studentRows && parsed.studentRows.length > 0) {
      const existingEmailSet = new Set(
        (
          await queryRows<RowDataPacket & { email: string }>(
            conn,
            'SELECT LOWER(email) AS email FROM users WHERE deleted_at IS NULL',
          )
        ).map((u) => u.email),
      );
      const existingRollSet = new Set(
        (
          await queryRows<RowDataPacket & { roll_number: string }>(
            conn,
            'SELECT roll_number FROM students WHERE deleted_at IS NULL',
          )
        ).map((s) => s.roll_number),
      );

      const deptByEmailCode = new Map<string, DepartmentDbRow>();
      for (const d of dbDepartments) {
        if (d.email_code && d.email_code.trim()) {
          deptByEmailCode.set(d.email_code.trim().toUpperCase(), d);
        }
      }

      const pwdHash = await bcrypt.hash(DEFAULT_STUDENT_PASSWORD, 10);
      for (const sr of parsed.studentRows) {
        if (!sr.email || !sr.fullName || sr.fullName.length < 2) continue;
        if (existingEmailSet.has(sr.email) || existingRollSet.has(sr.rollNumber)) {
          continue; // Idempotent re-import: never duplicate existing accounts
        }
        let targetDept = sr.departmentCode ? deptLookup.get(sr.departmentCode) : undefined;
        if (!targetDept) {
          const localUpper = (sr.email.split('@')[0] ?? '').toUpperCase();
          for (const [eCode, dObj] of deptByEmailCode.entries()) {
            if (localUpper.includes(eCode)) {
              targetDept = dObj;
              break;
            }
          }
        }
        if (!targetDept && dbDepartments.length === 1) {
          targetDept = dbDepartments[0];
        }
        if (!targetDept) continue;

        const displayName = formatStudentDisplayName(
          sr.fullName,
          targetDept.code,
          batchName ?? '',
          sr.rollNumber,
        );
        const uRes = await executeStatement(
          conn,
          'INSERT INTO users (email, password_hash, full_name, role, status, must_change_password) VALUES (?, ?, ?, ?, ?, 1)',
          [sr.email, pwdHash, displayName, ROLES.STUDENT, USER_STATUS.PENDING_APPROVAL],
        );
        const uId = Number(uRes.insertId);
        const sRes = await executeStatement(
          conn,
          'INSERT INTO students (user_id, roll_number, department_id, phone) VALUES (?, ?, ?, ?)',
          [uId, sr.rollNumber, targetDept.id, sr.phone],
        );
        const sId = Number(sRes.insertId);
        await executeStatement(
          conn,
          'INSERT INTO student_batch_assignments (student_id, batch_id, is_current) VALUES (?, ?, 1)',
          [sId, batchId],
        );
        await executeStatement(
          conn,
          'INSERT INTO student_streaks (student_id, current_streak, longest_streak) VALUES (?, 0, 0)',
          [sId],
        );
        existingEmailSet.add(sr.email);
        existingRollSet.add(sr.rollNumber);
        studentsImportedPending++;
      }
    }

    // 3. Allocate tasks dynamically per department to eligible active/pending batch students
    const activeStudents = batchId
      ? await queryRows<ActiveStudentRow>(
          conn,
          `SELECT s.id AS student_id, s.user_id, s.department_id, u.status
           FROM students s
           INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status IN ('ACTIVE', 'PENDING_APPROVAL')
           INNER JOIN student_batch_assignments sba ON sba.student_id = s.id AND sba.is_current = 1
           WHERE s.deleted_at IS NULL AND sba.batch_id = ?
           FOR SHARE`,
          [batchId],
        )
      : await queryRows<ActiveStudentRow>(
          conn,
          `SELECT s.id AS student_id, s.user_id, s.department_id, u.status
           FROM students s
           INNER JOIN users u ON u.id = s.user_id AND u.deleted_at IS NULL AND u.status IN ('ACTIVE', 'PENDING_APPROVAL')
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
      dayPayload?: {
        onlineCourses: string | null;
        practiceResources: string | null;
        companyProblems: string | null;
        assessmentDetails: string | null;
        durationMinutes?: number;
      },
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
          dayPayload ? dayPayload.onlineCourses : course.onlineCourses,
          dayPayload ? dayPayload.practiceResources : course.practiceResources,
          dayPayload ? dayPayload.companyProblems : course.companyProblems,
          dayPayload ? dayPayload.assessmentDetails : null,
          dayPayload?.durationMinutes ?? course.durationMinutes,
        ],
      );
      allocatedTasksCount++;
      allocatedStudentIds.add(Number(student.student_id));
      allocatedStudentUserIds.add(Number(student.user_id));
    };

    // Precompute exact 1:1 day-wise resource & assessment distribution per course + department so multi-day courses never duplicate across days
    const distributedByCourseDept = new Map<
      string,
      ReturnType<typeof distributeCourseResourcesAcrossDays>
    >();
    const assessmentSpecByCourseKey = new Map<
      string,
      ReturnType<typeof parseCourseAssessmentSpec>
    >();
    for (const c of parsed.courses) {
      if (c.isDailyRecurring) continue;
      assessmentSpecByCourseKey.set(c.canonicalKey, parseCourseAssessmentSpec(c));
      const allCourseRes = extractStructuredResources(c);
      for (const deptCode of c.applicableDepartments) {
        const cDays = parsed.dayRows.filter(
          (dr) =>
            dr.resolvedCourseKey === c.canonicalKey &&
            dr.applicableDepartments.includes(deptCode),
        );
        distributedByCourseDept.set(
          `${c.canonicalKey}::${deptCode}`,
          distributeCourseResourcesAcrossDays(c, allCourseRes, cDays),
        );
      }
    }

    // Allocate day-by-day syllabus entries ONLY to students in applicable departments with day-scoped resources
    for (const d of parsed.dayRows) {
      const courseId = courseIdByKey.get(d.resolvedCourseKey)!;
      const course = courseMetaByKey.get(d.resolvedCourseKey)!;
      const assessSpec = assessmentSpecByCourseKey.get(d.resolvedCourseKey);
      const { endDay } = extractCourseDayRange(course);
      const assessDay = assessSpec ? assessSpec.academicDayNumber : endDay;

      for (const deptCode of d.applicableDepartments) {
        const dept = deptLookup.get(deptCode)!;
        const students = studentsByDeptId.get(Number(dept.id)) ?? [];
        const bucket = distributedByCourseDept
          .get(`${course.canonicalKey}::${deptCode}`)
          ?.get(d.academicDayNumber);
        const allDayItems = [
          ...(bucket?.inCollegeResources ?? []),
          ...(bucket?.homeStudyResources ?? []),
        ];
        const onlineLines = allDayItems
          .filter((r) => r.resourceType === 'ONLINE_COURSE' || r.resourceType === 'BOOK')
          .map((r) => r.title);
        const practiceLines = allDayItems
          .filter((r) =>
            ['LEETCODE', 'CODEFORCES', 'CSES', 'CODECHEF', 'HACKERRANK', 'LAB', 'QUIZ', 'OTHER'].includes(
              r.resourceType,
            ),
          )
          .map((r) => r.title);
        const companyLines = allDayItems
          .filter((r) => r.resourceType === 'COMPANY_PROBLEM')
          .map((r) => r.title);

        const dayPayload = {
          onlineCourses: onlineLines.length > 0 ? onlineLines.join('\n') : null,
          practiceResources: practiceLines.length > 0 ? practiceLines.join('\n') : null,
          companyProblems: companyLines.length > 0 ? companyLines.join('\n') : null,
          assessmentDetails:
            d.academicDayNumber === assessDay ? course.assessmentDetails : null,
        };

        for (const student of students) {
          await allocateTask(
            student,
            courseId,
            course,
            d.academicDayNumber,
            d.topicAndActivity,
            `${course.courseName}: ${d.topicAndActivity}`,
            dayPayload,
          );
          deptTaskCounts.set(deptCode, (deptTaskCounts.get(deptCode) ?? 0) + 1);
        }
      }
    }

    // Allocate daily recurring courses (e.g., 23GN04C Aptitude Excellence across Days 1-89) with per-day topic granularity
    for (const c of parsed.courses.filter((x) => x.isDailyRecurring && x.dailyStartDay && x.dailyEndDay)) {
      const courseId = courseIdByKey.get(c.canonicalKey)!;
      for (const deptCode of c.applicableDepartments) {
        const dept = deptLookup.get(deptCode)!;
        const students = studentsByDeptId.get(Number(dept.id)) ?? [];
        for (let day = c.dailyStartDay!; day <= c.dailyEndDay!; day++) {
          const weekNum = Math.floor((day - 1) / 6) + 1;
          const isSaturdayMock = day % 6 === 0;
          const isMonthlyMock = day % 24 === 0 || day === c.dailyEndDay!;
          const aptSpec = buildDailyAptitudeTask({
            academicDayNumber: day,
            weekNumber: weekNum,
            practiceRoadmapText: c.practiceResources,
          });
          const topic = isMonthlyMock
            ? `${aptSpec.topicName} — Monthly Aptitude Mock (60 Qs)`
            : isSaturdayMock
              ? `${aptSpec.topicName} — Saturday Aptitude Test (30 Qs)`
              : `${aptSpec.topicName} (${aptSpec.weekRangeLabel})`;

          const dayPayload = {
            onlineCourses: `Week ${weekNum} Focus: ${aptSpec.subtopicName}`,
            practiceResources: aptSpec.description,
            companyProblems: aptSpec.resources.map((r) => r.title).join(' | '),
            assessmentDetails: isMonthlyMock
              ? 'Monthly 60-question Mock Test (60 min). Pass: 70%, Target: 85%'
              : isSaturdayMock
                ? 'Saturday 30-question Aptitude Test (30 min). Pass: 70%'
                : null,
            durationMinutes: c.durationMinutes || 45,
          };

          for (const student of students) {
            await allocateTask(
              student,
              courseId,
              c,
              day,
              topic,
              `${c.courseName}: ${topic}`,
              dayPayload,
            );
            deptTaskCounts.set(deptCode, (deptTaskCounts.get(deptCode) ?? 0) + 1);
          }
        }
      }
    }

    let genStats: BatchGenerationStats = {
      resourcesExtracted: 0,
      collegeItemsCreated: 0,
      homeStudyPlansCreated: 0,
      assessmentsScheduled: 0,
      weeklyContestsGenerated: 0,
      flaggedAssessmentsCount: 0,
      flaggedContestsCount: 0,
      maxAcademicDay: 1,
      computedEndDate: new Date().toISOString().slice(0, 10),
    };

    if (batchId) {
      const deptByCode = new Map<string, { id: number; code: string; name: string }>();
      for (const code of requiredDeptCodes) {
        const d = deptLookup.get(code);
        if (d) {
          deptByCode.set(code, { id: Number(d.id), code: d.code, name: d.name });
        }
      }
      for (const d of dbDepartments) {
        if (!deptByCode.has(d.code)) {
          deptByCode.set(d.code, { id: Number(d.id), code: d.code, name: d.name });
        }
      }

      genStats = await generateAutomatedBatchSchedulesInTx(conn, {
        batchId,
        importId,
        actorId: actor.id,
        parsed,
        courseIdByKey,
        deptByCode,
      });
    }

    // 4. Notify affected active students immediately only for batchless imports; batch schedules notify upon approval & publication
    let notifiedStudentsCount = 0;
    if (!batchId && allocatedStudentUserIds.size > 0) {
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
      studentsImportedPending,
      scheduleApprovalStatus: 'PENDING_APPROVAL',
      ...genStats,
      departmentBreakdown,
    };
  });
}

export async function uploadAndGenerateMasterTimetable(
  actor: RequestUser,
  fileName: string,
  buffer: Buffer,
  batchId: number | null,
  ipAddress: string | null,
): Promise<MasterTimetableCommitResponse & { preview: MasterTimetablePreviewResponse }> {
  const preview = await analyzeMasterTimetableUpload(actor, fileName, buffer, batchId);
  if (preview.validationErrors.length > 0) {
    throw new ValidationError(
      `Workbook validation failed: ${preview.validationErrors.join('; ')}`,
    );
  }
  const commit = await commitMasterTimetableImport(actor, preview.importId, ipAddress);
  return { ...commit, preview };
}
