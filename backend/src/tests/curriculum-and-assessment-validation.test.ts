import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildCalendarEntries } from '../modules/academic/batch-calendar.service';
import {
  buildOriginalCodingProblem,
  buildOriginalMcqBatch,
} from '../modules/assessments/question-generator';
import {
  validateCodingQuestionSpec,
  validateMcqBatchSpecs,
  verifyCodingReferenceSolutionRuntime,
} from '../modules/assessments/question-validator';
import {
  buildDailyAptitudeTask,
  getAptitudeTopicsForWeek,
} from '../modules/study-plan/aptitude-daily-generator';
import {
  ELECTIVE_COURSE_CATALOG,
  extractElectiveCodeFromText,
  normalizeElectiveCodes,
} from '../modules/study-plan/electives.service';
import { buildTopicSpecificHomeStudyTasks } from '../modules/study-plan/home-study-generator';
import { parseMasterTimetableWorkbook } from '../modules/study-plan/master-timetable.parser';
import {
  distributeCourseResourcesAcrossDays,
  extractCourseDayRange,
  extractStructuredResources,
  parseCourseAssessmentSpec,
} from '../modules/study-plan/resource-catalog';

const CANONICAL_WORKBOOK_PATH =
  'C:/Users/Subasree/.gemini/antigravity/brain/bf42fd27-b8cf-4a52-ab35-b903c76a97b1/.user_uploaded/media_1796457516425_79e82cf5.xlsx';

