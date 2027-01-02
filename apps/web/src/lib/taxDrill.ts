/* A rate's amount on a tax worksheet opens the documents behind it: the worksheet's own documents, narrowed to the rate. */

import type { TaxDocumentRow, TaxRateRow, TaxWithholdingCleared, TaxWithholdingLines, TaxWithholdingRegister, TaxWorksheet } from "./api";
import { parse, toString } from "./decimal";
import { PLAIN } from "./documentWithholding";

export type TaxSide = "sales" | "purchases";

/** What a document of a tax worksheet is called. */
export const TAX_DOC_LABEL: Record<string, string> = { invoice: "Invoice", credit_note: "Credit note", sales_receipt: "Cash sale", bill: "Bill", vendor_credit: "Supplier credit", expense: "Expense", journal: "Journal", deposit: "Bank deposit" };

/** The most documents a worksheet lists (the API's limit): at that many the list may be cut short, and no longer adds up to a rate. */
export const MAX_TAX_DOCUMENTS = 2000;

/**
 * Can a side's rates open their documents? Only when every document says what it has at each rate (a return filed
 * before that was kept does not) and the list is whole.
 */
export function rateDrillable(side: { rates: TaxRateRow[]; documents: TaxDocumentRow[] } | undefined): boolean {
  return Boolean(side) && side!.documents.length < MAX_TAX_DOCUMENTS && side!.documents.every((d) => d.by_rate !== undefined);
}

/** The documents with something at a rate, each with its taxable amount and tax at that rate alone: they add up to the rate's row. */
export function documentsAtRate(documents: TaxDocumentRow[], code: string): TaxDocumentRow[] {
  return documents.flatMap((d) => {
    const at = d.by_rate && !Array.isArray(d.by_rate) ? d.by_rate[code] : undefined;
    return at ? [{ ...d, taxable: at.taxable, tax: at.tax }] : [];
  });
}

/** The Filter of a tax worksheet (step 12), from its address: a side, a rate, a name or TIN, a number. In the web, as the worksheet is. */
export interface TaxFilter { side?: string; rate?: string; party?: string; number?: string }

const lower = (v: string | null | undefined) => (v ?? "").toLocaleLowerCase("en");

/**
 * A worksheet's documents the Filter keeps: the name or the TIN holds the words (any case); the number is the
 * document's whole number in any case, or found anywhere in their reference. The rate and the side are not here: a
 * rate narrows by documentsAtRate, a side shows its own documents only.
 */
export function matchTaxDocuments(rows: TaxDocumentRow[], f: TaxFilter): TaxDocumentRow[] {
  const party = lower(f.party?.trim()), number = lower(f.number?.trim());
  if (!party && !number) return rows;
  return rows.filter((d) => (!party || lower(d.contact).includes(party) || lower(d.tax_id).includes(party))
    && (!number || lower(d.number) === number || lower(d.reference).includes(number)));
}

/** The payments with tax withheld the Filter keeps (name or TIN; number is the certificate whole, or in the reference), with their totals. */
export function matchWithholding(register: TaxWithholdingRegister, f: TaxFilter): TaxWithholdingRegister {
  const party = lower(f.party?.trim()), number = lower(f.number?.trim());
  if (!party && !number) return register;
  const payments = register.payments.filter((p) => (!party || lower(p.contact).includes(party) || lower(p.tax_id).includes(party))
    && (!number || lower(p.certificate) === number || lower(p.reference).includes(number)));
  const sum = (k: "gross" | "withheld" | "base") => toString(payments.reduce((t, p) => t + parse(p[k] ?? p.gross), 0n));
  return { payments, gross: sum("gross"), ...(register.base !== undefined ? { base: sum("base") } : {}), tax: sum("withheld") };
}

/**
 * The bill and expense lines on a withholding account the Filter keeps (paid to the authority, paid in advance): the
 * name holds the words (any case); the number is the document's whole, or found in their reference. With their total.
 */
/** A tax's part of a withholding register: what it was withheld on where the lines say (null when none does), and the tax. */
export interface WithheldTax { key: string; name: string; rate: string | null; base: string | null; withheld: string; count: number }

/** What the payments of a register are called in its split by tax: a payment names no tax. */
export const ON_PAYMENTS = "On payments (no tax named)";

/**
 * A register's tax withheld, by tax: each document's lines under their tax and rate, then what names no tax, then the
 * payments, which name none. The parts add up to the register's total, so it works on what the Filter kept
 * (matchWithholding) as on the whole. Empty when no line names a tax: the split would only repeat the total.
 */
