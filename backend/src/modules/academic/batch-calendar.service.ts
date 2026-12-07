import { PoolConnection, RowDataPacket } from 'mysql2/promise';
import type { BatchEditImpactDto } from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows } from '../../db/pool';
import { NotFoundError } from '../../utils/errors';
import { localDateTimeToUtcDate } from '../../utils/timezone';

export interface RebuiltCalendarDay {
  dateStr: string;
  dayType: 'WORKING' | 'SUNDAY' | 'HOLIDAY';
  academicDayNumber: number | null;
  weekNumber: number;
  label: string;
}

function parseUtcDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
}

function fmtUtcDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function addUtcDays(d: Date, days: number): Date {
  const out = new Date(d.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

export function buildCalendarEntries(params: {
  startDate: string;
  endDate: string | null;
  minWorkingDays: number;
  includeSaturdays: boolean;
  holidayDates: Set<string>;
  workingOverrideDates: Set<string>;
}): RebuiltCalendarDay[] {
  const start = parseUtcDateStr(params.startDate);
  const explicitEnd = params.endDate ? parseUtcDateStr(params.endDate) : null;
  const maxLoopDays = 400;

  const out: RebuiltCalendarDay[] = [];
  let cursor = new Date(start.getTime());
  let academicDay = 0;
  let weekNumber = 1;

  for (let i = 0; i < maxLoopDays; i++) {
    const dateStr = fmtUtcDate(cursor);
    const dow = cursor.getUTCDay();
    if (i > 0 && dow === 1) {
      weekNumber++;
    }

    const isSunday = dow === 0;
    const isHoliday =
      !isSunday &&
      !params.workingOverrideDates.has(dateStr) &&
      (params.holidayDates.has(dateStr) || (dow === 6 && !params.includeSaturdays));

    if (isSunday) {
      out.push({
        dateStr,
        dayType: 'SUNDAY',
        academicDayNumber: null,
        weekNumber,
        label: `Sunday Weekly Contest — Week ${weekNumber}`,
      });
    } else if (isHoliday) {
      out.push({
        dateStr,
        dayType: 'HOLIDAY',
        academicDayNumber: null,
        weekNumber,
        label: dow === 6 && !params.includeSaturdays ? 'Saturday Non-Working Day' : 'Holiday / Non-Working Day',
      });
    } else {
      academicDay++;
      out.push({
        dateStr,
        dayType: 'WORKING',
        academicDayNumber: academicDay,
        weekNumber,
        label: `Academic Day ${academicDay}`,
      });
    }

    const pastExplicitEnd = explicitEnd ? cursor.getTime() >= explicitEnd.getTime() : false;
    const reachedMinWorking = academicDay >= Math.max(1, params.minWorkingDays);
    if (explicitEnd && pastExplicitEnd && reachedMinWorking) {
      break;
    }
    if (!explicitEnd && reachedMinWorking) {
      // Append trailing Sunday contest slot if the final week ended on Mon..Sat, then stop without adding extra WORKING days
      if (dow !== 0) {
        const trailingSun = addUtcDays(cursor, 7 - dow);
        out.push({
          dateStr: fmtUtcDate(trailingSun),
          dayType: 'SUNDAY',
          academicDayNumber: null,
          weekNumber,
          label: `Sunday Weekly Contest — Week ${weekNumber}`,
        });
      }
      break;
    }

    cursor = addUtcDays(cursor, 1);
  }

  return out;
}

export async function previewBatchEditImpact(
  batchId: number,
  body: {
    startDate?: string;
    endDate?: string | null;
    includeSaturdays?: boolean;
    holidayDates?: string[];
    workingDates?: string[];
  },
): Promise<BatchEditImpactDto> {
  const pool = getPool();
  const bRows = await queryRows<
    RowDataPacket & {
      start_date: Date | string;
      end_date: Date | string | null;
      include_saturdays: number;
    }
  >(
    pool,
    'SELECT id, start_date, end_date, include_saturdays FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [batchId],
  );
  const batch = bRows[0];
  if (!batch) {
    throw new NotFoundError('Batch not found');
  }

  const startDate =
    body.startDate ??
    (batch.start_date instanceof Date
      ? fmtUtcDate(batch.start_date)
      : String(batch.start_date).slice(0, 10));
  const endDate =
    body.endDate !== undefined
      ? body.endDate
      : batch.end_date
        ? batch.end_date instanceof Date
          ? fmtUtcDate(batch.end_date)
          : String(batch.end_date).slice(0, 10)
        : null;
  const includeSaturdays = body.includeSaturdays ?? Boolean(batch.include_saturdays ?? 1);

  const existingCalRows = await queryRows<
    RowDataPacket & { calendar_date: Date | string; day_type: string; academic_day_number: number | null }
  >(
    pool,
    'SELECT calendar_date, day_type, academic_day_number FROM batch_academic_calendar WHERE batch_id = ?',
    [batchId],
  );
  const maxExistingDay = existingCalRows.reduce(
    (m, r) => Math.max(m, Number(r.academic_day_number ?? 0)),
    0,
  );
  const existingHolidaySet = new Set(
    existingCalRows
      .filter((r) => r.day_type === 'HOLIDAY')
      .map((r) => (r.calendar_date instanceof Date ? fmtUtcDate(r.calendar_date) : String(r.calendar_date).slice(0, 10))),
  );
  for (const d of body.holidayDates ?? []) existingHolidaySet.add(d);
  for (const d of body.workingDates ?? []) existingHolidaySet.delete(d);

  const previewDays = buildCalendarEntries({
    startDate,
    endDate,
    minWorkingDays: Math.max(1, maxExistingDay),
    includeSaturdays,
    holidayDates: existingHolidaySet,
    workingOverrideDates: new Set(body.workingDates ?? []),
  });

  const [collegeCountRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    'SELECT COUNT(*) AS cnt FROM batch_college_schedule_items WHERE batch_id = ?',
    [batchId],
  );
  const [homeCountRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    'SELECT COUNT(*) AS cnt FROM home_study_plans WHERE batch_id = ?',
    [batchId],
  );
  const [assessMutableRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    `SELECT COUNT(*) AS cnt FROM assessments a
     WHERE a.batch_id = ?
       AND NOT EXISTS (SELECT 1 FROM assessment_attempts aa WHERE aa.assessment_id = a.id)`,
    [batchId],
  );
  const [assessCompletedRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    `SELECT COUNT(*) AS cnt FROM assessments a
     WHERE a.batch_id = ?
       AND EXISTS (SELECT 1 FROM assessment_attempts aa WHERE aa.assessment_id = a.id)`,
    [batchId],
  );
  const [contestMutableRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    `SELECT COUNT(*) AS cnt FROM contests c
     WHERE c.batch_id = ? AND c.deleted_at IS NULL AND c.is_auto_generated = 1
       AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.contest_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM contest_mcq_submissions cms WHERE cms.contest_id = c.id)`,
    [batchId],
  );
  const [contestPreservedRow] = await queryRows<RowDataPacket & { cnt: number }>(
    pool,
    `SELECT COUNT(*) AS cnt FROM contests c
     WHERE c.batch_id = ? AND c.deleted_at IS NULL
       AND (
         EXISTS (SELECT 1 FROM submissions s WHERE s.contest_id = c.id)
         OR EXISTS (SELECT 1 FROM contest_mcq_submissions cms WHERE cms.contest_id = c.id)
       )`,
    [batchId],
  );

  const preservedAssess = Number(assessCompletedRow?.cnt ?? 0);
  const preservedContests = Number(contestPreservedRow?.cnt ?? 0);
  const warnings: string[] = [];
  if (preservedAssess > 0) {
    warnings.push(
      `${preservedAssess} completed assessment(s) with student attempts will keep their original dates and scores untouched.`,
    );
  }
  if (preservedContests > 0) {
    warnings.push(
      `${preservedContests} contest(s) with existing submissions will retain their original timestamps and results.`,
    );
  }
  if (Number(collegeCountRow?.cnt ?? 0) > 0) {
    warnings.push(
      'Academic day-to-calendar mappings for pending/future learning items and unattempted assessments will be recalculated safely.',
    );
  }

  return {
    calendarDaysCount: previewDays.length,
    affectedCollegeItemsCount: Number(collegeCountRow?.cnt ?? 0),
    affectedHomePlansCount: Number(homeCountRow?.cnt ?? 0),
    affectedUpcomingAssessmentsCount: Number(assessMutableRow?.cnt ?? 0),
    preservedCompletedAssessmentsCount: preservedAssess,
    affectedUpcomingContestsCount: Number(contestMutableRow?.cnt ?? 0),
    preservedStartedOrCompletedContestsCount: preservedContests,
    warnings,
  };
}

export async function recalculateBatchCalendarInTx(
  conn: PoolConnection,
  batchId: number,
  options: {
    startDate: string;
    endDate: string | null;
    timezone: string;
    includeSaturdays: boolean;
    holidayDates?: string[];
    workingDates?: string[];
    autoUpdateEndDate?: boolean;
    actorId?: number | null;
    reason?: string;
    previousStartDate?: string | null;
    previousEndDate?: string | null;
  },
): Promise<{ recalculatedDays: number; effectiveEndDate: string | null }> {
  const existingCalRows = await queryRows<
    RowDataPacket & { calendar_date: Date | string; day_type: string; academic_day_number: number | null }
  >(
    conn,
    'SELECT calendar_date, day_type, academic_day_number FROM batch_academic_calendar WHERE batch_id = ? ORDER BY calendar_date ASC',
    [batchId],
  );
  if (existingCalRows.length === 0) {
    return { recalculatedDays: 0, effectiveEndDate: options.endDate };
  }

  const maxExistingDay = existingCalRows.reduce(
    (m, r) => Math.max(m, Number(r.academic_day_number ?? 0)),
    0,
  );
  const holidaySet = new Set(
    existingCalRows
      .filter((r) => r.day_type === 'HOLIDAY')
      .map((r) => (r.calendar_date instanceof Date ? fmtUtcDate(r.calendar_date) : String(r.calendar_date).slice(0, 10))),
  );
  for (const h of options.holidayDates ?? []) holidaySet.add(h);
  const workingSet = new Set(options.workingDates ?? []);
  for (const w of workingSet) holidaySet.delete(w);

  const rebuilt = buildCalendarEntries({
    startDate: options.startDate,
    endDate: options.autoUpdateEndDate ? null : options.endDate,
    minWorkingDays: Math.max(1, maxExistingDay),
    includeSaturdays: options.includeSaturdays,
    holidayDates: holidaySet,
    workingOverrideDates: workingSet,
  });
  const effectiveEndDate =
    rebuilt.length > 0 ? rebuilt[rebuilt.length - 1]!.dateStr : options.endDate;

  await executeStatement(conn, 'DELETE FROM batch_academic_calendar WHERE batch_id = ?', [batchId]);
  const ph = rebuilt.map(() => '(?, ?, ?, ?, ?, ?)').join(', ');
  const calParams: unknown[] = [];
  const dayToDate = new Map<number, string>();
  const sundayByWeek = new Map<number, string>();

  for (const entry of rebuilt) {
    calParams.push(
      batchId,
      entry.dateStr,
      entry.dayType,
      entry.academicDayNumber,
      entry.weekNumber,
      entry.label,
    );
    if (entry.dayType === 'WORKING' && entry.academicDayNumber) {
      dayToDate.set(entry.academicDayNumber, entry.dateStr);
    } else if (entry.dayType === 'SUNDAY' && !sundayByWeek.has(entry.weekNumber)) {
      sundayByWeek.set(entry.weekNumber, entry.dateStr);
    }
  }
  await executeStatement(
    conn,
    `INSERT INTO batch_academic_calendar
      (batch_id, calendar_date, day_type, academic_day_number, week_number, label)
     VALUES ${ph}`,
    calParams,
  );

  if (options.autoUpdateEndDate && effectiveEndDate) {
    await executeStatement(conn, 'UPDATE batches SET end_date = ? WHERE id = ?', [
      effectiveEndDate,
      batchId,
    ]);
  }

  // Sync scheduled_date on learning schedule items (except individually moved items? Wait: items moved to day N now live on day N's updated date), home study plans & unattempted assessments cleanly
  for (const [dayNum, newDate] of dayToDate.entries()) {
    await executeStatement(
      conn,
      'UPDATE batch_college_schedule_items SET scheduled_date = ? WHERE batch_id = ? AND academic_day_number = ?',
      [newDate, batchId, dayNum],
    );
    await executeStatement(
      conn,
      'UPDATE home_study_plans SET scheduled_date = ? WHERE batch_id = ? AND academic_day_number = ?',
      [newDate, batchId, dayNum],
    );
    await executeStatement(
      conn,
      `UPDATE assessments a
       SET a.scheduled_date = ?
       WHERE a.batch_id = ? AND a.academic_day_number = ?
         AND NOT EXISTS (SELECT 1 FROM assessment_attempts aa WHERE aa.assessment_id = a.id)`,
      [newDate, batchId, dayNum],
    );
  }

  // Also sync any SATURDAY_APTITUDE / MONTHLY_APTITUDE_MOCK sitting on a calendar Saturday directly by weekNumber when available
  const satEntries = rebuilt.filter((r) => parseUtcDateStr(r.dateStr).getUTCDay() === 6);
  for (const sat of satEntries) {
    await executeStatement(
      conn,
      `UPDATE assessments a
       SET a.scheduled_date = ?
       WHERE a.batch_id = ? AND a.assessment_kind = 'SATURDAY_APTITUDE'
         AND a.title LIKE ?
         AND NOT EXISTS (SELECT 1 FROM assessment_attempts aa WHERE aa.assessment_id = a.id)`,
      [sat.dateStr, batchId, `%Week ${sat.weekNumber}%`],
    );
  }

  // Sync future / unattempted Sunday contests to updated Sunday calendar dates in batch timezone
  const contestRows = await queryRows<RowDataPacket & { id: number; week_number: number | null }>(
    conn,
    `SELECT c.id, c.week_number
     FROM contests c
     WHERE c.batch_id = ? AND c.deleted_at IS NULL AND c.is_auto_generated = 1
       AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.contest_id = c.id)
       AND NOT EXISTS (SELECT 1 FROM contest_mcq_submissions cms WHERE cms.contest_id = c.id)`,
    [batchId],
  );
  for (const c of contestRows) {
    if (!c.week_number) continue;
    const sunDate = sundayByWeek.get(Number(c.week_number));
    if (!sunDate) continue;
    const nextMonday = fmtUtcDate(addUtcDays(parseUtcDateStr(sunDate), 1));
    const startUtc = localDateTimeToUtcDate(sunDate, '00:00:00', options.timezone);
    const endUtc = localDateTimeToUtcDate(sunDate, '23:59:59', options.timezone);
    const publishUtc = localDateTimeToUtcDate(nextMonday, '00:00:00', options.timezone);
    await executeStatement(
      conn,
      'UPDATE contests SET start_time = ?, end_time = ?, leaderboard_publish_at = ? WHERE id = ?',
      [startUtc, endUtc, publishUtc, c.id],
    );
  }

  if (options.actorId) {
    await executeStatement(
      conn,
      `INSERT INTO schedule_item_change_history
        (batch_id, entity_kind, entity_id, academic_day_number, action_type, previous_value_json, new_value_json, changed_by_id, reason)
       VALUES (?, 'BATCH_SCHEDULE', ?, NULL, 'BATCH_CALENDAR_RECALCULATED', ?, ?, ?, ?)`,
      [
        batchId,
        batchId,
        JSON.stringify({
          startDate: options.previousStartDate ?? null,
          endDate: options.previousEndDate ?? null,
          totalAcademicDays: maxExistingDay,
        }),
        JSON.stringify({
          startDate: options.startDate,
          endDate: effectiveEndDate,
          includeSaturdays: options.includeSaturdays,
          timezone: options.timezone,
          recalculatedDays: rebuilt.length,
        }),
        options.actorId,
        options.reason || 'Batch academic calendar dates updated and schedule recalculated',
      ],
    );
  }

  return { recalculatedDays: rebuilt.length, effectiveEndDate };
}
