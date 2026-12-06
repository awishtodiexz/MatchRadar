import { vi } from 'vitest';

const HOUR = 3_600_000;
const MINUTE = 60_000;

// Frozen-clock helpers for the kick-off day and countdown tests. Every helper
// stays inside the machine's own zone unless the test states one through
// inZone(), so a run in UTC and a run in a DST zone assert the same contract.
export function withOffsetSpelling(instant: Date, offsetMinutes: number): string {
  const shifted = new Date(instant.getTime() + offsetMinutes * MINUTE);
  const sign = offsetMinutes < 0 ? '-' : '+';
  const abs = Math.abs(offsetMinutes);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const minutes = String(abs % 60).padStart(2, '0');
  return `${shifted.toISOString().slice(0, 19)}${sign}${hours}:${minutes}`;
}

export const localDayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());

// First instant whose local date differs from `from`'s. A DST fall-back makes
// one local day 25 hours long, so the search range is wider than a day.
export function nextLocalDayStart(from: Date): Date {
  const dayStart = localDayStart(from).getTime();
  const sameDay = (at: number) => localDayStart(new Date(at)).getTime() === dayStart;
  let lo = from.getTime();
  let hi = lo + 27 * HOUR;
  if (sameDay(hi)) throw new Error('no local day boundary within 27 hours');
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (sameDay(mid)) lo = mid;
    else hi = mid;
  }
  return new Date(hi);
}

// The longest local day of the year: 25 hours where the zone falls back, 24
// where it does not. Reported with the instant it starts so a test can freeze
// its clock just before the following boundary.
export function longestLocalDay(year = 2026): { start: Date; hours: number } {
  let start = localDayStart(new Date(year, 0, 1));
  let hours = 0;
  let cursor = start;
  while (cursor.getFullYear() === year) {
    const next = nextLocalDayStart(new Date(cursor.getTime() + HOUR));
    const length = (next.getTime() - cursor.getTime()) / HOUR;
    if (length > hours) {
      start = cursor;
      hours = length;
    }
    cursor = next;
  }
  return { start, hours };
}

// Day labels come from Intl formatters created when their module is imported,
// so a test that states its own zone imports the module inside this callback.
export async function inZone<T>(zone: string, run: () => Promise<T>): Promise<T> {
  vi.stubEnv('TZ', zone);
  vi.resetModules();
  try {
    return await run();
  } finally {
    vi.unstubAllEnvs();
    vi.resetModules();
  }
}