export function withheldByTax(register: TaxWithholdingRegister): WithheldTax[] {
  const groups = new Map<string, { name: string; rate: string | null; base: bigint | null; withheld: bigint; rows: Set<string>; order: number }>();
  const add = (key: string, order: number, name: string, rate: string | null, base: string | null | undefined, withheld: string, row: string) => {
    const g = groups.get(key) ?? { name, rate, base: null, withheld: 0n, rows: new Set<string>(), order };
    if (base !== null && base !== undefined) g.base = (g.base ?? 0n) + parse(base);
    g.withheld += parse(withheld);
    g.rows.add(row);
    groups.set(key, g);
  };
  for (const p of register.payments) {
    if (p.taxes && p.taxes.length > 0) {
      for (const t of p.taxes) {
        if (t.tax_rate_id) add(`${t.tax_rate_id}|${t.rate ?? ""}`, 0, t.name, t.rate, t.base, t.withheld, p.id);
        else add("none", 1, PLAIN, null, t.base, t.withheld, p.id);
      }
    } else if (p.type && p.type !== "payment") add("none", 1, PLAIN, null, null, p.withheld, p.id);
    else add("payments", 2, ON_PAYMENTS, null, p.base, p.withheld, p.id);
  }
  if (![...groups.values()].some((g) => g.order === 0)) return [];
  return [...groups.entries()]
    .sort(([, a], [, b]) => a.order - b.order || a.name.localeCompare(b.name, "en") || (a.rate ?? "").localeCompare(b.rate ?? "", "en"))
    .map(([key, g]) => ({ key, name: g.name, rate: g.rate, base: g.base === null ? null : toString(g.base), withheld: toString(g.withheld), count: g.rows.size }));
}
export function matchWithholdingLines(lines: TaxWithholdingLines, f: TaxFilter): TaxWithholdingLines {
  const party = lower(f.party?.trim()), number = lower(f.number?.trim());
  if (!party && !number) return lines;
  const kept = lines.lines.filter((l) => (!party || lower(l.contact).includes(party))
    && (!number || lower(l.number) === number || lower(l.reference).includes(number)));
  return { lines: kept, total: toString(kept.reduce((t, l) => t + parse(l.amount), 0n)) };
}

/**
 * The clearings of tax customers withheld the Filter keeps. A clearing is a journal of no customer or supplier, so a
 * name keeps none of them; a number keeps the journal of that whole number. With their total.
 */
export function matchCleared(cleared: TaxWithholdingCleared, f: TaxFilter): TaxWithholdingCleared {
  const party = lower(f.party?.trim()), number = lower(f.number?.trim());
  if (!party && !number) return cleared;
  const rows = party ? [] : cleared.rows.filter((r) => lower(r.display_number ?? String(r.number)) === number || String(r.number) === number);
  return { rows, total: toString(rows.reduce((t, r) => t + parse(r.amount), 0n)) };
}

/** The side the Filter chose, when it is one. */
export const chosenSide = (f: TaxFilter): TaxSide | undefined => (f.side === "sales" || f.side === "purchases" ? f.side : undefined);

/**
 * A side's documents as the worksheet lists them under its Filter (the page and its export alike): none when the
 * other side is chosen; those at the rate chosen (a rate of that side, or of both when no side is), each with its
 * amount at the rate; else every one (`all` keeps some: turnover tax lists the documents with tax); then those the
 * name or number keeps.
 */
export function taxDocuments(sheet: Pick<TaxWorksheet, "sales" | "purchases">, side: TaxSide, f: TaxFilter, all?: (d: TaxDocumentRow) => boolean): { rows: TaxDocumentRow[]; rate?: TaxRateRow; shown: boolean } {
  const s = sheet[side];
  const chosen = chosenSide(f);
  const shown = !chosen || chosen === side;
  const rate = f.rate && shown && s && rateDrillable(s) ? s.rates.find((r) => r.code === f.rate) : undefined;
  if (!shown || !s) return { rows: [], rate, shown };
  return { rows: matchTaxDocuments(rate ? documentsAtRate(s.documents, rate.code) : s.documents.filter((d) => !all || all(d)), f), rate, shown };
}

/** The total of the documents listed: taxable, tax and gross, as decimal strings. */
export function documentsTotal(rows: TaxDocumentRow[]): { taxable: string; tax: string; gross: string } {
  const taxable = rows.reduce((t, d) => t + parse(d.taxable), 0n), tax = rows.reduce((t, d) => t + parse(d.tax), 0n);
  return { taxable: toString(taxable), tax: toString(tax), gross: toString(taxable + tax) };
}
