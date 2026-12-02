import { ETHIOPIAN_MONTHS, fromGregorian, toGregorian } from "./ethiopian";

/**
 * The fiscal year containing a day, by the same rule as the API (app/Support/FiscalCalendar.php::yearContaining), so
 * the set-up and settings forms can show the exact first and last day before anything is saved. The start month is a
 * month of the company's calendar; with the Ethiopian calendar the year starts on day 1 of that month and Pagume goes
 * with Nehase. Days are Gregorian "YYYY-MM-DD", as they are stored.
 */
export function fiscalYearContaining(day: string, calendar: string, startMonth: number): { start: string; end: string } {
  if (calendar === "ethiopian") {
    const e = fromGregorian(day);
    const year = Math.min(e.month, 12) >= startMonth ? e.year : e.year - 1;
    return { start: toGregorian(year, startMonth, 1), end: addDays(toGregorian(year + 1, startMonth, 1), -1) };
  }
  const [y, m] = day.split("-").map(Number);
  const year = m >= startMonth ? y : y - 1;
  const start = `${year}-${String(startMonth).padStart(2, "0")}-01`;
  const next = `${year + 1}-${String(startMonth).padStart(2, "0")}-01`;
  return { start, end: addDays(next, -1) };
}

function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** "8 July 2026" */
export function gregorianWords(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
}

/** "1 Hamle 2018" */
export function ethiopianWords(iso: string): string {
  const e = fromGregorian(iso);
  return `${e.day} ${ETHIOPIAN_MONTHS[e.month - 1]} ${e.year}`;
}

/**
 * The year said both ways where it matters: "1 Hamle 2018 – 30 Sene 2019 E.C. (8 July 2026 – 7 July 2027)" for the
 * Ethiopian calendar, "1 July 2026 – 30 June 2027" for the Gregorian.
 */
export function fiscalYearWords(year: { start: string; end: string }, calendar: string): string {
  const greg = `${gregorianWords(year.start)} – ${gregorianWords(year.end)}`;
  return calendar === "ethiopian" ? `${ethiopianWords(year.start)} – ${ethiopianWords(year.end)} E.C. (${greg})` : greg;
}
