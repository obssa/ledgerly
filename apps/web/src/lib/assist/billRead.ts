import { parse, timesFactor, toString } from "@/lib/decimal";
import { rowsOf, type PdfText } from "@/lib/pdfRead";
import type { Fill } from "./handoff";
import { fit, type Choice, type Named } from "./match";

/*
 * Step 12: a supplier's bill saved as a PDF that carries its text, read into New bill. Plain rules over the PDF's
 * pieces of text, the same answer every time, nothing sent anywhere: the supplier (by the tax number printed on it,
 * else the one supplier whose whole name is on it), the bill number, the date, the lines, the VAT and the total.
 *
 * Only Latin letters and Western digits are read. What cannot be read for certain is left empty and said, never
 * guessed: a date that could be read two ways (03/04/2026), a date far from today (one in the Ethiopian calendar
 * reads as years ago), figures that do not add up. The form then fills itself through its own handlers, so tax,
 * terms and the supplier's usual account follow its rules; the total read from the bill is shown beside the form's
 * own, to compare.
 */

export interface BillLine { description: string; quantity: string; price: string; amount: string }

export interface BillRead {
  number: string | null;
  /** yyyy-mm-dd; null when there is none, it could be read two ways, or it is far from today. */
  date: string | null;
  /** The date as printed, when it was not taken. */
  datePrinted: string | null;
  subtotal: string | null;
  vat: string | null;
  total: string | null;
  /** The bill's lines, only when they add up to its subtotal. */
  lines: BillLine[];
  /** Every line of text, top to bottom: where the supplier's name and tax number are looked for. */
  text: string[];
}

/** Largest bill file read: a few pages, well under the server's limit for a form. */
export const BILL_MAX_BYTES = 5 * 1024 * 1024;

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONEY = /(?<![\d.,])(?:\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+\.\d{1,2}|\d+)(?![\d%,]|\.\d)/g;

/** An amount as printed ("1,250.5", "ETB 300") as a plain decimal string with two places; null when it is none. */
export function amountOf(text: string): string | null {
  const t = text.replace(/\b(etb|birr|br)\b\.?/gi, "").trim();
  if (!/^\(?-?\d[\d,]*(\.\d{1,2})?\)?$/.test(t)) return null;
  if (t.includes(",") && !/^\(?-?\d{1,3}(,\d{3})+(\.\d{1,2})?\)?$/.test(t)) return null;
  const plain = t.replace(/[(),]/g, "");
  if (plain.startsWith("-")) return null;
  return toString(parse(plain));
}

/** The amounts in a line of text, left to right; a percentage ("15%") is not one. */
function amountsIn(text: string): string[] {
  return [...text.replace(/\d+(\.\d+)?\s*%/g, " ").matchAll(MONEY)].map((m) => amountOf(m[0])).filter((a): a is string => a !== null);
}

const day = (y: number, m: number, d: number): string | null => {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
const year = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));

