import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { CONTEST_STATUS, WEEKLY_AUTO_CONTEST_COMPOSITION } from '@nec-elite/constants';
import { executeStatement, queryRows } from '../../db/pool';
import {
  buildOriginalCodingProblem,
  buildOriginalMcqBatch,
  ensureTopicIdInTx,
  insertCodingQuestionInTx,
  type GeneratedCodingProblemSpec,
} from '../assessments/question-generator';
import {
  summarizeValidationIssues,
  validateCodingQuestionSpec,
  validateMcqBatchSpecs,
} from '../assessments/question-validator';
import type { ParsedMasterCourse, ParsedMasterWorkbook } from './master-timetable.parser';
import {
  distributeCourseResourcesAcrossDays,
  extractCourseDayRange,
  extractStructuredResources,
  hashResourceKey,
  parseCourseAssessmentSpec,
  type ParsedResourceItem,
} from './resource-catalog';

interface BatchCalendarDay {
  academicDayNumber: number;
  dateStr: string;
  dateObj: Date;
  dayOfWeek: number; // 0=Sun..6=Sat
  weekNumber: number;
}

interface CalendarSlotEntry {
  dateStr: string;
  dateObj: Date;
  dayOfWeek: number;
  dayType: 'WORKING' | 'SUNDAY' | 'HOLIDAY';
  academicDayNumber: number | null;
  weekNumber: number;
  label: string | null;
}

interface SundayContestWindow {
  weekNumber: number;
  sundayDateStr: string;
  sundayDateObj: Date;
  academicDayStart: number;
  academicDayEnd: number;
}

export interface BatchGenerationStats {
  resourcesExtracted: number;
  collegeItemsCreated: number;
  homeStudyPlansCreated: number;
  assessmentsScheduled: number;
  weeklyContestsGenerated: number;
  flaggedAssessmentsCount: number;
  flaggedContestsCount: number;
  maxAcademicDay: number;
  computedEndDate: string;
}

function formatDateIso(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function parseIsoDateUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1, 0, 0, 0));
}

function addDaysUtc(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400_000);
}

/**
 * Computes the complete Batch Academic Calendar from batches.start_date and batches.end_date:
 * - Sundays do NOT increment academic_day_number (unless overridden as non-holiday working in batch_holidays).
 * - Calendar Sundays ARE preserved explicitly as day_type = 'SUNDAY' for Sunday Weekly Contests.
 * - Holidays in batch_holidays do NOT increment academic_day_number.
 * - Day N is calculated dynamically from the batch date range when end_date is set, or from workbookMaxDay when end_date is null.
 */
