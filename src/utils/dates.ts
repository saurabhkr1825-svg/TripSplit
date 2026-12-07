export interface ParsedIsoDate {
  year: number;
  month: number;
  day: number;
}

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MAX_TRIP_DAYS = 365;

/**
 * Parses a YYYY-MM-DD calendar date without invoking local timezone shifts.
 */
export function parseIsoDate(iso: string): ParsedIsoDate | null {
  const match = ISO_DATE_RE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

export function formatIsoDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(iso: string, offsetDays: number): string {
  const parsed = parseIsoDate(iso);
  if (!parsed) return iso;
  const utc = Date.UTC(parsed.year, parsed.month - 1, parsed.day + offsetDays);
  const dt = new Date(utc);
  return formatIsoDate(
    dt.getUTCFullYear(),
    dt.getUTCMonth() + 1,
    dt.getUTCDate()
  );
}

/**
 * Returns inclusive calendar day count between two YYYY-MM-DD dates.
 */
export function diffDaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return 1;
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  const diff = Math.round((endMs - startMs) / 86400000) + 1;
  return Math.max(1, Math.min(MAX_TRIP_DAYS, diff));
}

export function isEndDateBeforeStartDate(
  startIso: string,
  endIso: string
): boolean {
  const start = parseIsoDate(startIso);
  const end = parseIsoDate(endIso);
  if (!start || !end) return false;
  const startMs = Date.UTC(start.year, start.month - 1, start.day);
  const endMs = Date.UTC(end.year, end.month - 1, end.day);
  return endMs < startMs;
}

/**
 * Generates an unrestricted (up to 365 days) calendar-safe list of trip days,
 * preserving existing day summaries by date or day index when editing dates.
 */
export function generateTripDays(
  startDate: string,
  endDate: string,
  existingDays: { date: string; label: string; summary: string }[] = []
): { date: string; label: string; summary: string }[] {
  const count = diffDaysInclusive(startDate, endDate);
  const summaryByDate = new Map(existingDays.map((d) => [d.date, d.summary]));

  return Array.from({ length: count }, (_, idx) => {
    const date = addDaysToIsoDate(startDate, idx);
    const preserved =
      summaryByDate.get(date) ?? existingDays[idx]?.summary;
    return {
      date,
      label: `Day ${idx + 1}`,
      summary:
        preserved ?? (idx === 0 ? 'Arrival & check-in' : 'Explore & group dining'),
    };
  });
}
