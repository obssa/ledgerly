import { addDays, splitRange, type Calendar, type SplitUnit } from "./periods";
import { NONE, type LedgerDrill } from "./drill";
import type { Dims } from "./dims";
import type { PnlColumnsBy } from "./api";
import { parse } from "./decimal";

/** The "Display columns by" for the profit and loss, in its order. */
export const DISPLAY_BY = [["total", "Total only"], ["month", "Months"], ["quarter", "Quarters"], ["year", "Years"], ["contact", "Customers and suppliers"],
  ["location", "Locations"], ["class", "Classes"], ["project", "Projects"]] as const;
export type DisplayBy = (typeof DISPLAY_BY)[number][0];
export const pickDisplayBy = (v: unknown): DisplayBy => (DISPLAY_BY.some(([k]) => k === v) ? (v as DisplayBy) : "total");

/**
 * The basis of the profit and loss: the one asked for (basis=accrual or basis=cash), else the company's "Profit and
 * loss defaults to" setting, else accrual. The page, its export and its footer all take it from here, so the figures
 * and the label always agree.
 */
export const pickBasis = (asked: unknown, companyDefault: string | null | undefined): "accrual" | "cash" =>
  asked === "cash" || asked === "accrual" ? asked : companyDefault === "cash" ? "cash" : "accrual";

/**
 * What to ask the API for: the grouping, and for a period grouping the first day of each column with its header in
 * the company's calendar. null when there would be more than 60 columns (a shorter period, or longer columns).
 */
export function columnsRequest(by: Exclude<DisplayBy, "total">, range: { from: string; to: string }, cal: Calendar):
  { by: PnlColumnsBy; starts?: string; labels?: string[] } | null {
  if (by === "contact" || by === "location" || by === "class" || by === "project") return { by };
  const split = splitRange(range, by as SplitUnit, cal);
  if (!split) return null;
  return { by: "period", starts: split.map((s) => s.from).join(","), labels: split.map((s) => s.label) };
}

/** A share of income, to one decimal ("12.5%"); a dash when there is no income. Exact: decimal strings, no floats. */
export function percentOf(part: string, whole: string): string {
  const w = parse(whole);
  if (w === 0n) return "—";
  const tenths = (parse(part) * 1000n) / w;
  const abs = tenths < 0n ? -tenths : tenths;
  return `${tenths < 0n ? "−" : ""}${abs / 10n}.${abs % 10n}%`;
}

/**
 * What narrows the ledger to one column of the profit and loss in columns: the column's own days (a period column
 * runs from its first day to the day before the next one starts), or its customer or supplier, location, class or
 * project (the lines with none for the "Not specified" column), within the report's period and filter. "total" is the
 * whole period.
 */
export function columnDrill(o: { by: PnlColumnsBy; keys: string[]; starts: string[]; from: string; to: string; dims: Dims }, column: number | "total"):
  Pick<LedgerDrill, "from" | "to" | "dims" | "contact"> {
  const whole = { from: o.from, to: o.to, dims: o.dims };
  if (column === "total") return whole;
  if (o.by === "period") {
    const from = o.starts[column];
    if (!from) return whole;
    return { ...whole, from, to: column + 1 < o.starts.length ? addDays(o.starts[column + 1], -1) : o.to };
  }
  const key = o.keys[column] || NONE;
  if (o.by === "contact") return { ...whole, contact: key };
  return { ...whole, dims: { ...o.dims, [`${o.by}_id`]: key } };
}
