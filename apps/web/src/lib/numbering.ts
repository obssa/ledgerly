import { fromGregorian } from "./ethiopian";
import { fiscalYearContaining } from "./fiscalYear";

/** How the date shows in a document number (116): month and year of the document, its fiscal year, or not at all. */
export type DatePart = "month_year" | "fiscal_year" | "none";

export const DATE_PARTS: { value: DatePart; label: string }[] = [
  { value: "month_year", label: "Month and year" },
  { value: "fiscal_year", label: "Fiscal year" },
  { value: "none", label: "No date" },
];

/**
 * The date between prefix and counter for a document dated `day`, as the API writes it (DocumentNumbers::stem):
 * "12-2026-" (month and year, in E.C. for an Ethiopian-calendar company: "03-2019-"; a Pagume date counts as Nehase, 12), "2027-" (the fiscal year, named by
 * the year it ends in, in the company's calendar) or "".
 */
export function numberStems(day: string, calendar: string, startMonth: number): Record<DatePart, string> {
  const end = fiscalYearContaining(day, calendar, startMonth).end;
  if (calendar === "ethiopian") {
    const e = fromGregorian(day);
    return { month_year: `${String(Math.min(e.month, 12)).padStart(2, "0")}-${e.year}-`, fiscal_year: `${fromGregorian(end).year}-`, none: "" };
  }
  const [y, m] = day.split("-");
  return { month_year: `${m}-${y}-`, fiscal_year: `${end.slice(0, 4)}-`, none: "" };
}

/** "INV-12-2026-0001": prefix, date, counter padded to the company's digits. */
export function exampleNumber(prefix: string, stem: string, padding: number, n = 1): string {
  return `${prefix}${stem}${String(n).padStart(Math.min(Math.max(padding, 1), 8), "0")}`;
}

/**
 * The number a new document of this kind is given (108): the next in its sequence, or "" where numbers are typed from
 * a book. The form (InvoiceForm) and the page's title (FormValue) offer the same one.
 */
export function suggestedNumber(options: { manualNumbers: boolean; numbers?: { doc_type: string; mode: string; next_number: string }[] }, kind: string): string {
  const numbering = options.numbers?.find((n) => n.doc_type === kind);
  const manual = numbering ? numbering.mode === "manual" : options.manualNumbers;
  return manual ? "" : numbering?.next_number ?? "";
}