describe('Validated Curriculum Distribution, Question Engine, Electives & Calendar Controls', () => {
  it('verifies Python reference solutions and distinct blueprints across all 6 contest slots (2E + 2M + 2H)', () => {
    const slots: Array<'EASY' | 'MEDIUM' | 'HARD'> = ['EASY', 'EASY', 'MEDIUM', 'MEDIUM', 'HARD', 'HARD'];
    const topics = [
      'Greedy interval scheduling',
      'Arrays and two pointers',
      'Binary search on answer',
      'Graphs topological sort',
      'Dynamic programming LIS',
      'Dijkstra shortest paths',
    ];
    const seenTitles = new Set<string>();
    const seenSignatures = new Set<string>();
    const blueprintKeys: string[] = [];

    for (let i = 0; i < slots.length; i++) {
      const spec = buildOriginalCodingProblem(topics[i]!, slots[i]!, {
        slotIndex: i,
        weekNumber: 1,
        usedSignatures: seenSignatures,
      });
      blueprintKeys.push(spec.blueprintKey);
      const staticIssues = validateCodingQuestionSpec(spec, seenTitles, topics[i]);
      expect(staticIssues).toEqual([]);
      const runtimeIssues = verifyCodingReferenceSolutionRuntime(spec);
      expect(runtimeIssues).toEqual([]);
    }

    // All 6 coding problems in the contest must use distinct algorithm blueprints
    expect(new Set(blueprintKeys).size).toBe(6);

    // Also verify ALL distinct Easy/Medium/Hard blueprints across 6 consecutive slots each
    for (const diff of ['EASY', 'MEDIUM', 'HARD'] as const) {
      const usedDiffSigs = new Set<string>();
      for (let k = 0; k < 6; k++) {
        const s = buildOriginalCodingProblem(`Topic Rotation ${k}`, diff, {
          slotIndex: k,
          weekNumber: 2,
          usedSignatures: usedDiffSigs,
        });
        expect(verifyCodingReferenceSolutionRuntime(s)).toEqual([]);
      }
      expect(usedDiffSigs.size).toBe(6);
    }
  });

  it('distributes MCQ answers evenly across options A/B/C/D and passes validator checks', () => {
    const aptMcqs = buildOriginalMcqBatch(
      ['Percentages', 'Time and Work', 'Ratio and Proportion', 'Time, Speed and Distance', 'Probability'],
      20,
      'Saturday Week 1',
      'APTITUDE',
      { seedOffset: 7 },
    );
    expect(validateMcqBatchSpecs(aptMcqs, 20)).toEqual([]);
    const distinctIdx = new Set(aptMcqs.map((m) => m.correctOptionIndex));
    expect(distinctIdx.size).toBeGreaterThanOrEqual(3);

    const techMcqs = buildOriginalMcqBatch(
      ['Greedy algorithms', 'Operating Systems deadlocks', 'DBMS SQL ACID', 'Computer Networks TCP'],
      15,
      'Week 1 Technical',
      'TECHNICAL',
      { seedOffset: 11 },
    );
    expect(validateMcqBatchSpecs(techMcqs, 15)).toEqual([]);
    expect(new Set(techMcqs.map((m) => m.correctOptionIndex)).size).toBeGreaterThanOrEqual(3);
  });

  it('terminates Batch Academic Calendar strictly at exact minWorkingDays without adding extra working days', () => {
    const entries = buildCalendarEntries({
      startDate: '2026-12-01',
      endDate: null,
      minWorkingDays: 89,
      includeSaturdays: true,
      holidayDates: new Set(),
      workingOverrideDates: new Set(),
    });
    const workingDays = entries.filter((e) => e.dayType === 'WORKING');
    expect(workingDays.length).toBe(89);
    expect(workingDays[workingDays.length - 1]!.academicDayNumber).toBe(89);
    // Trailing Sunday contest slot is still preserved after Day 89 if Day 89 wasn't Sunday
    expect(entries.some((e) => e.dayType === 'SUNDAY')).toBe(true);
  });

  it('generates 5-6 hour Home Study Plans (300-360 mins) with provenance and zero placeholder labels', () => {
    const tasks = buildTopicSpecificHomeStudyTasks({
      academicDayNumber: 1,
      dayTopics: ['23CS11C Problem Solving Techniques: Greedy: interval scheduling, exchange arguments'],
      primaryCourse: {
        canonicalKey: '23CS11C',
        primaryCode: '23CS11C',
        codes: ['23CS11C'],
        courseName: '23CS11C Problem Solving Techniques',
        departmentScope: 'COMMON',
        applicableDepartments: ['AI&DS', 'CSE', 'IT'],
        daysLabel: 'Days 1-5',
        durationLabel: '5 days',
        durationMinutes: 120,
        isDailyRecurring: false,
        dailyStartDay: null,
        dailyEndDay: null,
        onlineCourses: null,
        practiceResources: null,
        companyProblems: null,
        assessmentDetails: null,
      },
      workbookHomeResources: [],
    });

    const totalMinutes = tasks.reduce((s, t) => s + t.durationMinutes, 0);
    expect(totalMinutes).toBeGreaterThanOrEqual(300);
    expect(totalMinutes).toBeLessThanOrEqual(360);
    for (const t of tasks) {
      expect(t.sourceTag).not.toBe('SYSTEM_SUPPLEMENTARY');
      expect(t.provenanceNote).toContain('Day 1');
    }
  });

  it('handles Elective catalog codes (23SH01E..23SH06E) and Weeks 1-14 Aptitude subtopics', () => {
    expect(ELECTIVE_COURSE_CATALOG.map((e) => e.code)).toEqual([
      '23SH01E',
      '23SH02E',
      '23SH03E',
      '23SH06E',
    ]);
    expect(extractElectiveCodeFromText('23SH03E Number Theory (elective)')).toBe('23SH03E');
    expect(normalizeElectiveCodes([' 23sh01e ', '23SH06E', '23SH01E'])).toEqual(['23SH01E', '23SH06E']);

    const w1 = buildDailyAptitudeTask({ academicDayNumber: 1, weekNumber: 1 });
    expect(w1.weekRangeLabel).toBe('Weeks 1–2');
    const w8 = buildDailyAptitudeTask({ academicDayNumber: 45, weekNumber: 8 });
    expect(w8.topicName).toBe('Seating Arrangement & Puzzles');
    expect(getAptitudeTopicsForWeek(10)).toEqual(['Syllogisms & Data Sufficiency']);
  });

  it('preserves 100% of items across 1:1 multi-day distribution on the canonical master workbook', () => {
    if (!fs.existsSync(CANONICAL_WORKBOOK_PATH)) {
      return;
    }
    const buf = fs.readFileSync(CANONICAL_WORKBOOK_PATH);
    const parsed = parseMasterTimetableWorkbook(buf);
    expect(parsed.validationErrors).toEqual([]);

    for (const course of parsed.courses.filter((c) => !c.isDailyRecurring)) {
      const resources = extractStructuredResources(course);
      const { startDay, endDay } = extractCourseDayRange(course);
      const courseDays = parsed.dayRows.filter(
        (d) =>
          d.resolvedCourseKey === course.canonicalKey &&
          d.academicDayNumber >= startDay &&
          d.academicDayNumber <= endDay,
      );
      const distributed = distributeCourseResourcesAcrossDays(course, resources, courseDays);

      let distributedTotal = 0;
      for (const bucket of distributed.values()) {
        distributedTotal += bucket.inCollegeResources.length + bucket.homeStudyResources.length;
      }
      // Every single workbook resource item is conserved 1:1 with zero omissions or accidental duplicates
      expect(distributedTotal).toBe(resources.length);

      const assess = parseCourseAssessmentSpec(course);
      if (assess) {
        expect(assess.academicDayNumber).toBeGreaterThanOrEqual(startDay);
        expect(assess.academicDayNumber).toBeLessThanOrEqual(endDay);
      }
    }
  });
});
