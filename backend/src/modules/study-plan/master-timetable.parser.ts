import * as XLSX from 'xlsx';

import { deriveNameFromEmail } from '../students/student-identity';

export interface ParsedMasterCourse {
  canonicalKey: string;
  primaryCode: string | null;
  codes: string[];
  courseName: string;
  rawCourseName: string;
  departmentScope: string; // 'COMMON' | 'AI&DS' | 'IT' | 'CSE' | ...
  applicableDepartments: string[];
  daysLabel: string;
  durationLabel: string;
  durationMinutes: number;
  isDailyRecurring: boolean;
  dailyStartDay: number | null;
  dailyEndDay: number | null;
  onlineCourses: string | null;
  practiceResources: string | null;
  companyProblems: string | null;
  assessmentDetails: string | null;
}

export interface ParsedMasterDayRow {
  sheetName: string;
  sheetRowNumber: number;
  academicDayNumber: number;
  rawCourseLabel: string;
  topicAndActivity: string;
  resolvedCourseKey: string;
  departmentScope: string;
  applicableDepartments: string[];
}

export interface ParsedWorkbookStudentRow {
  sheetName: string;
  sheetRowNumber: number;
  rollNumber: string;
  email: string;
  fullName: string;
  departmentCode: string | null;
  phone: string | null;
}

export interface ParsedMasterWorkbook {
  workbookTitle: string | null;
  sheets: string[];
  applicableDepartments: string[];
  courses: ParsedMasterCourse[];
  dayRows: ParsedMasterDayRow[];
  studentRows: ParsedWorkbookStudentRow[];
  validationErrors: string[];
}

const COURSE_CODE_REGEX = /\b\d{2}[A-Z]{2,4}\d{2}[A-Z]?\b/gi;

export function normalizeDeptToken(raw: string): string | null {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, ' ');
  if (!cleaned) return null;
  if (
    cleaned === 'AI&DS' ||
    cleaned === 'AI & DS' ||
    cleaned === 'AIDS' ||
    cleaned.includes('AI & DATA SCIENCE') ||
    cleaned.includes('AI&DATA SCIENCE') ||
    cleaned.includes('ARTIFICIAL INTELLIGENCE')
  ) {
    return 'AI&DS';
  }
  if (
    cleaned === 'CSE' ||
    cleaned.includes('COMPUTER SCIENCE AND ENGINEERING') ||
    cleaned.includes('COMPUTER SCIENCE')
  ) {
    return 'CSE';
  }
  if (cleaned === 'IT' || cleaned.includes('INFORMATION TECHNOLOGY')) {
    return 'IT';
  }
  const codeMatch = cleaned.match(/\b([A-Z]{2,8})\b/);
  return codeMatch ? codeMatch[1]! : null;
}

function detectDepartmentsInBanner(text: string): string[] {
  const found = new Set<string>();
  const upper = text.toUpperCase();
  if (upper.includes('AI&DS') || upper.includes('AI & DATA SCIENCE') || upper.includes('AIDS')) {
    found.add('AI&DS');
  }
  if (/\bCSE\b/.test(upper) || upper.includes('COMPUTER SCIENCE')) {
    found.add('CSE');
  }
  if (/\bIT\b/.test(upper) || upper.includes('INFORMATION TECHNOLOGY')) {
    found.add('IT');
  }
  const genericDeptMatch = upper.match(/^([A-Z&]{2,10})\s*:\s*DEPARTMENT COURSES/i);
  if (genericDeptMatch) {
    const token = normalizeDeptToken(genericDeptMatch[1]!);
    if (token) found.add(token);
  }
  return Array.from(found);
}

function extractCourseCodes(raw: string): string[] {
  const matches = raw.match(COURSE_CODE_REGEX) ?? [];
  return Array.from(new Set(matches.map((m) => m.toUpperCase())));
}

