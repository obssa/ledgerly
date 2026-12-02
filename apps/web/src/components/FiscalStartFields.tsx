"use client";

import { useId, useState } from "react";
import { ETHIOPIAN_MONTHS, ETHIOPIAN_MONTH_HINTS, ethiopianMonthFor, gregorianMonthFor } from "@/lib/ethiopian";
import { todayIn } from "@/lib/dates";
import { fiscalYearContaining, fiscalYearWords } from "@/lib/fiscalYear";

const GREGORIAN = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The calendar of the books and the month their fiscal year starts in, together: the month is a month of that calendar
 * (the API reads it so: app/Support/FiscalCalendar.php). With the Ethiopian calendar the months are Meskerem to Nehase,
 * each with the Gregorian months it falls in; switching calendar keeps the season (July becomes Hamle, and back).
 * Under them, the fiscal year this gives, its first and last day, in both calendars when the books are kept in the
 * Ethiopian one: worked out as the API does (lib/fiscalYear.ts), from the company's today (`today`).
 */
export function FiscalStartFields({ calendars, defaultCalendar, defaultMonth, calendarDisabled, monthDisabled, calendarRequired, monthRequired, ethiopianLabel = "Ethiopian calendar (E.C.)", today }: {
  calendars: string[];
  defaultCalendar: string;
  defaultMonth: number;
  calendarDisabled?: boolean;
  monthDisabled?: boolean;
  calendarRequired?: boolean;
  monthRequired?: boolean;
  ethiopianLabel?: string;
  /** The company's today, "YYYY-MM-DD" (Addis Ababa's when there is no company yet). */
  today?: string;
}) {
  const [calendar, setCalendar] = useState(defaultCalendar);
  const [month, setMonth] = useState(defaultMonth);
  const calendarId = useId(), monthId = useId();
  const ethiopian = calendar === "ethiopian";
  const [day] = useState(() => today ?? todayIn("Africa/Addis_Ababa"));
  const year = fiscalYearContaining(day, calendar, month);
  return (
    <>
      <div>
        <label className="field-label" htmlFor={calendarId}>Calendar</label>
        <select className="field" id={calendarId} name="calendar" value={calendar} disabled={calendarDisabled} required={calendarRequired}
          onChange={(e) => {
            const next = e.target.value;
            if (next !== calendar) setMonth(next === "ethiopian" ? ethiopianMonthFor(month) : gregorianMonthFor(month));
            setCalendar(next);
          }}>
          {calendars.map((c) => <option key={c} value={c}>{c === "ethiopian" ? ethiopianLabel : "Gregorian calendar"}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor={monthId}>Fiscal year starts in</label>
        <select className="field" id={monthId} name="fiscal_year_start_month" value={month} disabled={monthDisabled} required={monthRequired} onChange={(e) => setMonth(Number(e.target.value))}>
          {(ethiopian ? ETHIOPIAN_MONTHS.slice(0, 12) : GREGORIAN).map((m, i) => (
            <option key={m} value={i + 1}>
              {ethiopian ? `${m} (${ETHIOPIAN_MONTH_HINTS[i]})${i === 10 ? ": the tax year" : ""}` : `${m}${i === 6 ? " (usual in Ethiopia)" : ""}`}
            </option>
          ))}
        </select>
      </div>
      {/* The year this gives, opening and closing day, so an Ethiopian or a Gregorian year is never mistaken for the other. */}
      <p className="col-span-full -mt-1 rounded-lg border border-line px-3 py-2 text-[13px] text-muted" aria-live="polite">
        Fiscal year now: <strong className="num font-semibold text-ink">{fiscalYearWords(year, calendar)}</strong>
        {ethiopian ? ". Every year opens on 1 " + ETHIOPIAN_MONTHS[month - 1] + "." : `. Every year opens on 1 ${new Intl.DateTimeFormat("en-GB", { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2000, month - 1, 1)))}.`}
      </p>
    </>
  );
}
