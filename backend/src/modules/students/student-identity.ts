import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { executeStatement, queryRows } from '../../db/pool';

export function normalizeDeptToken(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function extractBatchYearLabel(
  batchName: string,
  overrideLabel?: string | null,
): string {
  const candidate = (overrideLabel ?? '').trim() || batchName.trim();
  const yearMatch = candidate.match(/\b(20\d{2})\b/);
  if (yearMatch) return yearMatch[1]!;
  return candidate.toUpperCase();
}

export function deriveRollNumberFromEmail(email: string): string {
  const local = email.trim().split('@')[0] ?? '';
  return local.replace(/[^A-Za-z0-9_-]/g, '');
}

/**
 * Derives a clean normalized fallback display name from the local username part of an email
 * when the uploaded Excel sheet does not provide a separate student full-name column/value.
 */
export function deriveNameFromEmail(email: string): string {
  const local = (email.trim().split('@')[0] ?? '').trim();
  if (!local) return 'STUDENT';
  const cleaned = local
    .replace(/[._-]+/g, ' ')
    .replace(/[^A-Za-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || cleaned.length < 2) {
    return local.slice(0, 60).toUpperCase();
  }
  if (/^\d+$/.test(cleaned)) {
    return `STUDENT ${cleaned}`.slice(0, 60);
  }
  return cleaned.toUpperCase().slice(0, 60);
}

export function formatStudentDisplayName(
  rawName: string,
  deptCode: string,
  batchLabel: string,
  fallbackIdentifier?: string,
): string {
  const cleanRaw = rawName.trim().replace(/\s+/g, ' ');
  const baseName = (cleanRaw || (fallbackIdentifier ?? 'STUDENT')).toUpperCase();
  const cleanDept = deptCode.trim().toUpperCase();
  const cleanBatch = extractBatchYearLabel(batchLabel);

  const expectedSuffix = ` - ${cleanDept} ${cleanBatch}`;
  if (baseName.endsWith(expectedSuffix)) {
    return baseName.slice(0, 120);
  }
  return `${baseName}${expectedSuffix}`.slice(0, 120);
}

/**
 * If a batch already has committed Master Timetable curriculum rows, automatically
 * allocate matching department & common study tasks to a newly enrolled student.
 */
export async function allocateExistingCurriculumToStudentInTx(
  conn: PoolConnection,
  studentId: number,
  departmentId: number,
  batchId: number,
): Promise<number> {
  const dayRows = await queryRows<
    RowDataPacket & {
      course_id: number;
      course_name: string;
      primary_code: string | null;
      duration_label: string;
      online_courses: string | null;
      practice_resources: string | null;
      company_problems: string | null;
      assessment_details: string | null;
      academic_day_number: number;
      topic_and_activity: string;
      import_id: number | null;
    }
  >(
    conn,
    `SELECT cc.id AS course_id, cc.course_name, cc.primary_code, cc.duration_label,
            cc.online_courses, cc.practice_resources, cc.company_problems, cc.assessment_details,
            cds.academic_day_number, cds.topic_and_activity, cds.import_id
     FROM curriculum_day_schedules cds
     INNER JOIN curriculum_courses cc ON cc.id = cds.course_id
     INNER JOIN curriculum_course_departments ccd ON ccd.course_id = cc.id AND ccd.department_id = ?
     WHERE cc.batch_id = ? AND cds.batch_id = ?`,
    [departmentId, batchId, batchId],
  );

  let allocatedCount = 0;
  for (const r of dayRows) {
    await executeStatement(
      conn,
      `INSERT IGNORE INTO student_study_plans
        (student_id, department_id, course_id, master_import_id, academic_day_number,
         subject_name, course_code, topic_name, task_title, task_description,
         online_courses, practice_resources, company_problems, assessment_details,
         duration_minutes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 60, 'PENDING')`,
      [
        studentId,
        departmentId,
        r.course_id,
        r.import_id,
        r.academic_day_number,
        r.course_name,
        r.primary_code,
        String(r.topic_and_activity).slice(0, 255),
        `${r.course_name}: ${r.topic_and_activity}`.slice(0, 200),
        r.duration_label || null,
        r.online_courses,
        r.practice_resources,
        r.company_problems,
        r.assessment_details,
      ],
    );
    allocatedCount++;
  }

  const recurringCourses = await queryRows<
    RowDataPacket & {
      course_id: number;
      course_name: string;
      primary_code: string | null;
      duration_label: string;
      daily_start_day: number;
      daily_end_day: number;
      online_courses: string | null;
      practice_resources: string | null;
      company_problems: string | null;
      assessment_details: string | null;
      last_import_id: number | null;
    }
  >(
    conn,
    `SELECT cc.id AS course_id, cc.course_name, cc.primary_code, cc.duration_label,
            cc.daily_start_day, cc.daily_end_day,
            cc.online_courses, cc.practice_resources, cc.company_problems, cc.assessment_details,
            cc.last_import_id
     FROM curriculum_courses cc
     INNER JOIN curriculum_course_departments ccd ON ccd.course_id = cc.id AND ccd.department_id = ?
     WHERE cc.batch_id = ? AND cc.is_daily_recurring = 1 AND cc.daily_start_day IS NOT NULL AND cc.daily_end_day IS NOT NULL`,
    [departmentId, batchId],
  );

  for (const c of recurringCourses) {
    for (let day = Number(c.daily_start_day); day <= Number(c.daily_end_day); day++) {
      const isSaturdayMock = day % 7 === 6;
      const topic = isSaturdayMock
        ? `${c.course_name} — Daily Drill + Weekly Saturday Test`
        : `${c.course_name} — Daily 45-min Practice (Day ${day})`;
      await executeStatement(
        conn,
        `INSERT IGNORE INTO student_study_plans
          (student_id, department_id, course_id, master_import_id, academic_day_number,
           subject_name, course_code, topic_name, task_title, task_description,
           online_courses, practice_resources, company_problems, assessment_details,
           duration_minutes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 45, 'PENDING')`,
        [
          studentId,
          departmentId,
          c.course_id,
          c.last_import_id,
          day,
          c.course_name,
          c.primary_code,
          topic.slice(0, 255),
          topic.slice(0, 200),
          c.duration_label || null,
          c.online_courses,
          c.practice_resources,
          c.company_problems,
          c.assessment_details,
        ],
      );
      allocatedCount++;
    }
  }

  return allocatedCount;
}