function cleanCourseTitle(raw: string): string {
  return raw
    .replace(/\b\d{2}[A-Z]{2,4}\d{2}[A-Z]?\b/gi, '')
    .replace(/\s*\/\s*/g, ' ')
    .replace(/\((?:elective|c\+\+|all common courses|it|cse|ai&ds)\)/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeMatchText(raw: string): string {
  return cleanCourseTitle(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseDurationMinutes(durationLabel: string): number {
  const minMatch = durationLabel.match(/(\d+)\s*min/i);
  if (minMatch) return Math.max(10, Number(minMatch[1]));
  const hrMatch = durationLabel.match(/(\d+)\s*hr/i);
  if (hrMatch) return Math.max(15, Number(hrMatch[1]) * 60);
  return 180; // Default daily study block for multi-day courses
}

function parseDailyRange(daysLabel: string): { isDaily: boolean; start: number | null; end: number | null } {
  if (!/daily/i.test(daysLabel)) {
    return { isDaily: false, start: null, end: null };
  }
  const rangeMatch = daysLabel.match(/(\d+)\s*-\s*(\d+)/);
  if (rangeMatch) {
    return {
      isDaily: true,
      start: Number(rangeMatch[1]),
      end: Number(rangeMatch[2]),
    };
  }
  return { isDaily: true, start: 1, end: 89 };
}

export function parseMasterTimetableWorkbook(
  buffer: Buffer,
  batchDepartmentCodes?: string[],
): ParsedMasterWorkbook {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false, cellText: true });
  const sheets = workbook.SheetNames;
  const validationErrors: string[] = [];

  if (sheets.length === 0) {
    return {
      workbookTitle: null,
      sheets: [],
      applicableDepartments: [],
      courses: [],
      dayRows: [],
      studentRows: [],
      validationErrors: ['Uploaded workbook contains no sheets'],
    };
  }

  let workbookTitle: string | null = null;
  const allDetectedDepts = new Set<string>();
  const courses: ParsedMasterCourse[] = [];
  const courseByKey = new Map<string, ParsedMasterCourse>();
  const studentRows: ParsedWorkbookStudentRow[] = [];

  // Temporary raw day blocks before final scope resolution
  const rawDayBlocks: Array<{
    sheetName: string;
    sheetHintDepts: string[];
    rows: Array<{ sheetRowNumber: number; academicDayNumber: number; rawCourseLabel: string; topicAndActivity: string }>;
  }> = [];

  for (const sheetName of sheets) {
    const sheet = workbook.Sheets[sheetName]!;
    const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });

    const sheetHintDepts = detectDepartmentsInBanner(sheetName);
    for (const d of sheetHintDepts) allDetectedDepts.add(d);

    let currentCatalogScope: string | null = sheetHintDepts.length === 1 ? sheetHintDepts[0]! : null;
    let currentCatalogDepts: string[] =
      sheetHintDepts.length > 0 ? sheetHintDepts : [];
    let mode: 'NONE' | 'CATALOG' | 'DAY_TABLE' | 'STUDENT_LIST' = 'NONE';
    let studentColIdx: {
      email: number;
      fullName: number;
      rollNumber: number;
      department: number;
      phone: number;
    } | null = null;
    let currentDayBlockRows: Array<{
      sheetRowNumber: number;
      academicDayNumber: number;
      rawCourseLabel: string;
      topicAndActivity: string;
    }> = [];

    const flushDayBlock = () => {
      if (currentDayBlockRows.length > 0) {
        rawDayBlocks.push({
          sheetName,
          sheetHintDepts,
          rows: currentDayBlockRows,
        });
        currentDayBlockRows = [];
      }
    };

    for (let rIdx = 0; rIdx < grid.length; rIdx++) {
      const row = (grid[rIdx] ?? []).map((cell) => String(cell ?? '').trim());
      const c0 = row[0] ?? '';
      const c1 = row[1] ?? '';
      const c2 = row[2] ?? '';
      const nonEmpty = row.some((v) => v.length > 0);

      if (!nonEmpty) {
        if (mode === 'DAY_TABLE') flushDayBlock();
        mode = 'NONE';
        continue;
      }

      if (!workbookTitle && /master timetable/i.test(c0)) {
        workbookTitle = c0;
        for (const d of detectDepartmentsInBanner(c0)) allDetectedDepts.add(d);
      }

      // Detect Course Catalog Header
      if (/^days$/i.test(c0) && /^course name$/i.test(c1)) {
        flushDayBlock();
        mode = 'CATALOG';
        continue;
      }

      // Detect Day-Wise Syllabus Header
      if (/^day$/i.test(c0) && /^course$/i.test(c1) && /topic/i.test(c2)) {
        flushDayBlock();
        mode = 'DAY_TABLE';
        continue;
      }

      // Detect Student List Table Header (e.g. Email | Name | Roll No | Department | Phone)
      const lowerCells = row.map((v) => v.toLowerCase());
      const emailIdx = lowerCells.findIndex((h) => /\b(e-?mail|mail)\b/.test(h));
      const nameIdx = lowerCells.findIndex((h) => /\b(full\s*name|student\s*name|name)\b/.test(h));
      if (emailIdx >= 0 && !/course name/i.test(c1) && !/^days?$/i.test(c0)) {
        flushDayBlock();
        mode = 'STUDENT_LIST';
        studentColIdx = {
          email: emailIdx,
          fullName: nameIdx,
          rollNumber: lowerCells.findIndex((h) => /\b(roll|reg|register|usn|id)\b/.test(h)),
          department: lowerCells.findIndex((h) => /\b(dept|department|branch)\b/.test(h)),
          phone: lowerCells.findIndex((h) => /\b(phone|mobile|contact)\b/.test(h)),
        };
        continue;
      }

      // Detect Section Banners (e.g., "Common Courses for AI&DS, CSE and IT ...", "AI & Data Science: Department Courses ...")
      const isSectionBanner =
        c1 === '' &&
        c2 === '' &&
        (/common courses/i.test(c0) || /department courses/i.test(c0));
      if (isSectionBanner) {
        flushDayBlock();
        mode = 'NONE';
        const bannerDepts = detectDepartmentsInBanner(c0);
        for (const d of bannerDepts) allDetectedDepts.add(d);
        if (/common courses/i.test(c0)) {
          currentCatalogScope = 'COMMON';
          currentCatalogDepts = bannerDepts.length > 0 ? bannerDepts : ['AI&DS', 'CSE', 'IT'];
        } else if (bannerDepts.length === 1) {
          currentCatalogScope = bannerDepts[0]!;
          currentCatalogDepts = [bannerDepts[0]!];
        } else if (bannerDepts.length > 1) {
          currentCatalogScope = 'COMMON';
          currentCatalogDepts = bannerDepts;
        }
        continue;
      }

      if (mode === 'CATALOG') {
        // Skip unrelated header-like rows
        if (!c0 || !c1) continue;
        const codes = extractCourseCodes(c1);
        const primaryCode = codes[0] ?? null;
        const scope = currentCatalogScope ?? 'COMMON';
        const applicableDepts =
          currentCatalogDepts.length > 0
            ? currentCatalogDepts
            : Array.from(allDetectedDepts.size > 0 ? allDetectedDepts : ['AI&DS', 'CSE', 'IT']);

        const cleanTitle = cleanCourseTitle(c1) || c1;
        const baseKey = primaryCode ?? normalizeMatchText(c1);
        const canonicalKey = `${scope}::${baseKey}`;
        const daily = parseDailyRange(c0);

        const course: ParsedMasterCourse = {
          canonicalKey,
          primaryCode,
          codes,
          courseName: cleanTitle,
          rawCourseName: c1,
          departmentScope: scope,
          applicableDepartments: applicableDepts,
          daysLabel: c0,
          durationLabel: c2,
          durationMinutes: parseDurationMinutes(c2),
          isDailyRecurring: daily.isDaily,
          dailyStartDay: daily.start,
          dailyEndDay: daily.end,
          onlineCourses: row[3] ? row[3] : null,
          practiceResources: row[4] ? row[4] : null,
          companyProblems: row[5] ? row[5] : null,
          assessmentDetails: row[6] ? row[6] : null,
        };

        if (!courseByKey.has(canonicalKey)) {
          courseByKey.set(canonicalKey, course);
          courses.push(course);
        }
        continue;
      }

      if (mode === 'DAY_TABLE') {
        const dayNum = Number(c0.replace(/[^0-9]/g, ''));
        if (!Number.isInteger(dayNum) || dayNum <= 0 || !c1 || !c2) {
          validationErrors.push(
            `Sheet "${sheetName}" row ${rIdx + 1}: invalid day/course/topic entry ("${c0}", "${c1}", "${c2}")`,
          );
          continue;
        }
        currentDayBlockRows.push({
          sheetRowNumber: rIdx + 1,
          academicDayNumber: dayNum,
          rawCourseLabel: c1,
          topicAndActivity: c2,
        });
      }

      if (mode === 'STUDENT_LIST' && studentColIdx) {
        const email = (row[studentColIdx.email] ?? '').trim().toLowerCase();
        const rawCellName =
          studentColIdx.fullName >= 0 ? (row[studentColIdx.fullName] ?? '').trim() : '';
        const fullName =
          rawCellName.length >= 2
            ? rawCellName
            : email
              ? deriveNameFromEmail(email)
              : '';
        const rawRoll =
          studentColIdx.rollNumber >= 0 ? (row[studentColIdx.rollNumber] ?? '').trim() : '';
        const rawDept =
          studentColIdx.department >= 0 ? (row[studentColIdx.department] ?? '').trim() : '';
        const phone =
          studentColIdx.phone >= 0 ? (row[studentColIdx.phone] ?? '').trim() || null : null;
        if (!email && !fullName) continue;
        const normDept = rawDept
          ? normalizeDeptToken(rawDept) ?? rawDept.trim().toUpperCase()
          : sheetHintDepts.length === 1
            ? sheetHintDepts[0]!
            : null;
        const derivedFromEmail = (email.split('@')[0] ?? '').replace(/[^A-Za-z0-9_-]/g, '');
        studentRows.push({
          sheetName,
          sheetRowNumber: rIdx + 1,
          rollNumber: derivedFromEmail || rawRoll,
          email,
          fullName,
          departmentCode: normDept,
          phone,
        });
      }
    }

    flushDayBlock();
  }

  // Helper to match a course label against parsed catalog (preferring a specific scope if provided)
  const findMatchingCourses = (label: string, preferredScope?: string): ParsedMasterCourse[] => {
    const labelCodes = extractCourseCodes(label);
    const labelNorm = normalizeMatchText(label);

    const candidates = courses.filter((c) => {
      if (labelCodes.length > 0 && c.codes.some((code) => labelCodes.includes(code))) {
        return true;
      }
      if (labelNorm && normalizeMatchText(c.rawCourseName) === labelNorm) {
        return true;
      }
      if (labelNorm && normalizeMatchText(c.courseName) === labelNorm) {
        return true;
      }
      return false;
    });

    if (preferredScope) {
      const scoped = candidates.filter((c) => c.departmentScope === preferredScope);
      if (scoped.length > 0) return scoped;
    }
    return candidates;
  };

  // Resolve each Day-wise block's department scope from unambiguous courses inside that block (or sheet name)
  const dayRows: ParsedMasterDayRow[] = [];
  const defaultCommonDepts =
    batchDepartmentCodes && batchDepartmentCodes.length > 0
      ? batchDepartmentCodes
      : allDetectedDepts.size > 0
        ? Array.from(allDetectedDepts)
        : ['AI&DS', 'CSE', 'IT'];

  for (const block of rawDayBlocks) {
    let blockScope: string | null =
      block.sheetHintDepts.length === 1 ? block.sheetHintDepts[0]! : null;

    if (!blockScope) {
      const scopeCounts = new Map<string, number>();
      for (const r of block.rows) {
        const matches = findMatchingCourses(r.rawCourseLabel);
        // Unambiguous single-course match determines the block's department scope
        if (matches.length === 1) {
          const sc = matches[0]!.departmentScope;
          scopeCounts.set(sc, (scopeCounts.get(sc) ?? 0) + 1);
        }
      }
      // Prefer department-specific scope dynamically from detected scopes in this block
      const nonCommonScopes = Array.from(scopeCounts.entries())
        .filter(([k, cnt]) => k !== 'COMMON' && cnt > 0)
        .sort((a, b) => b[1] - a[1]);
      if (nonCommonScopes.length > 0) {
        blockScope = nonCommonScopes[0]![0];
      } else if ((scopeCounts.get('COMMON') ?? 0) > 0) {
        blockScope = 'COMMON';
      }
    }

    for (const r of block.rows) {
      const matches = findMatchingCourses(r.rawCourseLabel, blockScope ?? undefined);
      const matched = matches[0];
      if (!matched) {
        validationErrors.push(
          `Sheet "${block.sheetName}" row ${r.sheetRowNumber} (Day ${r.academicDayNumber}): course "${r.rawCourseLabel}" could not be matched to any course in the catalog`,
        );
        continue;
      }

      dayRows.push({
        sheetName: block.sheetName,
        sheetRowNumber: r.sheetRowNumber,
        academicDayNumber: r.academicDayNumber,
        rawCourseLabel: r.rawCourseLabel,
        topicAndActivity: r.topicAndActivity,
        resolvedCourseKey: matched.canonicalKey,
        departmentScope: matched.departmentScope,
        applicableDepartments:
          matched.applicableDepartments.length > 0
            ? matched.applicableDepartments
            : defaultCommonDepts,
      });
    }
  }

  if (courses.length === 0) {
    validationErrors.push(
      'No Course Catalog tables (Days | Course Name | Duration | ...) were found in the workbook.',
    );
  }
  if (dayRows.length === 0) {
    validationErrors.push(
      'No Day-Wise Syllabus tables (Day | Course | Topic and activity) were found in the workbook.',
    );
  }

  return {
    workbookTitle,
    sheets,
    applicableDepartments: defaultCommonDepts,
    courses,
    dayRows,
    studentRows,
    validationErrors,
  };
}