/** A date as printed, read: "certain" with the day, "two ways" when day and month could swap, null when it is none. */
export function dateOf(text: string): { printed: string; day: string | null } | null {
  let m = text.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})\b/);
  if (m) return { printed: m[0], day: day(Number(m[1]), Number(m[2]), Number(m[3])) };
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m) {
    const a = Number(m[1]), b = Number(m[2]), y = year(m[3]);
    // Day first unless that cannot be; both possible and different: it could be read two ways, so it is not taken.
    if (a > 12) return { printed: m[0], day: day(y, b, a) };
    if (b > 12) return { printed: m[0], day: day(y, a, b) };
    return { printed: m[0], day: a === b ? day(y, a, b) : null };
  }
  m = text.match(/\b(\d{1,2})(?:st|nd|rd|th)?[ -]([A-Za-z]{3,9})\.?[ ,-]+(\d{4}|\d{2})\b/);
  if (m && MONTHS.includes(m[2].slice(0, 3).toLowerCase())) return { printed: m[0], day: day(year(m[3]), MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, Number(m[1])) };
  m = text.match(/\b([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (\d{4})\b/);
  if (m && MONTHS.includes(m[1].slice(0, 3).toLowerCase())) return { printed: m[0], day: day(Number(m[3]), MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, Number(m[2])) };
  return null;
}

/** Days from one date to another, both yyyy-mm-dd. */
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

const NUMBER = /\b(?:invoice|inv|receipt|bill|fs|cash sales?|sales|ref(?:erence)?|doc(?:ument)?)\.?\s*(?:no\.?|number|num|#)\s*[:.#-]?\s*([A-Za-z0-9][A-Za-z0-9/-]{0,29})/i;
const TOTAL = /\b(grand total|total amount|total payable|amount payable|amount due|total due|net payable|net total|total)\b/i;
const TOTAL_FIRST = /\b(grand total|total payable|amount payable|amount due|total due|net payable)\b/i;
const NOT_TOTAL = /\b(sub[- ]?total|total (vat|tax)|vat total|tax total|before|excl\w*|qty|quantity|items?|discount|paid|change|tendered|balance)\b/i;
const SUBTOTAL = /\b(sub[- ]?total|total before (vat|tax)|taxable amount|amount before (vat|tax)|total excl\w*)\b/i;
const VAT = /\b(vat|value added tax)\b/i;
const NOT_VAT = /\b(excl\w*|before|reg\w*|no\.?|number|tin|incl\w*)\b|sub[- ]?total|taxable/i;

const DESC_HEAD = /\b(description|item|items|particulars|details|product|service|goods)\b/i;
const QTY_HEAD = /\b(qty|quantity|qnty|no\. of)\b/i;
const PRICE_HEAD = /\b(unit price|price|rate|unit cost|u\. ?price)\b/i;
const AMOUNT_HEAD = /\b(amount|line total|total|ext\w*)\b/i;

type Row = { page: number; y: number; cells: PdfText[] };

const columnOf = (cell: PdfText, header: PdfText[]): number => {
  let best = 0, bestScore = -Infinity;
  header.forEach((h, i) => {
    const overlap = Math.min(cell.x + cell.w, h.x + h.w) - Math.max(cell.x, h.x);
    const score = overlap >= 0 ? overlap + 1000 : overlap;
    if (score > bestScore) { bestScore = score; best = i; }
  });
  return best;
};

const quantityOf = (text: string): string | null => (/^\d{1,9}(\.\d{1,4})?$/.test(text.replace(/,/g, "")) ? text.replace(/,/g, "") : null);

/** The bill's table of lines: under a header naming what, how many or at what price, and the amount; up to its totals. */
function linesOf(rows: Row[]): BillLine[] {
  const at = rows.findIndex((r) => {
    const t = r.cells.map((c) => c.text);
    return r.cells.length >= 3 && t.some((w) => DESC_HEAD.test(w)) && t.some((w) => AMOUNT_HEAD.test(w) && !PRICE_HEAD.test(w))
      && t.some((w) => QTY_HEAD.test(w) || PRICE_HEAD.test(w)) && !t.some((w) => amountOf(w) !== null);
  });
  if (at < 0) return [];
  const header = rows[at].cells;
  const kind: string[] = header.map((h) => (DESC_HEAD.test(h.text) ? "desc" : QTY_HEAD.test(h.text) ? "qty" : PRICE_HEAD.test(h.text) ? "price" : AMOUNT_HEAD.test(h.text) ? "amount" : "other"));
  const col = (k: string) => kind.lastIndexOf(k);
  const lines: BillLine[] = [];
  for (const row of rows.slice(at + 1)) {
    const text = row.cells.map((c) => c.text).join(" ");
    if (TOTAL.test(text) || SUBTOTAL.test(text) || VAT.test(text) || row.page !== rows[at].page) break;
    const cells = header.map(() => "");
    for (const c of row.cells) { const i = columnOf(c, header); cells[i] = cells[i] ? `${cells[i]} ${c.text}` : c.text; }
    const description = (cells[col("desc")] ?? "").trim();
    const amount = col("amount") >= 0 ? amountOf(cells[col("amount")]) : null;
    if (amount === null) {
      // No amount: the rest of the line above's description (a long one wraps), when it is words only.
      const last = lines.at(-1);
      if (last && description !== "" && cells.every((c, i) => i === col("desc") || c === "")) last.description = `${last.description} ${description}`.slice(0, 200);
      continue;
    }
    if (description === "") return [];
    const quantity = col("qty") >= 0 ? quantityOf(cells[col("qty")]) : null;
    const price = col("price") >= 0 ? amountOf(cells[col("price")]) : null;
    const fits = quantity !== null && price !== null && timesFactor(price, quantity) === amount;
    lines.push(fits ? { description: description.slice(0, 200), quantity, price, amount } : { description: description.slice(0, 200), quantity: "1", price: amount, amount });
    if (lines.length > 50) return [];
  }
  return lines;
}

/** The last amount in the first row that a label picks out, looking from the bottom (totals are below the lines). */
function labelled(texts: string[], want: RegExp, not?: RegExp): string | null {
  for (let i = texts.length - 1; i >= 0; i--) {
    if (!want.test(texts[i]) || (not && not.test(texts[i]))) continue;
    const amounts = amountsIn(texts[i]);
    if (amounts.length > 0) return amounts.at(-1)!;
  }
  return null;
}

/** What a bill's PDF says, as far as it can be read for certain. `today` is the company's date, yyyy-mm-dd. */
export function readBill(items: PdfText[], today: string): BillRead {
  const rows = rowsOf(items);
  const text = rows.map((r) => r.cells.map((c) => c.text).join("  "));

  let number: string | null = null;
  for (const t of text) {
    const m = t.match(NUMBER);
    if (m && /\d/.test(m[1]) && !dateOf(m[1])) { number = m[1]; break; }
  }

  let date: string | null = null, datePrinted: string | null = null;
  const dated = text.filter((t) => /\bdate\b/i.test(t) && !/\bdue\b/i.test(t)).concat(text);
  for (const t of dated) {
    const d = dateOf(t);
    if (!d) continue;
    const far = d.day !== null && (daysBetween(d.day, today) > 400 || daysBetween(today, d.day) > 60);
    if (d.day !== null && !far) date = d.day;
    else datePrinted = d.printed;
    break;
  }

  let total = labelled(text, TOTAL_FIRST) ?? labelled(text, TOTAL, NOT_TOTAL);
  const vat = labelled(text, VAT, NOT_VAT);
  let subtotal = labelled(text, SUBTOTAL);
  // The three must add up; when they do not, the total and the VAT are taken (they are what is owed and claimed).
  if (total !== null && vat !== null) {
    const rest = toString(parse(total) - parse(vat));
    if (subtotal === null || subtotal !== rest) subtotal = parse(rest) > 0n ? rest : null;
  } else if (total === null && subtotal !== null) {
    total = vat !== null ? toString(parse(subtotal) + parse(vat)) : subtotal;
  } else if (total !== null && subtotal === null) {
    subtotal = total;
  }

  let lines = linesOf(rows);
  if (lines.length > 0) {
    const sum = toString(lines.reduce((s, l) => s + parse(l.amount), 0n));
    if (sum !== subtotal) lines = [];
  }
  return { number, date, datePrinted, subtotal, vat, total, lines, text };
}

const squeeze = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, "");

/**
 * Who the bill is from, among the company's suppliers: the one whose tax number is printed on it, else the one whose
 * whole name is. Two that fit: both are offered, none chosen.
 */
export function supplierOf(read: BillRead, suppliers: readonly Named[]): { sure: Choice | null; maybe: Choice[] } {
  const choice = (s: Named): Choice => ({ id: s.id, name: s.name, ...(s.also ? { note: s.also } : {}) });
  const tokens = new Set(read.text.flatMap((t) => t.replace(/(\d)[ -](?=\d)/g, "$1").split(/[^A-Za-z0-9]+/)).map(squeeze).filter((t) => t.length >= 5));
  const byNumber = suppliers.filter((s) => s.also && squeeze(s.also).length >= 5 && tokens.has(squeeze(s.also)));
  if (byNumber.length === 1) return { sure: choice(byNumber[0]), maybe: [] };
  if (byNumber.length > 1) return { sure: null, maybe: byNumber.slice(0, 5).map(choice) };
  const top = read.text.slice(0, 20);
  const byName = suppliers.filter((s) => s.name.replace(/[^A-Za-z0-9]/g, "").length >= 4 && top.some((t) => fit(s.name, { id: "", name: t }) >= 2));
  if (byName.length === 1) return { sure: choice(byName[0]), maybe: [] };
  return { sure: null, maybe: byName.slice(0, 5).map(choice) };
}

/** New bill, filled from what was read: the supplier, the date, and the lines (one line of the subtotal when the lines could not be read). */
export function billFill(read: BillRead, supplier: Choice | null): Fill | null {
  const lines = read.lines.length > 0
    ? read.lines.map((l) => ({ item: l.description, quantity: l.quantity, price: l.price }))
    : read.subtotal !== null ? [{ item: read.number ? `As on bill ${read.number}` : "As on the bill", quantity: "1", price: read.subtotal }] : [];
  const said = { ...(supplier ? { party: supplier.name } : {}), ...(read.date ? { date: read.date } : {}), ...(lines.length ? { lines } : {}) };
  if (Object.keys(said).length === 0) return null;
  return { form: "bill", said, ...(supplier ? { party: supplier } : {}), items: lines.map(() => null), accounts: [], categories: lines.map(() => null) };
}

/** What could not be put in, in plain words, for the notice over the form. */
export function billNotes(read: BillRead, supplier: { sure: Choice | null; maybe: Choice[] }): string[] {
  const notes: string[] = [];
  if (!supplier.sure) {
    notes.push(supplier.maybe.length > 1
      ? `The bill could be from ${supplier.maybe.map((m) => m.name).join(" or ")}: choose the supplier.`
      : "No supplier of yours was found on the bill (by tax number or name): choose the supplier, or add them first.");
  }
  if (!read.number) notes.push("No bill number was found: type the supplier's number from the bill.");
  if (!read.date) notes.push(read.datePrinted ? `The date on the bill, ${read.datePrinted}, was not taken (it could be read two ways, or is in another calendar): enter it.` : "No date was found on the bill: enter it.");
  if (read.total === null) notes.push("No total was found on the bill: type its lines in.");
  else if (read.lines.length === 0) notes.push("Its lines were not read one by one, so it has one line of the amount before VAT: split it if you like.");
  return notes;
}