async function buildAndPersistBatchAcademicCalendar(
  conn: PoolConnection,
  batchId: number,
  workbookMaxDay: number,
): Promise<{
  maxAcademicDay: number;
  computedEndDate: string;
  calendarByDay: Map<number, BatchCalendarDay>;
  sundayWindows: SundayContestWindow[];
}> {
  const batchRows = await queryRows<
    RowDataPacket & { start_date: Date | string; end_date: Date | string | null }
  >(conn, 'SELECT start_date, end_date FROM batches WHERE id = ? LIMIT 1', [batchId]);

  const startDateRaw = batchRows[0]?.start_date;
  const startDateStr = startDateRaw
    ? startDateRaw instanceof Date
      ? startDateRaw.toISOString().slice(0, 10)
      : String(startDateRaw).slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  const endDateRaw = batchRows[0]?.end_date;
  const configuredEndDateStr = endDateRaw
    ? endDateRaw instanceof Date
      ? endDateRaw.toISOString().slice(0, 10)
      : String(endDateRaw).slice(0, 10)
    : null;

  const holidayRows = await queryRows<
    RowDataPacket & { calendar_date: Date | string; is_holiday: number; label: string }
  >(conn, 'SELECT calendar_date, is_holiday, label FROM batch_holidays WHERE batch_id = ?', [
    batchId,
  ]);

  const holidayLabels = new Map<string, string>();
  const holidayDates = new Set<string>();
  const forcedWorkingDates = new Set<string>();
  for (const h of holidayRows) {
    const ds =
      h.calendar_date instanceof Date
        ? h.calendar_date.toISOString().slice(0, 10)
        : String(h.calendar_date).slice(0, 10);
    holidayLabels.set(ds, String(h.label ?? 'Holiday'));
    if (Number(h.is_holiday) === 1) holidayDates.add(ds);
    else forcedWorkingDates.add(ds);
  }

  const entries: CalendarSlotEntry[] = [];
  const calendarByDay = new Map<number, BatchCalendarDay>();

  const startObj = parseIsoDateUtc(startDateStr);
  const hasExplicitEnd =
    Boolean(configuredEndDateStr) && configuredEndDateStr! >= startDateStr;
  const explicitEndObj = hasExplicitEnd ? parseIsoDateUtc(configuredEndDateStr!) : null;

  let cursor = startObj;
  let assignedDay = 1;
  let weekNumber = 1;
  let guard = 0;

  while (guard < 800) {
    if (explicitEndObj && cursor.getTime() > explicitEndObj.getTime()) break;
    if (!explicitEndObj && assignedDay > workbookMaxDay) break;

    const ds = formatDateIso(cursor);
    const dow = cursor.getUTCDay();
    const isSunday = dow === 0 && !forcedWorkingDates.has(ds);
    const isHoliday = holidayDates.has(ds);

    if (isSunday) {
      entries.push({
        dateStr: ds,
        dateObj: cursor,
        dayOfWeek: dow,
        dayType: 'SUNDAY',
        academicDayNumber: null,
        weekNumber,
        label: 'Sunday Weekly Contest Day (Non-Academic)',
      });
      weekNumber++;
    } else if (isHoliday) {
      entries.push({
        dateStr: ds,
        dateObj: cursor,
        dayOfWeek: dow,
        dayType: 'HOLIDAY',
        academicDayNumber: null,
        weekNumber,
        label: holidayLabels.get(ds) ?? 'Batch Holiday',
      });
    } else {
      const dayNum = assignedDay++;
      entries.push({
        dateStr: ds,
        dateObj: cursor,
        dayOfWeek: dow,
        dayType: 'WORKING',
        academicDayNumber: dayNum,
        weekNumber,
        label: `Academic Day ${dayNum}`,
      });
      calendarByDay.set(dayNum, {
        academicDayNumber: dayNum,
        dateStr: ds,
        dateObj: cursor,
        dayOfWeek: dow,
        weekNumber,
      });
    }

    cursor = addDaysUtc(cursor, 1);
    guard++;
  }

  const maxAcademicDay = Math.max(1, assignedDay - 1);
  const lastEntry = entries[entries.length - 1];
  const computedEndDate = lastEntry ? lastEntry.dateStr : startDateStr;

  const sundayByWeek = new Map<number, CalendarSlotEntry>();
  for (const e of entries) {
    if (e.dayType === 'SUNDAY') {
      sundayByWeek.set(e.weekNumber, e);
    }
  }

  const workingDaysByWeek = new Map<number, { start: number; end: number; lastDate: Date }>();
  for (const cal of calendarByDay.values()) {
    const existing = workingDaysByWeek.get(cal.weekNumber);
    if (!existing) {
      workingDaysByWeek.set(cal.weekNumber, {
        start: cal.academicDayNumber,
        end: cal.academicDayNumber,
        lastDate: cal.dateObj,
      });
    } else {
      existing.end = Math.max(existing.end, cal.academicDayNumber);
      if (cal.dateObj.getTime() > existing.lastDate.getTime()) {
        existing.lastDate = cal.dateObj;
      }
    }
  }

  const sundayWindows: SundayContestWindow[] = [];
  for (const [wk, span] of workingDaysByWeek.entries()) {
    let sunEntry = sundayByWeek.get(wk);
    if (!sunEntry) {
      const daysUntilSun = span.lastDate.getUTCDay() === 0 ? 7 : 7 - span.lastDate.getUTCDay();
      const sunDateObj = addDaysUtc(span.lastDate, daysUntilSun);
      const sunDateStr = formatDateIso(sunDateObj);
      sunEntry = {
        dateStr: sunDateStr,
        dateObj: sunDateObj,
        dayOfWeek: 0,
        dayType: 'SUNDAY',
        academicDayNumber: null,
        weekNumber: wk,
        label: `Week ${wk} Sunday Weekly Contest`,
      };
      if (!entries.some((e) => e.dateStr === sunDateStr)) {
        entries.push(sunEntry);
      }
    }
    sundayWindows.push({
      weekNumber: wk,
      sundayDateStr: sunEntry.dateStr,
      sundayDateObj: sunEntry.dateObj,
      academicDayStart: span.start,
      academicDayEnd: span.end,
    });
  }

  await executeStatement(conn, 'DELETE FROM batch_academic_calendar WHERE batch_id = ?', [batchId]);
  if (entries.length > 0) {
    const calPlaceholders = entries.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
    const calParams: unknown[] = [];
    for (const e of entries) {
      calParams.push(batchId, e.dateStr, e.dayType, e.academicDayNumber, e.weekNumber, e.label);
    }
    await executeStatement(
      conn,
      `INSERT INTO batch_academic_calendar
        (batch_id, calendar_date, day_type, academic_day_number, week_number, label)
       VALUES ${calPlaceholders}`,
      calParams,
    );
  }

  if (!hasExplicitEnd) {
    await executeStatement(conn, 'UPDATE batches SET end_date = ? WHERE id = ?', [
      computedEndDate,
      batchId,
    ]);
  }

  return {
    maxAcademicDay,
    computedEndDate,
    calendarByDay,
    sundayWindows,
  };
}

function toJsonResourceArray(items: ParsedResourceItem[]) {
  return JSON.stringify(
    items.map((r) => ({
      resourceType: r.resourceType,
      title: r.title,
      externalId: r.externalId,
      url: r.url,
      linkAvailable: r.linkAvailable,
      topicHint: r.topicHint,
      companyTags: r.companyTags,
      difficultyHint: r.difficultyHint,
    })),
  );
}

