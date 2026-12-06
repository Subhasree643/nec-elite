/**
 * Timezone-safe date/time utilities so NEC batches follow their configured timezone
 * (e.g. Asia/Kolkata = IST UTC+05:30) cleanly regardless of container/host OS timezone.
 */

export interface TimezoneNowInfo {
  dateStr: string; // YYYY-MM-DD in target timezone
  hhmm: string; // HH:MM (24h) in target timezone
  dayOfWeek: number; // 0 (Sunday) .. 6 (Saturday)
  isSaturday: boolean;
  isSunday: boolean;
}

export function getNowInTimezone(
  timeZone = 'Asia/Kolkata',
  now: Date = new Date(),
): TimezoneNowInfo {
  let tz = timeZone?.trim() || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(now);
  } catch {
    tz = 'Asia/Kolkata';
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(now);

  const map = new Map<string, string>();
  for (const p of parts) {
    map.set(p.type, p.value);
  }
  const year = map.get('year') ?? '2026';
  const month = map.get('month') ?? '01';
  const day = map.get('day') ?? '01';
  const rawHour = map.get('hour') ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
  const minute = (map.get('minute') ?? '00').padStart(2, '0');
  const weekday = (map.get('weekday') ?? '').toLowerCase();

  const weekdayMap: Record<string, number> = {
    sun: 0,
    mon: 1,
    tue: 2,
    wed: 3,
    thu: 4,
    fri: 5,
    sat: 6,
  };
  const dayOfWeek = weekdayMap[weekday.slice(0, 3)] ?? new Date(`${year}-${month}-${day}T00:00:00Z`).getUTCDay();

  return {
    dateStr: `${year}-${month}-${day}`,
    hhmm: `${hour}:${minute}`,
    dayOfWeek,
    isSaturday: dayOfWeek === 6,
    isSunday: dayOfWeek === 0,
  };
}

/**
 * Converts a calendar date YYYY-MM-DD and local HH:MM:SS in the given IANA timezone
 * into the exact UTC Date instant (stored in MySQL DATETIME UTC pool connections).
 */
export function localDateTimeToUtcDate(
  dateStr: string,
  timeStr: string,
  timeZone = 'Asia/Kolkata',
): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh = 0, mm = 0, ss = 0] = timeStr.split(':').map(Number);
  const approxUtcMs = Date.UTC(y!, m! - 1, d!, hh, mm, ss);

  // Determine timezone offset at approxUtcMs using Intl formatToParts
  let tz = timeZone?.trim() || 'Asia/Kolkata';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz }).format(new Date(approxUtcMs));
  } catch {
    tz = 'Asia/Kolkata';
  }

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(approxUtcMs));

  const map = new Map<string, number>();
  for (const p of parts) {
    if (p.type !== 'literal') map.set(p.type, Number(p.value));
  }
  const tzYear = map.get('year') ?? y!;
  const tzMonth = map.get('month') ?? m!;
  const tzDay = map.get('day') ?? d!;
  const tzHour = (map.get('hour') ?? 0) % 24;
  const tzMin = map.get('minute') ?? 0;
  const tzSec = map.get('second') ?? 0;

  const renderedAsUtcMs = Date.UTC(tzYear, tzMonth - 1, tzDay, tzHour, tzMin, tzSec);
  const offsetMs = renderedAsUtcMs - approxUtcMs;
  return new Date(approxUtcMs - offsetMs);
}
