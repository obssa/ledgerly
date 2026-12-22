import { parse, toBase, toString } from "./decimal";

/**
 * The opening balances form: one debit and one credit field per account, named "debit:<account id>" and
 * "credit:<account id>". An account kept in another currency has instead its balance in that currency,
 * "foreign_debit:<account id>" or "foreign_credit:<account id>", and the rate, "fx_rate:<account id>"; its value in the
 * company's currency is that balance at the rate, as the API books it. Amounts are decimal strings; thousands
 * separators are allowed. Empty rows are left out.
 */

export interface OpeningLine {
  account_id: string;
  debit?: string;
  credit?: string;
  foreign_debit?: string;
  foreign_credit?: string;
  fx_rate?: string;
}

const FIELDS = ["debit", "credit", "foreign_debit", "foreign_credit", "fx_rate"] as const;

const clean = (value: FormDataEntryValue | null): string => (typeof value === "string" ? value.replace(/[,\s]/g, "") : "");

/** The lines to send to PUT /opening-balances, in the order of the form. A field that is not a number is sent as is, so the API names it. */
export function openingLines(form: FormData): OpeningLine[] {
  const ids = new Set<string>();
  for (const key of form.keys()) {
    const [field, id] = key.split(":");
    if ((FIELDS as readonly string[]).includes(field) && id) ids.add(id);
  }
  const lines: OpeningLine[] = [];
  for (const id of ids) {
    const value = Object.fromEntries(FIELDS.map((f) => [f, clean(form.get(`${f}:${id}`))])) as Record<(typeof FIELDS)[number], string>;
    if (isBlank(value.debit) && isBlank(value.credit) && isBlank(value.foreign_debit) && isBlank(value.foreign_credit)) continue;
    const line: OpeningLine = { account_id: id };
    for (const f of ["debit", "credit", "foreign_debit", "foreign_credit"] as const) if (!isBlank(value[f])) line[f] = value[f];
    // The rate goes with a foreign balance only; without one the API takes the company's rate for the day.
    if ((line.foreign_debit || line.foreign_credit) && value.fx_rate !== "") line.fx_rate = value.fx_rate;
    lines.push(line);
  }
  return lines;
}

/** One row while typing: its debit and credit, or for an account in another currency its foreign balance and the rate. */
export interface OpeningValue {
  debit: string;
  credit: string;
  foreignDebit?: string;
  foreignCredit?: string;
  rate?: string;
}

/**
 * A foreign balance in the company's currency at the rate, rounded half-up as the API books it; null while the
 * amount or the rate is not a number yet.
 */
export function inBase(amount: string, rate: string): string | null {
  const a = amount.replace(/[,\s]/g, "");
  if (a.trim() === "" || !/^\d+(\.\d+)?$/.test(a)) return null;
  const v = toBase(parse(a), rate.replace(/[,\s]/g, ""));
  return v === null ? null : toString(v);
}

/**
 * Totals while typing, in the company's currency. Fields that are not numbers yet count as zero. difference = debits −
 * credits. `detail`: the receivables, payables and stock already entered from their open invoices, bills and stock
 * (read-only rows); they count too, so the difference is only what neither explains.
 */
export function openingTotals(values: OpeningValue[], detail: { debit: string; credit: string }[] = []): { debit: string; credit: string; difference: string } {
  let debit = 0n;
  let credit = 0n;
  for (const d of detail) {
    debit += safe(d.debit);
    credit += safe(d.credit);
  }
  for (const v of values) {
    if (v.foreignDebit !== undefined || v.foreignCredit !== undefined) {
      debit += safe(inBase(v.foreignDebit ?? "", v.rate ?? "") ?? "");
      credit += safe(inBase(v.foreignCredit ?? "", v.rate ?? "") ?? "");
      continue;
    }
    debit += safe(v.debit);
    credit += safe(v.credit);
  }
  return { debit: toString(debit), credit: toString(credit), difference: toString(debit - credit) };
}

function safe(value: string): bigint {
  try {
    return value.trim() === "" ? 0n : parse(value.replace(/[,\s]/g, ""));
  } catch {
    return 0n;
  }
}

/** Empty or zero: the row is not sent. */
export function isBlank(value: string): boolean {
  const v = value.replace(/[,\s]/g, "");
  return v === "" || /^0*(\.0*)?$/.test(v);
}