export async function generateAutomatedBatchSchedulesInTx(
  conn: PoolConnection,
  params: {
    batchId: number;
    importId: number;
    actorId: number;
    parsed: ParsedMasterWorkbook;
    courseIdByKey: Map<string, number>;
    deptByCode: Map<string, { id: number; code: string; name: string }>;
  },
): Promise<BatchGenerationStats> {
  const { batchId, importId, actorId, parsed, courseIdByKey, deptByCode } = params;

  let workbookMaxDay = 1;
  for (const r of parsed.dayRows) {
    if (r.academicDayNumber > workbookMaxDay) workbookMaxDay = r.academicDayNumber;
  }
  for (const c of parsed.courses) {
    if (c.dailyEndDay && c.dailyEndDay > workbookMaxDay) workbookMaxDay = c.dailyEndDay;
    const range = extractCourseDayRange(c);
    if (range.endDay > workbookMaxDay) workbookMaxDay = range.endDay;
  }

  const { maxAcademicDay, computedEndDate, calendarByDay, sundayWindows } =
    await buildAndPersistBatchAcademicCalendar(conn, batchId, workbookMaxDay);

  const resourcesByCourseKey = new Map<string, Array<ParsedResourceItem & { id: number }>>();
  let resourcesExtracted = 0;

  for (const course of parsed.courses) {
    const courseId = courseIdByKey.get(course.canonicalKey);
    if (!courseId) continue;

    const extracted = extractStructuredResources(course);
    const savedList: Array<ParsedResourceItem & { id: number }> = [];

    for (const item of extracted) {
      const titleHash = hashResourceKey(item.resourceType, item.title);
      await executeStatement(
        conn,
        `INSERT INTO curriculum_resources
          (batch_id, course_id, department_scope, resource_type, title, title_hash, external_id, url, link_available, topic_hint, company_tags, difficulty_hint)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           url = VALUES(url),
           link_available = VALUES(link_available),
           topic_hint = VALUES(topic_hint),
           company_tags = VALUES(company_tags)`,
        [
          batchId,
          courseId,
          course.departmentScope,
          item.resourceType,
          item.title,
          titleHash,
          item.externalId,
          item.url,
          item.linkAvailable ? 1 : 0,
          item.topicHint ? item.topicHint.slice(0, 180) : null,
          item.companyTags ? item.companyTags.slice(0, 255) : null,
          item.difficultyHint,
        ],
      );

      const idRows = await queryRows<RowDataPacket & { id: number }>(
        conn,
        `SELECT id FROM curriculum_resources
         WHERE batch_scope_key = IFNULL(?, 0) AND course_id = ? AND resource_type = ? AND title_hash = ?
         LIMIT 1`,
        [batchId, courseId, item.resourceType, titleHash],
      );
      if (idRows[0]) {
        savedList.push({ ...item, id: Number(idRows[0].id) });
        resourcesExtracted++;
      }
    }
    resourcesByCourseKey.set(course.canonicalKey, savedList);
  }

  await executeStatement(conn, 'DELETE FROM batch_college_schedule_items WHERE batch_id = ?', [
    batchId,
  ]);
  await executeStatement(conn, 'DELETE FROM home_study_plans WHERE batch_id = ?', [batchId]);
  await executeStatement(
    conn,
    `DELETE a FROM assessments a
     LEFT JOIN assessment_attempts aa ON aa.assessment_id = a.id
     WHERE a.batch_id = ? AND aa.id IS NULL`,
    [batchId],
  );
  await executeStatement(
    conn,
    `DELETE c FROM contests c
     LEFT JOIN submissions s ON s.contest_id = c.id
     LEFT JOIN contest_mcq_submissions cms ON cms.contest_id = c.id
     WHERE c.batch_id = ? AND c.is_auto_generated = 1 AND c.status = 'PENDING_APPROVAL'
       AND s.id IS NULL AND cms.id IS NULL`,
    [batchId],
  );

  await executeStatement(
    conn,
    `UPDATE batches
     SET schedule_approval_status = 'PENDING_APPROVAL',
         schedule_approved_by = NULL,
         schedule_approved_at = NULL,
         schedule_published_at = NULL
     WHERE id = ?`,
    [batchId],
  );

  let collegeItemsCreated = 0;
  let homeStudyPlansCreated = 0;
  let assessmentsScheduled = 0;
  let flaggedAssessmentsCount = 0;
  let flaggedContestsCount = 0;

  const aptitudeCourses = parsed.courses.filter((c) => c.isDailyRecurring);
  const technicalCourses = parsed.courses.filter((c) => !c.isDailyRecurring);
  const batchTopicsByDay = new Map<number, Set<string>>();

  const activeDepts = Array.from(deptByCode.values());
  const scheduledCourseAssessments = new Set<string>();
  const scheduledAptitudeDates = new Set<string>();

  for (const dept of activeDepts) {
    const deptTechCourses = technicalCourses.filter((c) =>
      c.applicableDepartments.includes(dept.code),
    );
    const deptAptitudeCourse =
      aptitudeCourses.find((c) => c.applicableDepartments.includes(dept.code)) ?? null;

    const distributedByCourseKey = new Map<
      string,
      ReturnType<typeof distributeCourseResourcesAcrossDays>
    >();
    const assessmentByCourseKey = new Map<string, ReturnType<typeof parseCourseAssessmentSpec>>();

    for (const c of deptTechCourses) {
      const cDays = parsed.dayRows.filter(
        (d) =>
          d.resolvedCourseKey === c.canonicalKey &&
          d.applicableDepartments.includes(dept.code) &&
          d.academicDayNumber <= maxAcademicDay,
      );
      const resList = resourcesByCourseKey.get(c.canonicalKey) ?? [];
      distributedByCourseKey.set(c.canonicalKey, distributeCourseResourcesAcrossDays(c, resList, cDays));
      assessmentByCourseKey.set(c.canonicalKey, parseCourseAssessmentSpec(c));
    }

    const dayRowsByDay = new Map<number, typeof parsed.dayRows>();
    for (const r of parsed.dayRows) {
      if (!r.applicableDepartments.includes(dept.code)) continue;
      if (r.academicDayNumber > maxAcademicDay) continue;
      const list = dayRowsByDay.get(r.academicDayNumber) ?? [];
      list.push(r);
      dayRowsByDay.set(r.academicDayNumber, list);
    }

    const aptitudeResources = deptAptitudeCourse
      ? resourcesByCourseKey.get(deptAptitudeCourse.canonicalKey) ?? []
      : [];

    for (let day = 1; day <= maxAcademicDay; day++) {
      const cal = calendarByDay.get(day);
      if (!cal) continue;

      const daySyllabus = dayRowsByDay.get(day) ?? [];
      const activeDayCourses = deptTechCourses.filter((c) => {
        if (daySyllabus.some((r) => r.resolvedCourseKey === c.canonicalKey)) return true;
        const range = extractCourseDayRange(c);
        return day >= range.startDay && day <= range.endDay;
      });

      const primaryCourse: ParsedMasterCourse | null = activeDayCourses[0] ?? null;
      const primaryCourseId = primaryCourse ? courseIdByKey.get(primaryCourse.canonicalKey) ?? null : null;

      const dayCollegeRes: ParsedResourceItem[] = [];
      const dayHomeRes: ParsedResourceItem[] = [];
      for (const c of activeDayCourses) {
        const bucket = distributedByCourseKey.get(c.canonicalKey)?.get(day);
        if (bucket) {
          dayCollegeRes.push(...bucket.inCollegeResources);
          dayHomeRes.push(...bucket.homeStudyResources);
        }
      }

      const dayTopics =
        daySyllabus.length > 0
          ? daySyllabus.map((r) => `${r.rawCourseLabel}: ${r.topicAndActivity}`)
          : primaryCourse
            ? [`${primaryCourse.courseName} — Guided Module (Day ${day})`]
            : [`Academic Day ${day} Consolidation`];

      if (!batchTopicsByDay.has(day)) batchTopicsByDay.set(day, new Set());
      for (const t of dayTopics) batchTopicsByDay.get(day)!.add(t);

      const dueAssessments = activeDayCourses
        .map((c) => ({ course: c, spec: assessmentByCourseKey.get(c.canonicalKey) }))
        .filter((x) => x.spec && Math.min(x.spec.academicDayNumber, maxAcademicDay) === day);

      const onlineCollegeRes = dayCollegeRes.filter(
        (r) => r.resourceType === 'ONLINE_COURSE' || r.resourceType === 'BOOK',
      );
      const codingCollegeRes = dayCollegeRes.filter((r) =>
        ['LEETCODE', 'CODEFORCES', 'CSES', 'CODECHEF', 'HACKERRANK', 'LAB', 'QUIZ', 'OTHER'].includes(
          r.resourceType,
        ),
      );
      const companyCollegeRes = dayCollegeRes.filter((r) => r.resourceType === 'COMPANY_PROBLEM');

      let slotOrder = 1;
      const insertCollegeSlot = async (slot: {
        courseId: number | null;
        startTime: string;
        endTime: string;
        durationMinutes: number;
        itemType: string;
        title: string;
        description: string;
        resources: ParsedResourceItem[];
        sourceTag: 'WORKBOOK_RESOURCE' | 'SYLLABUS_DERIVED' | 'SYSTEM_SUPPLEMENTARY';
      }) => {
        await executeStatement(
          conn,
          `INSERT INTO batch_college_schedule_items
            (batch_id, department_id, course_id, import_id, academic_day_number, scheduled_date,
             start_time, end_time, duration_minutes, slot_order, item_type, title, description,
             resources_json, topics_json, is_system_generated, source_tag, approval_status)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL')`,
          [
            batchId,
            dept.id,
            slot.courseId,
            importId,
            day,
            cal.dateStr,
            slot.startTime,
            slot.endTime,
            slot.durationMinutes,
            slotOrder++,
            slot.itemType,
            slot.title.slice(0, 220),
            slot.description,
            toJsonResourceArray(slot.resources),
            JSON.stringify(dayTopics),
            slot.sourceTag === 'SYSTEM_SUPPLEMENTARY' ? 1 : 0,
            slot.sourceTag,
          ],
        );
        collegeItemsCreated++;
      };

      await insertCollegeSlot({
        courseId: primaryCourseId,
        startTime: '09:15:00',
        endTime: '10:30:00',
        durationMinutes: 75,
        itemType: onlineCollegeRes.length > 0 ? 'ONLINE_COURSE' : 'TOPIC_LEARNING',
        title: primaryCourse
          ? `${primaryCourse.courseName} — Concept & Online Module`
          : `Day ${day} Concept Session`,
        description: dayTopics.join(' | '),
        resources: onlineCollegeRes,
        sourceTag: onlineCollegeRes.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYLLABUS_DERIVED',
      });

      await insertCollegeSlot({
        courseId: primaryCourseId,
        startTime: '10:30:00',
        endTime: '12:50:00',
        durationMinutes: 140,
        itemType:
          codingCollegeRes.some((r) => r.resourceType === 'LAB') ? 'PRACTICAL' : 'CODING_PRACTICE',
        title: `Guided Coding & Practical Lab (${codingCollegeRes.length} workbook problem${codingCollegeRes.length === 1 ? '' : 's'})`,
        description:
          codingCollegeRes.length > 0
            ? `Practice assigned workbook problems for ${dayTopics[0] ?? 'today’s topic'}`
            : `Applied hands-on lab & coding exercises for ${dayTopics[0] ?? 'today’s syllabus'}`,
        resources: codingCollegeRes,
        sourceTag: codingCollegeRes.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYLLABUS_DERIVED',
      });

      if (dueAssessments.length > 0) {
        const { course: assessCourse, spec } = dueAssessments[0]!;
        const assessCourseId = courseIdByKey.get(assessCourse.canonicalKey) ?? null;
        await insertCollegeSlot({
          courseId: assessCourseId,
          startTime: '13:50:00',
          endTime: '15:20:00',
          durationMinutes: spec!.durationMinutes,
          itemType: 'ASSESSMENT',
          title: `Course Assessment: ${assessCourse.courseName}`,
          description: `${assessCourse.assessmentDetails ?? ''}`,
          resources: [],
          sourceTag: 'WORKBOOK_RESOURCE',
        });

        const assessKey = `${dept.id}::${assessCourse.canonicalKey}::${day}`;
        if (!scheduledCourseAssessments.has(assessKey)) {
          scheduledCourseAssessments.add(assessKey);

          const topicId = await ensureTopicIdInTx(conn, assessCourse.courseName);
          const codingToGenerate = Math.min(4, spec!.codingQuestionCount);
          const generatedCodingSpecs: GeneratedCodingProblemSpec[] = [];
          const codingIssues: string[] = [];
          const seenCodingTitles = new Set<string>();

          for (let qIdx = 0; qIdx < codingToGenerate; qIdx++) {
            const diff = qIdx === 0 ? 'EASY' : qIdx === 1 ? 'MEDIUM' : 'HARD';
            const problem = buildOriginalCodingProblem(
              `${assessCourse.courseName}: ${spec!.topicsText ?? ''} [A-${dept.code}-D${day}-Q${qIdx + 1}]`,
              diff,
            );
            codingIssues.push(
              ...validateCodingQuestionSpec(problem, seenCodingTitles, assessCourse.courseName),
            );
            generatedCodingSpecs.push(problem);
          }

          const mcqs =
            spec!.mcqQuestionCount > 0
              ? buildOriginalMcqBatch(
                  [assessCourse.courseName, spec!.topicsText ?? assessCourse.courseName],
                  Math.min(30, spec!.mcqQuestionCount),
                  `${assessCourse.courseName} (${dept.code})`,
                  'TECHNICAL',
                )
              : [];
          const mcqIssues =
            mcqs.length > 0 ? validateMcqBatchSpecs(mcqs, Math.min(30, spec!.mcqQuestionCount)) : [];
          const valResult = summarizeValidationIssues([...codingIssues, ...mcqIssues]);
          if (valResult.validationStatus === 'FLAGGED') flaggedAssessmentsCount++;

          const aRes = await executeStatement(
            conn,
            `INSERT INTO assessments
              (batch_id, department_id, course_id, import_id, assessment_kind, title, description,
               academic_day_number, scheduled_date, duration_minutes, coding_question_count, mcq_question_count,
               passing_criteria, passing_percent, target_percent, proctoring_mode, topics_text, mock_source,
               status, validation_status, validation_issues_json)
             VALUES (?, ?, ?, ?, 'COURSE_ASSESSMENT', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?)`,
            [
              batchId,
              dept.id,
              assessCourseId,
              importId,
              `${assessCourse.courseName} Assessment (${dept.code})`,
              assessCourse.assessmentDetails,
              day,
              cal.dateStr,
              spec!.durationMinutes,
              spec!.codingQuestionCount,
              spec!.mcqQuestionCount,
              spec!.passingCriteria,
              spec!.passingPercent,
              spec!.targetPercent,
              spec!.proctoringMode,
              spec!.topicsText,
              spec!.mockSource,
              valResult.validationStatus,
              valResult.issues.length > 0 ? JSON.stringify(valResult.issues) : null,
            ],
          );
          const assessmentId = Number(aRes.insertId);
          assessmentsScheduled++;

          for (let qIdx = 0; qIdx < generatedCodingSpecs.length; qIdx++) {
            const qId = await insertCodingQuestionInTx(conn, topicId, generatedCodingSpecs[qIdx]!);
            await executeStatement(
              conn,
              'INSERT IGNORE INTO assessment_coding_questions (assessment_id, question_id, slot_order, max_score) VALUES (?, ?, ?, 100)',
              [assessmentId, qId, qIdx + 1],
            );
          }

          if (mcqs.length > 0) {
            const ph = mcqs.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYSTEM', 'APPROVED')").join(', ');
            const paramsArr: unknown[] = [];
            for (const m of mcqs) {
              paramsArr.push(
                topicId,
                batchId,
                assessCourseId,
                assessmentId,
                m.difficulty,
                m.questionText,
                JSON.stringify(m.options),
                m.correctOptionIndex,
                m.explanation,
                m.sourceReference,
              );
            }
            await executeStatement(
              conn,
              `INSERT INTO mcq_questions
                (topic_id, batch_id, course_id, assessment_id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference, created_by_source, review_status)
               VALUES ${ph}`,
              paramsArr,
            );
          }
        }
      } else {
        await insertCollegeSlot({
          courseId: primaryCourseId,
          startTime: '13:50:00',
          endTime: '15:20:00',
          durationMinutes: 90,
          itemType: companyCollegeRes.length > 0 ? 'COMPANY_PROBLEM' : 'CODING_PRACTICE',
          title:
            companyCollegeRes.length > 0
              ? `Company Interview Practice (${companyCollegeRes.length} item${companyCollegeRes.length === 1 ? '' : 's'})`
              : `Problem Solving & Practical Application`,
          description: `Afternoon session focused on ${dayTopics.join('; ')}`,
          resources: companyCollegeRes,
          sourceTag: companyCollegeRes.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYLLABUS_DERIVED',
        });
      }

      await insertCollegeSlot({
        courseId: primaryCourseId,
        startTime: '15:20:00',
        endTime: '16:30:00',
        durationMinutes: 70,
        itemType: 'TOPIC_LEARNING',
        title: `Topic Mastery & Code Walkthrough — Day ${day}`,
        description: `Consolidate Day ${day} concepts: ${dayTopics.join(' | ')}`,
        resources: [],
        sourceTag: 'SYLLABUS_DERIVED',
      });

      const isSaturday = cal.dayOfWeek === 6;
      const isMonthlyDay = day > 0 && (day % 24 === 0 || day === maxAcademicDay);
      const aptCourseId = deptAptitudeCourse
        ? courseIdByKey.get(deptAptitudeCourse.canonicalKey) ?? null
        : null;

      await insertCollegeSlot({
        courseId: aptCourseId,
        startTime: '16:30:00',
        endTime: '17:15:00',
        durationMinutes: 45,
        itemType: 'APTITUDE',
        title: isMonthlyDay
          ? `Monthly Aptitude Mock Test (60 Qs, 60 min) + Daily Drill`
          : isSaturday
            ? `Saturday Aptitude Test (30 Qs, 30 min) + Daily Practice`
            : `23GN04C Aptitude Excellence — Daily 45-min Practice (Day ${day})`,
        description:
          deptAptitudeCourse?.practiceResources ??
          'Daily target: 20 questions (Quant, Reasoning, Verbal, Data Interpretation)',
        resources:
          aptitudeResources.length > 0
            ? [aptitudeResources[day % aptitudeResources.length]!]
            : [],
        sourceTag: deptAptitudeCourse ? 'WORKBOOK_RESOURCE' : 'SYSTEM_SUPPLEMENTARY',
      });

      if (isSaturday && !scheduledAptitudeDates.has(`SAT::${cal.dateStr}`)) {
        scheduledAptitudeDates.add(`SAT::${cal.dateStr}`);
        const aptTopicId = await ensureTopicIdInTx(conn, 'Aptitude Excellence');
        const mcqs = buildOriginalMcqBatch(
          ['Quantitative Aptitude', 'Logical Reasoning', 'Verbal Ability', 'Data Interpretation'],
          30,
          'AMCAT / PrepInsta Aptitude',
          'APTITUDE',
        );
        const valResult = summarizeValidationIssues(validateMcqBatchSpecs(mcqs, 30));
        if (valResult.validationStatus === 'FLAGGED') flaggedAssessmentsCount++;

        const aRes = await executeStatement(
          conn,
          `INSERT INTO assessments
            (batch_id, department_id, course_id, import_id, assessment_kind, title, description,
             academic_day_number, scheduled_date, duration_minutes, coding_question_count, mcq_question_count,
             passing_criteria, passing_percent, target_percent, proctoring_mode, topics_text, mock_source,
             status, validation_status, validation_issues_json)
           VALUES (?, NULL, ?, ?, 'SATURDAY_APTITUDE', ?, ?, ?, ?, 30, 0, 30, '70%', 70.00, 85.00,
                   'College Moodle quiz with Safe Exam Browser, faculty invigilation in the lab',
                   'Quantitative Aptitude, Logical Reasoning, Verbal Ability, Data Interpretation',
                   'AMCAT / PrepInsta', 'PENDING_APPROVAL', ?, ?)`,
          [
            batchId,
            aptCourseId,
            importId,
            `Saturday Aptitude Test — Week ${cal.weekNumber} (Day ${day})`,
            'Weekly Saturday 30-question timed aptitude assessment (30 min). Pass: 70%, Target: 85%.',
            day,
            cal.dateStr,
            valResult.validationStatus,
            valResult.issues.length > 0 ? JSON.stringify(valResult.issues) : null,
          ],
        );
        const assessmentId = Number(aRes.insertId);
        assessmentsScheduled++;
        if (mcqs.length > 0) {
          const ph = mcqs.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYSTEM', 'APPROVED')").join(', ');
          const paramsArr: unknown[] = [];
          for (const m of mcqs) {
            paramsArr.push(
              aptTopicId,
              batchId,
              aptCourseId,
              assessmentId,
              m.difficulty,
              m.questionText,
              JSON.stringify(m.options),
              m.correctOptionIndex,
              m.explanation,
              m.sourceReference,
            );
          }
          await executeStatement(
            conn,
            `INSERT INTO mcq_questions
              (topic_id, batch_id, course_id, assessment_id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference, created_by_source, review_status)
             VALUES ${ph}`,
            paramsArr,
          );
        }
      }

      if (isMonthlyDay && !scheduledAptitudeDates.has(`MON::${cal.dateStr}`)) {
        scheduledAptitudeDates.add(`MON::${cal.dateStr}`);
        const monthIdx = Math.max(1, Math.round(day / 24));
        const aptTopicId = await ensureTopicIdInTx(conn, 'Aptitude Excellence');
        const mcqs = buildOriginalMcqBatch(
          ['Quantitative Aptitude', 'Logical Reasoning', 'Verbal & DI', 'Aptitude Speed Drills'],
          60,
          'AMCAT / PrepInsta Monthly Mock',
          'APTITUDE',
        );
        const valResult = summarizeValidationIssues(validateMcqBatchSpecs(mcqs, 60));
        if (valResult.validationStatus === 'FLAGGED') flaggedAssessmentsCount++;

        const aRes = await executeStatement(
          conn,
          `INSERT INTO assessments
            (batch_id, department_id, course_id, import_id, assessment_kind, title, description,
             academic_day_number, scheduled_date, duration_minutes, coding_question_count, mcq_question_count,
             passing_criteria, passing_percent, target_percent, proctoring_mode, topics_text, mock_source,
             status, validation_status, validation_issues_json)
           VALUES (?, NULL, ?, ?, 'MONTHLY_APTITUDE_MOCK', ?, ?, ?, ?, 60, 0, 60, '70% (Target 85%)', 70.00, 85.00,
                   'College Moodle quiz with Safe Exam Browser, faculty invigilation in the lab',
                   'Full-length Quantitative, Reasoning, Verbal & Data Interpretation Mock',
                   'AMCAT / PrepInsta', 'PENDING_APPROVAL', ?, ?)`,
          [
            batchId,
            aptCourseId,
            importId,
            `Monthly Aptitude Mock Test #${monthIdx} (Day ${day})`,
            'Monthly 60-question comprehensive mock test (60 min) sourced from AMCAT/PrepInsta patterns. Pass: 70%, Target: 85%.',
            day,
            cal.dateStr,
            valResult.validationStatus,
            valResult.issues.length > 0 ? JSON.stringify(valResult.issues) : null,
          ],
        );
        const assessmentId = Number(aRes.insertId);
        assessmentsScheduled++;
        if (mcqs.length > 0) {
          const ph = mcqs.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYSTEM', 'APPROVED')").join(', ');
          const paramsArr: unknown[] = [];
          for (const m of mcqs) {
            paramsArr.push(
              aptTopicId,
              batchId,
              aptCourseId,
              assessmentId,
              m.difficulty,
              m.questionText,
              JSON.stringify(m.options),
              m.correctOptionIndex,
              m.explanation,
              m.sourceReference,
            );
          }
          await executeStatement(
            conn,
            `INSERT INTO mcq_questions
              (topic_id, batch_id, course_id, assessment_id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference, created_by_source, review_status)
             VALUES ${ph}`,
            paramsArr,
          );
        }
      }

      const homeOnline = dayHomeRes.filter(
        (r) => r.resourceType === 'ONLINE_COURSE' || r.resourceType === 'BOOK',
      );
      const homeCoding = dayHomeRes.filter((r) =>
        ['LEETCODE', 'CODEFORCES', 'CSES', 'CODECHEF', 'HACKERRANK', 'LAB', 'QUIZ', 'OTHER'].includes(
          r.resourceType,
        ),
      );
      const homeCompany = dayHomeRes.filter((r) => r.resourceType === 'COMPANY_PROBLEM');

      const totalHomeMinutes = 330;
      const hspRes = await executeStatement(
        conn,
        `INSERT INTO home_study_plans
          (batch_id, department_id, import_id, academic_day_number, scheduled_date, total_minutes, syllabus_topics_json, approval_status)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL')`,
        [
          batchId,
          dept.id,
          importId,
          day,
          cal.dateStr,
          totalHomeMinutes,
          JSON.stringify(dayTopics),
        ],
      );
      const homePlanId = Number(hspRes.insertId);
      homeStudyPlansCreated++;

      const homeTasks: Array<{
        taskType: string;
        title: string;
        description: string;
        topicName: string;
        durationMinutes: number;
        resources: ParsedResourceItem[];
        sourceTag: 'WORKBOOK_RESOURCE' | 'SYLLABUS_DERIVED' | 'SYSTEM_SUPPLEMENTARY';
      }> = [
        {
          taskType: 'REVISION',
          title: `Revise Day ${day} College Concepts & Notes`,
          description: `Consolidate class notes, key edge cases, and complexity tradeoffs for: ${dayTopics.join('; ')}`,
          topicName: dayTopics[0] ?? `Day ${day} Topic`,
          durationMinutes: 60,
          resources: [],
          sourceTag: 'SYLLABUS_DERIVED',
        },
        {
          taskType: 'ONLINE_RESOURCE',
          title:
            homeOnline.length > 0
              ? `Evening Online Course Study (${homeOnline.length} workbook resource${homeOnline.length === 1 ? '' : 's'})`
              : `[System Supplementary] Additional Concept Review`,
          description:
            homeOnline.length > 0
              ? `Watch/read supplementary workbook lectures reinforcing Day ${day}.`
              : `Generated supplementary reading on today's syllabus.`,
          topicName: dayTopics[0] ?? `Day ${day} Topic`,
          durationMinutes: 60,
          resources: homeOnline,
          sourceTag: homeOnline.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYSTEM_SUPPLEMENTARY',
        },
        {
          taskType: 'CODING_PROBLEM',
          title:
            homeCoding.length > 0
              ? `Independent Coding Practice (${homeCoding.length} workbook problem${homeCoding.length === 1 ? '' : 's'})`
              : `[System Supplementary] Additional Coding Implementation Drill`,
          description:
            homeCoding.length > 0
              ? `Solve evening problem set (distinct from morning college set) for ${dayTopics[0] ?? 'today'}.`
              : `Generated supplementary coding drill on today's syllabus.`,
          topicName: dayTopics[0] ?? `Day ${day} Topic`,
          durationMinutes: 90,
          resources: homeCoding,
          sourceTag: homeCoding.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYSTEM_SUPPLEMENTARY',
        },
        {
          taskType: 'COMPANY_PROBLEM',
          title:
            homeCompany.length > 0
              ? `Company Interview Problem Prep (${homeCompany.length} problem${homeCompany.length === 1 ? '' : 's'})`
              : `[System Supplementary] Interview Variant Practice`,
          description:
            homeCompany.length > 0
              ? `Solve company-reported interview problems tied to today's topic.`
              : `Generated supplementary interview-style follow-up practice on today's syllabus.`,
          topicName: dayTopics[0] ?? `Day ${day} Topic`,
          durationMinutes: 60,
          resources: homeCompany,
          sourceTag: homeCompany.length > 0 ? 'WORKBOOK_RESOURCE' : 'SYSTEM_SUPPLEMENTARY',
        },
        {
          taskType: 'CONCEPTUAL_MCQ',
          title: `[System Supplementary] Conceptual MCQs & Aptitude Quick Check`,
          description: `Generated conceptual verification questions & error log review strictly on Day ${day} topics.`,
          topicName: dayTopics[0] ?? `Day ${day} Topic`,
          durationMinutes: 60,
          resources: [],
          sourceTag: 'SYSTEM_SUPPLEMENTARY',
        },
      ];

      if (homeTasks.length > 0) {
        const htPh = homeTasks.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
        const htParams: unknown[] = [];
        for (let idx = 0; idx < homeTasks.length; idx++) {
          const ht = homeTasks[idx]!;
          htParams.push(
            homePlanId,
            batchId,
            dept.id,
            primaryCourseId,
            day,
            idx + 1,
            ht.taskType,
            ht.title.slice(0, 220),
            ht.description,
            ht.topicName.slice(0, 200),
            ht.durationMinutes,
            toJsonResourceArray(ht.resources),
            ht.sourceTag,
          );
        }
        await executeStatement(
          conn,
          `INSERT INTO home_study_tasks
            (home_study_plan_id, batch_id, department_id, course_id, academic_day_number, task_order,
             task_type, title, description, topic_name, duration_minutes, resources_json, source_tag)
           VALUES ${htPh}`,
          htParams,
        );
      }
    }
  }

  // 5. Auto-Generate Weekly Sunday Coding Contests for EVERY actual calendar Sunday week
  let weeklyContestsGenerated = 0;
  for (const win of sundayWindows) {
    const existingWeekContest = await queryRows<RowDataPacket>(
      conn,
      'SELECT id FROM contests WHERE batch_id = ? AND week_number = ? AND deleted_at IS NULL LIMIT 1',
      [batchId, win.weekNumber],
    );
    if (existingWeekContest.length > 0) continue;

    const weekTopicsSet = new Set<string>();
    for (let d = win.academicDayStart; d <= win.academicDayEnd; d++) {
      const s = batchTopicsByDay.get(d);
      if (s) for (const t of s) weekTopicsSet.add(t);
    }
    const weekTopics = Array.from(weekTopicsSet);
    const primaryWeekTopic = weekTopics[0] ?? `Week ${win.weekNumber} Core Curriculum`;

    const sundayDate = win.sundayDateObj;
    const mondayAfter = addDaysUtc(sundayDate, 1);

    const startTime = new Date(sundayDate.getTime() + 9 * 3600_000);
    const endTime = new Date(sundayDate.getTime() + 21 * 3600_000);
    const leaderboardPublishAt = new Date(mondayAfter.getTime());

    const topicId = await ensureTopicIdInTx(
      conn,
      primaryWeekTopic.split(':')[0] ?? primaryWeekTopic,
    );
    const difficultySlots: Array<'EASY' | 'MEDIUM' | 'HARD'> = [
      'EASY',
      'EASY',
      'MEDIUM',
      'MEDIUM',
      'HARD',
      'HARD',
    ];

    const codingSpecs: GeneratedCodingProblemSpec[] = [];
    const seenCodingTitles = new Set<string>();
    const contestValidationIssues: string[] = [];

    for (let sIdx = 0; sIdx < difficultySlots.length; sIdx++) {
      const diff = difficultySlots[sIdx]!;
      const topicForSlot = weekTopics[sIdx % Math.max(1, weekTopics.length)] ?? primaryWeekTopic;
      const spec = buildOriginalCodingProblem(
        `${topicForSlot} [W${win.weekNumber}-S${sIdx + 1}]`,
        diff,
      );
      contestValidationIssues.push(
        ...validateCodingQuestionSpec(spec, seenCodingTitles, topicForSlot),
      );
      codingSpecs.push(spec);
    }

    const mcqs = buildOriginalMcqBatch(
      weekTopics.length > 0 ? weekTopics : [primaryWeekTopic],
      WEEKLY_AUTO_CONTEST_COMPOSITION.TOTAL_MCQ_QUESTIONS,
      `Week ${win.weekNumber} Syllabus`,
      'TECHNICAL',
    );
    contestValidationIssues.push(
      ...validateMcqBatchSpecs(mcqs, WEEKLY_AUTO_CONTEST_COMPOSITION.TOTAL_MCQ_QUESTIONS),
    );

    const valResult = summarizeValidationIssues(contestValidationIssues);
    if (valResult.validationStatus === 'FLAGGED') flaggedContestsCount++;

    const cRes = await executeStatement(
      conn,
      `INSERT INTO contests
        (batch_id, week_number, academic_day_start, academic_day_end, title, description, status,
         start_time, end_time, easy_count, mcq_count, is_auto_generated, leaderboard_publish_at,
         validation_status, validation_issues_json, created_by_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
      [
        batchId,
        win.weekNumber,
        win.academicDayStart,
        win.academicDayEnd,
        `Week ${win.weekNumber} Sunday Coding & Concept Contest (Days ${win.academicDayStart}–${win.academicDayEnd})`,
        `Sunday ${win.sundayDateStr} • Topics covered: ${weekTopics.slice(0, 4).join(' • ').slice(0, 420)}`,
        CONTEST_STATUS.PENDING_APPROVAL,
        startTime,
        endTime,
        WEEKLY_AUTO_CONTEST_COMPOSITION.REQUIRED_EASY_COUNT,
        WEEKLY_AUTO_CONTEST_COMPOSITION.TOTAL_MCQ_QUESTIONS,
        leaderboardPublishAt,
        valResult.validationStatus,
        valResult.issues.length > 0 ? JSON.stringify(valResult.issues) : null,
        actorId,
      ],
    );
    const contestId = Number(cRes.insertId);
    weeklyContestsGenerated++;

    for (let sIdx = 0; sIdx < codingSpecs.length; sIdx++) {
      const qId = await insertCodingQuestionInTx(conn, topicId, codingSpecs[sIdx]!);
      await executeStatement(
        conn,
        'INSERT INTO contest_questions (contest_id, question_id, slot_order, max_score) VALUES (?, ?, ?, 100)',
        [contestId, qId, sIdx + 1],
      );
    }

    if (mcqs.length > 0) {
      const mPh = mcqs.map(() => "(?, ?, ?, ?, ?, ?, ?, ?, ?, 'SYSTEM', 'APPROVED')").join(', ');
      const mParams: unknown[] = [];
      for (const m of mcqs) {
        mParams.push(
          topicId,
          batchId,
          contestId,
          m.difficulty,
          m.questionText,
          JSON.stringify(m.options),
          m.correctOptionIndex,
          m.explanation,
          m.sourceReference,
        );
      }
      await executeStatement(
        conn,
        `INSERT INTO mcq_questions
          (topic_id, batch_id, contest_id, difficulty, question_text, options_json, correct_option_index, explanation, source_reference, created_by_source, review_status)
         VALUES ${mPh}`,
        mParams,
      );
    }
  }

  return {
    resourcesExtracted,
    collegeItemsCreated,
    homeStudyPlansCreated,
    assessmentsScheduled,
    weeklyContestsGenerated,
    flaggedAssessmentsCount,
    flaggedContestsCount,
    maxAcademicDay,
    computedEndDate,
  };
}
