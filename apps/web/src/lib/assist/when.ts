import { parseDate, type DateFormat } from "@/lib/dates";
import { daysInMonth as ethDaysInMonth, ETHIOPIAN_MONTHS, toGregorian } from "@/lib/ethiopian";
import {
  addDays, AS_OF_PRESETS, asOfLabel, calendarMonthOf, CLOSED_RANGE_PRESETS, monthsFrom, RANGE_PRESETS, rangeLabel, resolveRange,
  type AsOfPreset, type Calendar, type Range, type RangePreset,
} from "@/lib/periods";
import { oneSlip } from "./text";

/**
 * Dates, periods and figures as a person says them to the assistant: "yesterday", "3 December", "Tahsas 3, 2019",
 * "last month", "this fiscal year", "from January to March", "1,200", "5k". Plain code over the app's own date and
 * period rules (lib/dates.ts, lib/periods.ts), so a period said here is the same one the report's own list gives.
 *
 * Everything works on the words of what was typed, lower case, one after the other. A reader is given a place in
 * them and says how many words it took and what they mean, or null: it never looks elsewhere and never guesses.
 */

/** What reading a date needs of the company: its today, its calendar and the order it writes dates in. */
export interface Day { today: string; calendar: Calendar; dateFormat: DateFormat }

/**
 * A period as said. A named one is kept by its name ("last month"), so the report works it out itself with the
 * company's fiscal years; `end` is for "as of the end of last month". Otherwise the dates, either of which may be
 * open ("since 1 July", "up to 30 November").
 */
export type Period = { preset: RangePreset; end?: boolean } | { from: string | null; to: string | null };

// ---- Figures -----------------------------------------------------------------------------------------------------

/** A figure as typed ("1,200", "1200.50", "5k", "1.5k"): a plain decimal ("1200", "1200.5", "5000"); null when it is not one. */
export function figure(word: string | undefined): string | null {
  const m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(k)?$/.exec(word ?? "");
  if (!m) return null;
  let whole = m[1].replace(/,/g, "");
  let fraction = m[2] ?? "";
  if (m[3]) {
    whole += `${fraction}000`.slice(0, 3);
    fraction = fraction.slice(3);
  }
  whole = whole.replace(/^0+(?=\d)/, "");
  fraction = fraction.replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

// ---- Months and days -----------------------------------------------------------------------------------------------

const GREGORIAN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const ETHIOPIAN = ETHIOPIAN_MONTHS.map((m) => m.toLowerCase());
/** Other ways the Ethiopian months are written in Latin letters. */
const ETHIOPIAN_ALSO: Record<string, number> = {
  meskeram: 1, maskaram: 1, meskerram: 1, tikemt: 2, tekemt: 2, tiqimt: 2, tikmt: 2, hedar: 3, hidhar: 3, tahisas: 4, tahesas: 4, tahsass: 4, tahesass: 4,
  ter: 5, yakatit: 6, megabeet: 7, miyazia: 8, miazya: 8, miyazya: 8, miyaziya: 8, genbot: 9, ginbote: 9, senie: 10, sane: 10, hamile: 11, hamlie: 11,
  nehasse: 12, nehassie: 12, nehasie: 12, pagumen: 13, pagumie: 13, puagme: 13, pwagme: 13, pagumiene: 13,
};
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const WEEKDAYS_ALSO: Record<string, number> = { mon: 0, tue: 1, tues: 1, wed: 2, thu: 3, thur: 3, thurs: 3, fri: 4, sat: 5, sun: 6 };

/** A month's name: which calendar it belongs to and its number in it. A longer name may hold one typing slip. */
export function monthNamed(word: string | undefined): { calendar: Calendar; month: number } | null {
  const w = (word ?? "").replace(/\.$/, "");
  if (w.length < 3) return null;
  let g = GREGORIAN.indexOf(w);
  if (g < 0 && w.length === 3) g = GREGORIAN.findIndex((m) => m.slice(0, 3) === w);
  if (g < 0 && w === "sept") g = 8;
  if (g >= 0) return { calendar: "gregorian", month: g + 1 };
  const e = ETHIOPIAN.indexOf(w);
  if (e >= 0) return { calendar: "ethiopian", month: e + 1 };
  if (ETHIOPIAN_ALSO[w]) return { calendar: "ethiopian", month: ETHIOPIAN_ALSO[w] };
  if (w.length >= 6) {
    g = GREGORIAN.findIndex((m) => m.length >= 6 && oneSlip(m, w));
    if (g >= 0) return { calendar: "gregorian", month: g + 1 };
    const slipped = ETHIOPIAN.findIndex((m) => m.length >= 6 && oneSlip(m, w));
    if (slipped >= 0) return { calendar: "ethiopian", month: slipped + 1 };
  }
  return null;
}

/** "3", "3rd", "22nd": a day of the month. */
function dayNumber(word: string | undefined): number | null {
  const m = /^(\d{1,2})(?:st|nd|rd|th)?$/.exec(word ?? "");
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 31 ? n : null;
}

/** "2026", "2019": a year. */
function yearNumber(word: string | undefined): number | null {
  const n = /^\d{4}$/.test(word ?? "") ? Number(word) : 0;
  return n >= 1900 && n <= 2999 ? n : null;
}

export const weekdayNamed = (word: string | undefined): number => {
  const w = word ?? "";
  const i = WEEKDAYS.indexOf(w);
  return i >= 0 ? i : WEEKDAYS_ALSO[w] ?? -1;
};

/** Monday = 0 … Sunday = 6. */
const weekdayOf = (iso: string): number => (new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** A real day of a calendar, as stored; null when there is no such day (30 February, Pagume 7). */
function build(calendar: Calendar, year: number, month: number, day: number): string | null {
  if (calendar === "ethiopian") {
    if (month < 1 || month > 13 || day < 1 || day > ethDaysInMonth(year, month)) return null;
    return toGregorian(year, month, day);
  }
  return parseDate(`${year}-${month}-${day}`);
}

/** The year today falls in, in a calendar. */
const yearNow = (calendar: Calendar, today: string): number => calendarMonthOf(today, calendar).year;

/** How far ahead a day said without its year may lie: beyond it, the same day of the year before is meant. */
const AHEAD_DAYS = 60;

/**
 * A day said without its year ("3 December"): the latest such day up to today, as a date on a document nearly always
 * is; or the coming one when that is close and nearer ("3 January", said late in December).
 */
function nearest(calendar: Calendar, month: number, day: number, today: string): string | null {
  const y = yearNow(calendar, today);
  const days = [y - 1, y, y + 1].map((year) => build(calendar, year, month, day)).filter((d): d is string => d !== null);
  const past = days.filter((d) => d <= today).pop() ?? null;
  const coming = days.find((d) => d > today) ?? null;
  if (coming && daysBetween(today, coming) <= AHEAD_DAYS && (!past || daysBetween(today, coming) < daysBetween(past, today))) return coming;
  return past ?? coming;
}

export interface Read<T> { length: number; value: T }

/**
 * A date said at a place in the words: "today", "yesterday", "tomorrow", "3 days ago", "last Friday", one typed in
 * figures in the company's own order ("27/11/2026", and "27/11" for the nearest such day) or as stored
 * ("2026-11-27"), or in words in either calendar ("3 December", "the 3rd of December 2026", "December 3",
 * "Tahsas 3, 2019").
 */
export function dateAt(words: readonly string[], i: number, day: Day): Read<string> | null {
  const w = words[i];
  if (w === undefined) return null;
  if (w === "today") return { length: 1, value: day.today };
  // "the day before yesterday", "the day after tomorrow".
  const from = w === "the" && words[i + 1] === "day" ? i + 2 : w === "day" ? i + 1 : -1;
  if (from > 0 && words[from] === "before" && words[from + 1] === "yesterday") return { length: from - i + 2, value: addDays(day.today, -2) };
  if (from > 0 && words[from] === "after" && words[from + 1] === "tomorrow") return { length: from - i + 2, value: addDays(day.today, 2) };
  if (w === "yesterday") return { length: 1, value: addDays(day.today, -1) };
  if (w === "tomorrow") return { length: 1, value: addDays(day.today, 1) };

  const count = w === "a" || w === "one" ? 1 : /^\d{1,3}$/.test(w) ? Number(w) : null;
  if (count !== null && words[i + 2] === "ago") {
    if (/^days?$/.test(words[i + 1] ?? "")) return { length: 3, value: addDays(day.today, -count) };
    if (/^weeks?$/.test(words[i + 1] ?? "")) return { length: 3, value: addDays(day.today, -7 * count) };
  }
  if (w === "last" && weekdayNamed(words[i + 1]) >= 0) {
    const back = (weekdayOf(day.today) - weekdayNamed(words[i + 1]) + 7) % 7 || 7;
    return { length: 2, value: addDays(day.today, -back) };
  }
  // "next Friday", "this Friday": the coming one (a week on when it is today).
  if ((w === "next" || w === "this" || w === "coming") && weekdayNamed(words[i + 1]) >= 0) {
    const ahead = (weekdayNamed(words[i + 1]) - weekdayOf(day.today) + 7) % 7 || 7;
    return { length: 2, value: addDays(day.today, ahead) };
  }

  const typed = parseDate(w, { calendar: day.calendar, dateFormat: day.dateFormat });
  if (typed) return { length: 1, value: typed };
  const short = /^(\d{1,2})\/(\d{1,2})$/.exec(w);
  if (short) {
    const [a, b] = [Number(short[1]), Number(short[2])];
    const [month, dayOfMonth] = day.dateFormat === "MM/DD/YYYY" ? [a, b] : [b, a];
    const date = nearest(day.calendar, month, dayOfMonth, day.today);
    return date ? { length: 1, value: date } : null;
  }

  const inWords = (month: { calendar: Calendar; month: number }, dayOfMonth: number, after: number): Read<string> | null => {
    const year = yearNumber(words[after]);
    const date = year !== null ? build(month.calendar, year, month.month, dayOfMonth) : nearest(month.calendar, month.month, dayOfMonth, day.today);
    return date ? { length: after - i + (year !== null ? 1 : 0), value: date } : null;
  };
  const first = w === "the" ? i + 1 : i;
  const dayFirst = dayNumber(words[first]);
  if (dayFirst !== null) {
    const at = words[first + 1] === "of" ? first + 2 : first + 1;
    const month = monthNamed(words[at]);
    if (month) return inWords(month, dayFirst, at + 1);
  }
  const monthFirst = monthNamed(w);
  const dayAfter = dayNumber(words[i + 1]);
  if (monthFirst && dayAfter !== null) return inWords(monthFirst, dayAfter, i + 2);
  return null;
}

// ---- Periods -----------------------------------------------------------------------------------------------------

/** The ways a named period is said. Read longest first, so "this month to date" is not "this month". */
const NAMED: Record<string, RangePreset> = {};
const say = (preset: RangePreset, ...ways: string[]) => { for (const way of ways) NAMED[way] = preset; };
say("today", "today");
say("yesterday", "yesterday");
say("this_week", "this week", "current week");
say("this_week_to_date", "week to date", "this week to date", "this week so far", "so far this week", "wtd");
say("last_week", "last week", "previous week", "prior week", "the week before");
say("next_week", "next week");
say("this_month", "this month", "current month", "the current month");
say("this_month_to_date", "month to date", "this month to date", "this month so far", "so far this month", "mtd");
say("last_month", "last month", "previous month", "prior month", "the month before");
say("next_month", "next month");
say("this_quarter", "this quarter", "current quarter", "the current quarter");
say("this_quarter_to_date", "quarter to date", "this quarter to date", "this quarter so far", "so far this quarter", "qtd");
say("last_quarter", "last quarter", "previous quarter", "prior quarter");
say("next_quarter", "next quarter");
say("this_year", "this year", "current year", "the current year", "this calendar year");
say("this_year_to_date", "year to date", "this year to date", "this year so far", "so far this year", "ytd");
say("last_year", "last year", "previous year", "prior year", "last calendar year");
say("next_year", "next year");
for (const fiscal of ["fiscal", "financial"]) {
  say("this_fiscal_year", `this ${fiscal} year`, `current ${fiscal} year`, `the ${fiscal} year`, `the current ${fiscal} year`, `${fiscal} year`);
  say("this_fiscal_year_to_date", `${fiscal} year to date`, `this ${fiscal} year to date`, `this ${fiscal} year so far`, `so far this ${fiscal} year`);
  say("last_fiscal_year", `last ${fiscal} year`, `previous ${fiscal} year`, `prior ${fiscal} year`);
  say("this_fiscal_quarter", `this ${fiscal} quarter`, `current ${fiscal} quarter`, `the ${fiscal} quarter`);
  say("this_fiscal_quarter_to_date", `${fiscal} quarter to date`, `this ${fiscal} quarter to date`);
  say("last_fiscal_quarter", `last ${fiscal} quarter`, `previous ${fiscal} quarter`, `prior ${fiscal} quarter`);
}
say("this_fiscal_year", "this fy", "the fy", "fy");
say("this_fiscal_year_to_date", "fytd", "fy to date");
say("last_fiscal_year", "last fy", "previous fy", "prior fy");
say("last_7_days", "last 7 days", "past 7 days", "last seven days", "past seven days");
say("last_30_days", "last 30 days", "past 30 days", "last thirty days");
say("last_90_days", "last 90 days", "past 90 days", "last ninety days");
say("last_365_days", "last 365 days", "past 365 days");
say("last_12_months", "last 12 months", "past 12 months", "last twelve months", "past twelve months");
say("all", "all time", "all dates", "all the time", "since the start", "since the beginning", "from the start", "from the beginning", "ever");
const LONGEST = Math.max(...Object.keys(NAMED).map((k) => k.split(" ").length));

/** Small words that only lead into a period: "for last month", "in November", "during 2025". */
const LEAD = new Set(["for", "in", "on", "during", "over", "of", "within", "covering", "dated"]);
const ORDINAL: Record<string, number> = { first: 1, "1st": 1, second: 2, "2nd": 2, third: 3, "3rd": 3, fourth: 4, "4th": 4 };

const named = (words: readonly string[], i: number): Read<RangePreset> | null => {
  for (let length = Math.min(LONGEST, words.length - i); length >= 1; length--) {
    const preset = NAMED[words.slice(i, i + length).join(" ")];
    if (preset) return { length, value: preset };
  }
  return null;
};

/**
 * A year said alone. A company on the Ethiopian calendar means its own year unless the number is too far ahead to be
 * one (2026 while its year is 2019): then it is the other calendar's.
 */
function yearRange(year: number, day: Day): Range {
  const calendar: Calendar = day.calendar === "ethiopian" && year <= yearNow("ethiopian", day.today) + 1 ? "ethiopian" : "gregorian";
  return monthsFrom(year, 1, 12, calendar);
}

/** A month, quarter or year said without its year, for a report: the latest one that has begun. */
function latestBegun(calendar: Calendar, month: number, today: string): number {
  const now = calendarMonthOf(today, calendar);
  return month <= now.month ? now.year : now.year - 1;
}

/**
 * A month by its name, of the year said or else the latest one that has begun. Pagume, the Ethiopian year's five or six
 * last days, is those days alone (the app's own months count them with Nehase, so "Nehase" runs to the year's end).
 */
function monthRange(month: { calendar: Calendar; month: number }, year: number | null, today: string): Range {
  if (month.calendar === "ethiopian" && month.month === 13) {
    const now = yearNow("ethiopian", today);
    const y = year ?? (toGregorian(now, 13, 1) <= today ? now : now - 1);
    return { from: toGregorian(y, 13, 1), to: toGregorian(y, 13, ethDaysInMonth(y, 13)) };
  }
  return monthsFrom(year ?? latestBegun(month.calendar, month.month, today), month.month, 1, month.calendar);
}

/** "November", "Nov 2026", "Hidar 2019", "Q3", "Q1 2026", "the second quarter of 2026", "2025": whole months of a calendar. */
function wholeAt(words: readonly string[], i: number, day: Day): Read<Range> | null {
  const w = words[i];
  if (w === undefined) return null;
  const month = monthNamed(w);
  // A month's name followed by a day ("December 3") is a date, not the month.
  if (month && !(dayNumber(words[i + 1]) !== null && yearNumber(words[i + 1]) === null)) {
    const year = yearNumber(words[i + 1]);
    return { length: year !== null ? 2 : 1, value: monthRange(month, year, day.today) };
  }
  let quarter = /^q([1-4])$/.exec(w)?.[1] ? Number(w.slice(1)) : 0;
  let after = i + 1;
  const start = w === "the" ? i + 1 : i;
  if (!quarter && ORDINAL[words[start]] && words[start + 1] === "quarter") {
    quarter = ORDINAL[words[start]];
    after = start + 2;
  }
  if (quarter) {
    if (words[after] === "of") after++;
    const year = yearNumber(words[after]);
    const first = (quarter - 1) * 3 + 1;
    return { length: after - i + (year !== null ? 1 : 0), value: monthsFrom(year ?? latestBegun(day.calendar, first, day.today), first, 3, day.calendar) };
  }
  const yearAt = w === "year" ? i + 1 : i;
  const year = yearNumber(words[yearAt]);
  if (year !== null) return { length: yearAt - i + 1, value: yearRange(year, day) };
  return null;
}

/** One end of "from … to …": a date, or the first or last day of a month, quarter or year. */
function endAt(words: readonly string[], i: number, day: Day, end: "from" | "to"): Read<string> | null {
  const date = dateAt(words, i, day);
  if (date) return date;
  const whole = wholeAt(words, i, day);
  const value = whole?.value[end];
  return whole && value ? { length: whole.length, value } : null;
}

/**
 * A period said at a place in the words, with the small word that leads into it: a named one ("last month", "this
 * fiscal year to date", "ytd"), "the last 3 months", "the last 45 days", a month, quarter or year, "from … to …",
 * "between … and …", "since …", "as of …" or "up to …" with a date or with the end of a named period, and one day.
 * `led`: beside a name, a bare month, year or day is only read after its small word ("in November", "on 3 December").
 */
export function periodAt(words: readonly string[], i: number, day: Day, { led = false }: { led?: boolean } = {}): Read<Period> | null {
  if (unreadPeriodAt(words, i)) return null;
  let j = i;
  while (LEAD.has(words[j] ?? "")) j++;
  const took = (length: number, value: Period): Read<Period> => ({ length: j - i + length, value });

  // "as of 30/11/2026", "as at the end of last month", "up to yesterday", "until 30 November"
  const upTo = ["as of", "as at", "up to", "up until"].includes(`${words[j]} ${words[j + 1]}`) ? 2 : ["until", "till", "at", "to", "through"].includes(words[j] ?? "") ? 1 : 0;
  // "end of last month", "the end of November"
  const endOf = (at: number): number => (words[at] === "the" && words[at + 1] === "end" && words[at + 2] === "of" ? 3 : words[at] === "end" && words[at + 1] === "of" ? 2 : 0);
  const ended = endOf(j + upTo);
  if (upTo || ended) {
    const at = j + upTo + ended;
    const preset = named(words, at);
    if (preset) return took(upTo + ended + preset.length, { preset: preset.value, end: true });
    const whole = wholeAt(words, at, day);
    const date = ended ? null : dateAt(words, at, day);
    if (date) return took(upTo + date.length, { from: null, to: date.value });
    if (whole) return took(upTo + ended + whole.length, { from: null, to: whole.value.to });
    return null;
  }

  if (words[j] === "since") {
    const from = endAt(words, j + 1, day, "from");
    return from ? took(1 + from.length, { from: from.value, to: null }) : null;
  }

  // "from 1/11/2026 to 30/11/2026", "between January and March", "1 Nov to 15 Nov"
  const opener = words[j] === "from" || words[j] === "between" ? 1 : 0;
  const from = endAt(words, j + opener, day, "from");
  if (from) {
    const link = j + opener + from.length;
    if (["to", "until", "till", "and", "through", "-"].includes(words[link] ?? "") && (opener === 1 || words[link] !== "and")) {
      const to = endAt(words, link + 1, day, "to");
      if (to) {
        // "from November to January" said in December: the November before that January.
        const start = to.value < from.value ? endAt(words, j + opener, { ...day, today: to.value }, "from")?.value ?? from.value : from.value;
        return took(opener + from.length + 1 + to.length, { from: start, to: to.value });
      }
    }
    if (words[j] === "from") return took(1 + from.length, { from: from.value, to: null });
  }
  if (opener) return null;

  const preset = named(words, j);
  if (preset) return took(preset.length, { preset: preset.value });
  const afterThe = words[j] === "the" ? named(words, j + 1) : null;
  if (afterThe) return took(1 + afterThe.length, { preset: afterThe.value });

  // "the last 3 months" (the whole months before this one, as "Last 12 months" is), "the past 45 days" (to today)
  const rolling = words[j] === "the" ? j + 1 : j;
  const n = /^\d{1,3}$/.test(words[rolling + 1] ?? "") ? Number(words[rolling + 1]) : 0;
  if ((words[rolling] === "last" || words[rolling] === "past") && n > 0) {
    const length = rolling - j + 3;
    if (words[rolling + 2] === "days") return took(length, { from: addDays(day.today, 1 - n), to: day.today });
    if (words[rolling + 2] === "months") {
      const now = calendarMonthOf(day.today, day.calendar);
      const first = now.year * 12 + (now.month - 1) - n;
      return took(length, monthsFrom(Math.floor(first / 12), (first % 12) + 1, n, day.calendar));
    }
  }

  // A month, quarter, year or day said bare. Beside a name ("customers Jan", "Tir Trading") it needs its small word.
  if (led && j === i) return null;
  const whole = wholeAt(words, j, day);
  if (whole) return took(whole.length, whole.value);
  const single = dateAt(words, j, day);
  return single ? took(single.length, { from: single.value, to: single.value }) : null;
}

/**
 * A period the assistant will not read, and how many words it takes: a fiscal year named by a number ("FY 2025",
 * "financial year 2018"). Some name a fiscal year after the year it begins in and some after the year it ends in, so
 * the number alone does not say which twelve months are meant. 0 when there is none here.
 */
export function unreadPeriodAt(words: readonly string[], i: number): number {
  let j = i;
  while (LEAD.has(words[j] ?? "") || words[j] === "the") j++;
  const name = words[j] === "fy" ? 1 : (words[j] === "fiscal" || words[j] === "financial") && words[j + 1] === "year" ? 2 : 0;
  return name && yearNumber(words[j + name]) !== null ? j - i + name + 1 : 0;
}

// ---- A period in a page's address, and in words ------------------------------------------------------------------

/** How a page takes its period: a range of dates, a range with both ends (ratios, the tax centre), or one date. */
export type PeriodMode = "range" | "closed" | "asOf";

/** The end of a named period as the "As of" list names it. */
const AS_OF: Partial<Record<RangePreset, AsOfPreset>> = {
  today: "today", yesterday: "yesterday", last_week: "end_of_last_week", this_month: "end_of_this_month", last_month: "end_of_last_month",
  this_quarter: "end_of_this_quarter", last_quarter: "end_of_last_quarter", this_year: "end_of_this_year", last_year: "end_of_last_year",
  this_fiscal_year: "end_of_this_fiscal_year", last_fiscal_year: "end_of_last_fiscal_year", last_fiscal_quarter: "end_of_last_fiscal_quarter",
  this_week_to_date: "today", this_month_to_date: "today", this_quarter_to_date: "today", this_year_to_date: "today",
  this_fiscal_year_to_date: "today", this_fiscal_quarter_to_date: "today", last_7_days: "today", last_30_days: "today", last_90_days: "today",
  last_365_days: "today", all: "today",
};

/** A named period's dates, where they do not depend on the company's fiscal year (which only the report knows). */
function datesOf(preset: RangePreset, day: Day): Range | null {
  return preset.includes("fiscal") ? null : resolveRange(preset, { today: day.today, calendar: day.calendar, fiscalStartMonth: 1 });
}

type Placed = { query: Record<string, string>; words: string };

function place(mode: PeriodMode, period: Period, day: Day): Placed | null {
  const label = (preset: RangePreset) => RANGE_PRESETS.find((p) => p.key === preset)!.label;
  const cal = { calendar: day.calendar, dateFormat: day.dateFormat };
  if (mode === "asOf") {
    if ("preset" in period) {
      const asOf = AS_OF[period.preset];
      if (asOf) return { query: { range: asOf }, words: AS_OF_PRESETS.find((p) => p.key === asOf)!.label };
      const date = datesOf(period.preset, day)?.to;
      return date ? { query: { range: "custom", as_of: date }, words: asOfLabel(date, cal) } : null;
    }
    return period.to ? { query: { range: "custom", as_of: period.to }, words: asOfLabel(period.to, cal) } : null;
  }
  let range: Range;
  if ("preset" in period) {
    const dates = period.end ? datesOf(period.preset, day) : null;
    if (!dates) {
      if (mode === "closed" && !CLOSED_RANGE_PRESETS.includes(period.preset)) return null;
      return { query: { range: period.preset }, words: label(period.preset) };
    }
    range = { from: null, to: dates.to };
  } else {
    range = period;
  }
  if (mode === "closed" && (!range.from || !range.to)) return null;
  if (!range.from && !range.to) return { query: { range: "all" }, words: label("all") };
  return { query: { range: "custom", ...(range.from ? { from: range.from } : {}), ...(range.to ? { to: range.to } : {}) }, words: rangeLabel(range, cal) };
}

/** What to put after a page's ? so that it shows this period; null when the page cannot show it. */
export const periodQuery = (mode: PeriodMode, period: Period, day: Day): Record<string, string> | null => place(mode, period, day)?.query ?? null;

/** The period as the page will name it: "Last month", "End of last month", "1 November 2026 – 30 November 2026". */
export const periodWords = (mode: PeriodMode, period: Period, day: Day): string | null => place(mode, period, day)?.words ?? null;
