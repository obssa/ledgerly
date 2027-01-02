import type { Account, Dimension } from "./api";
import { padMoney } from "./amountFormat";
import { parseDate, type DatePrefs } from "./dates";
import { normalizeHeading } from "./importMatch";
import { controlSide, journalAccounts, namesFor, ratesOn, type JournalLineInput, type JournalName, type JournalTaxRate } from "./journal";

/*
 * Import lines (30 Dec 2026): the lines of one journal brought into the journal form from an Excel workbook, a CSV
 * file or rows pasted from a spreadsheet, to be checked and saved as typed lines are. Nothing is posted here: each row
 * becomes a line of the form, with its account, amount, description, name, tax and tracking found by code or name
 * among what the form offers. What cannot be placed is left blank on its line and said in a note, so the person
 * finishes it on the form. Several journals in one file are for Import journals (the Import page), which posts them.
 */

/** The most lines one import puts on a journal. */
export const MAX_IMPORT_LINES = 500;

type Field = "journal_number" | "date" | "account" | "debit" | "credit" | "description" | "name" | "currency" | "fx_rate" | "class" | "location"
  | "project" | "tax_code" | "memo" | "due_date" | "contact_email" | "contact_phone" | "contact_tax_id";

/**
 * The headings a column goes by, as the Journals import reads them (apps/api ImportController::JOURNAL_COLUMNS, kept
 * in step by journalImport.test.ts), so its template serves both; and Due date, for a line on Accounts receivable or
 * payable. Headings are compared as normalizeHeading writes them ("Journal date" is journal_date).
 */
export const JOURNAL_LINE_COLUMNS: Record<string, Field> = {
  journal_number: "journal_number", journal_no: "journal_number", journal: "journal_number", reference: "journal_number", ref: "journal_number",
  entry: "journal_number", entry_number: "journal_number", jv: "journal_number",
  date: "date", journal_date: "date", entry_date: "date",
  account: "account", account_code: "account", code: "account", account_number: "account", account_name: "account", gl_account: "account",
  debit: "debit", dr: "debit", debits: "debit", credit: "credit", cr: "credit", credits: "credit",
  description: "description", line_description: "description",
  name: "name", contact: "name", customer: "name", supplier: "name", vendor: "name", customer_or_supplier: "name",
  currency: "currency", currency_code: "currency", exchange_rate: "fx_rate", fx_rate: "fx_rate",
  class: "class", location: "location", project: "project",
  tax_code: "tax_code", tax: "tax_code", tax_rate: "tax_code", vat_code: "tax_code",
  memo: "memo", narration: "memo",
  contact_email: "contact_email", email: "contact_email", contact_phone: "contact_phone", phone: "contact_phone",
  contact_tax_id: "contact_tax_id", tax_id: "contact_tax_id", tin: "contact_tax_id",
  due_date: "due_date", due: "due_date", due_on: "due_date",
};

/**
 * Text from a spreadsheet as rows of cells: CSV with commas or semicolons, or the tab-separated rows a spreadsheet
 * copies. The separator is the one the first line has most of (tabs first). A cell in double quotes may hold the
 * separator, a line break and "" for a quote; a quote inside an unquoted cell (6" pipe) is kept as it is.
 */
export function parseDelimited(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, "");
  const head = t.split(/\r\n|\n|\r/, 1)[0] ?? "";
  const count = (ch: string) => head.split(ch).length - 1;
  const [tabs, semis, commas] = [count("\t"), count(";"), count(",")];
  const d = tabs > 0 && tabs >= semis && tabs >= commas ? "\t" : semis > commas ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let started = false;   // the cell has something in it (a quote opens a quoted cell only at its start)
  const endCell = () => { row.push(cell); cell = ""; started = false; };
  const endRow = () => { endCell(); rows.push(row); row = []; };
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"' && !started) { quoted = true; started = true; }
    else if (ch === d) endCell();
    else if (ch === "\r" || ch === "\n") { if (ch === "\r" && t[i + 1] === "\n") i++; endRow(); }
    else { cell += ch; started = true; }
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

/** What the form has, to find a file's accounts, names, tax codes and tracking in. */
export interface ImportContext {
  /** Every account the form was given (its options); the journal's own list is worked out from them. */
  accounts: Account[];
  base: string;
  /** The journal's currency as the form has it, and the company's currencies. */
  currency: string;
  currencies: string[];
  names: JournalName[];
  dimensions: Dimension[];
  taxRates: JournalTaxRate[];
  /** The journal's date as the form has it (Y-m-d): the tax rates in effect on it, when the file gives no date. */
  date: string;
  prefs: DatePrefs;
  /** The number the first imported line takes on the form (after the lines already there, when they are kept). */
  firstLine?: number;
  /** The class, location or project columns turned off for the journal entry form: a file's column of one is not read. */
  off?: readonly ("class" | "location" | "project")[];
}

/** One journal read from a file: its lines, what could not be placed, and its own date, number, memo and currency if it gives them. */
export interface ImportedJournal {
  lines: JournalLineInput[];
  notes: string[];
  /** The file's columns that are not read. */
  ignored: string[];
  date?: string;
  reference?: string;
  memo?: string;
  currency?: string;
  fxRate?: string;
}

export type ImportOutcome = { ok: true; journal: ImportedJournal } | { ok: false; error: string; several?: boolean };

const COLUMNS_NEEDED = 'The first line names the columns: "Account" (its code or its name), "Debit" and "Credit"; "Description", "Name", '
  + '"Tax code", "Class", "Location", "Project" and "Due date" if you have them.';

/** An amount as a file writes it, signed: "1,250.00", "1 250", "-300", "(300.00)"; null when it is not one. */
function amountOf(text: string): string | null {
  let v = text.replace(/[,\s\u00a0\u202f]/g, "");
  let negative = false;
  if (/^\(.*\)$/.test(v)) { negative = true; v = v.slice(1, -1); }
  if (v.startsWith("-")) { negative = !negative; v = v.slice(1); }
  if (!/^\d{1,18}(\.\d{1,2})?$/.test(v)) return null;
  return (negative ? "-" : "") + v.replace(/^0+(?=\d)/, "");
}
const isZero = (v: string) => /^-?0*(\.0*)?$/.test(v);

/** Values by lower-case key; null where two share one. */
function index<T>(items: T[], keys: (item: T) => string[]): Map<string, T | null> {
  const out = new Map<string, T | null>();
  for (const item of items) {
    for (const k of new Set(keys(item).map((s) => s.trim().toLowerCase()).filter(Boolean))) out.set(k, out.has(k) && out.get(k) !== item ? null : item);
  }
  return out;
}

/**
 * The rows of a file (the first names the columns) as the lines of one journal. Refused as a whole only when the
 * columns are not there, no row has an amount, there are too many rows, or the file holds several journals or a
 * currency the company does not use; anything else that does not fit is left for the form, with a note.
 */
export function readJournalRows(rows: string[][], ctx: ImportContext): ImportOutcome {
  const filled = rows.map((r, i) => ({ cells: r, row: i + 1 })).filter((r) => r.cells.some((c) => c.trim() !== ""));
  if (filled.length === 0) return { ok: false, error: "The file is empty: nothing to import." };
  // The headings: the first line that names an account and a debit or credit column. A sheet may have a title or a
  // date above them (Payroll for November); what is above is left out.
  const fieldsOf = (cells: string[]) => cells.map((h) => JOURNAL_LINE_COLUMNS[normalizeHeading(h)]);
  const headAt = filled.slice(0, 20).findIndex((r) => {
    const f = fieldsOf(r.cells);
    return f.includes("account") && (f.includes("debit") || f.includes("credit"));
  });
  if (headAt < 0) return { ok: false, error: COLUMNS_NEEDED };
  const head = filled[headAt];
  const body = filled.slice(headAt + 1);
  const at = new Map<Field, number>();
  const ignored: string[] = [];
  const off: readonly string[] = ctx.off ?? [];
  fieldsOf(head.cells).forEach((f, i) => {
    if (f && off.includes(f)) ignored.push(`${head.cells[i].trim()} (turned off for this form under Settings, Forms)`);
    else if (f && !at.has(f)) at.set(f, i);
    else if (!f && head.cells[i].trim() !== "") ignored.push(head.cells[i].trim());
  });
  const cell = (cells: string[], f: Field) => (at.has(f) ? (cells[at.get(f)!] ?? "").trim() : "");

  // The rows with an amount, and the journals they belong to: by journal number, or by date in a file without numbers.
  type Row = { cells: string[]; row: number; debit: string | null; credit: string | null; bad: string | null };
  const taken: Row[] = [];
  const numbers = new Map<string, string>();
  const dates = new Set<string>();
  for (const r of body) {
    const [dt, ct] = [cell(r.cells, "debit"), cell(r.cells, "credit")];
    const [d, c] = [dt === "" ? "" : amountOf(dt), ct === "" ? "" : amountOf(ct)];
    const bad = d === null ? `the debit "${dt}" is not an amount` : c === null ? `the credit "${ct}" is not an amount` : null;
    if (!bad && (d === "" || isZero(d!)) && (c === "" || isZero(c!))) continue;   // a row with no amount, as Import journals leaves it out
    taken.push({ cells: r.cells, row: r.row, debit: d || null, credit: c || null, bad });
    const n = cell(r.cells, "journal_number");
    if (n !== "" && !numbers.has(n.toLowerCase())) numbers.set(n.toLowerCase(), n);
    const date = cell(r.cells, "date");
    if (date !== "") dates.add(parseDate(date, ctx.prefs) ?? date);
  }
  if (taken.length === 0) return { ok: false, error: "No row of the file has a debit or a credit." };
  if (numbers.size > 1 || (numbers.size === 0 && dates.size > 1)) {
    const list = numbers.size > 1 ? [...numbers.values()] : [...dates];
    const shown = `${list.slice(0, 3).join(", ")}${list.length > 3 ? ", …" : ""}`;
    return {
      ok: false, several: true,
      error: `The file has ${list.length} journals (${numbers.size > 1 ? "" : "dated "}${shown}). Import lines brings in one journal's lines: keep one journal's rows, or bring them all in at once with Import journals.`,
    };
  }
  if (taken.length > MAX_IMPORT_LINES) return { ok: false, error: `The file has ${taken.length} lines; one journal takes up to ${MAX_IMPORT_LINES}. Split it in two.` };

  const notes: string[] = [];
  const first = (f: Field) => taken.map((r) => cell(r.cells, f)).find((v) => v !== "") ?? "";

  // The journal's own date, number, memo, currency and rate, when the file gives them.
  const dateText = first("date");
  const date = dateText ? parseDate(dateText, ctx.prefs) : null;
  if (dateText && !date) notes.push(`The journal date "${dateText}" is not a date: the form keeps its own date.`);
  const currencyText = first("currency").toUpperCase();
  const currency = currencyText || ctx.currency;
  if (currencyText && currencyText !== ctx.currency && !ctx.currencies.includes(currencyText)) {
    return { ok: false, error: `The file's currency is ${currencyText}, which is not one of the company's currencies. Take the Currency column out, or add the currency first.` };
  }
  const rateText = first("fx_rate").replace(/[,\s]/g, "");
  const fxRate = currency !== ctx.base && /^\d{1,12}(\.\d{1,6})?$/.test(rateText) && !isZero(rateText) ? rateText : undefined;
  if (rateText && currency !== ctx.base && !fxRate) notes.push(`The exchange rate "${first("fx_rate")}" is not a rate: check the rate on the form.`);
  const on = date ?? ctx.date;

  // What a line names, found among what the form offers.
  const offered = new Set(journalAccounts(ctx.accounts, ctx.base, currency, true).map((a) => a.id));
  const byCode = index(ctx.accounts, (a) => [a.code]);
  const byName = index(ctx.accounts, (a) => [a.name]);
  const accountOf = (text: string): { account?: Account; problem?: string } => {
    const v = text.trim().toLowerCase();
    if (v === "") return { problem: "no account is named: choose it" };
    // Its code, its name, or both ("6200 Utilities", "6200 - Utilities"): the code before the name.
    let found = byCode.get(v);
    if (found === undefined) found = byName.get(v);
    const code = /^(\S+)\s*[-:]?\s+.+$/.exec(v)?.[1];
    if (found === undefined && code) found = byCode.get(code);
    if (found === null) return { problem: `two accounts are named "${text}": choose the one it is (or use its code in the file)` };
    if (!found) return { problem: `no account "${text}" in the chart: choose it, or add it with + Add new` };
    if (offered.has(found.id)) return { account: found };
    const why = !found.is_active ? "is archived"
      : found.currency && found.currency !== ctx.base && found.currency !== currency ? `is kept in ${found.currency}: it takes lines only on a journal in ${found.currency}`
      : "is kept by its documents (stock, deposits, retained earnings and the like) and takes no journal line";
    return { problem: `${found.code} ${found.name} ${why}: choose another account` };
  };
  const names = index(ctx.names, (n) => [n.name]);
  const rates = ratesOn(ctx.taxRates, on);
  const dims = new Map((["class", "location", "project"] as const).map((k) => [k, index(ctx.dimensions.filter((d) => d.kind === k && d.is_active), (d) => [d.code, d.name])]));

  const lines = taken.map((r, i): JournalLineInput => {
    const say = (what: string) => notes.push(`Line ${(ctx.firstLine ?? 1) + i} (row ${r.row} of the file): ${what}.`);
    const { account, problem } = accountOf(cell(r.cells, "account"));
    if (problem) say(problem);
    const line: JournalLineInput = { account_id: account?.id ?? "", debit: "", credit: "", description: cell(r.cells, "description").slice(0, 255) };

    // The amount on its side: a debit below zero is a credit, and the other way round.
    if (r.bad) say(`${r.bad}: type it on the line`);
    else if (r.debit && r.credit && !isZero(r.debit) && !isZero(r.credit)) say("it has a debit and a credit: type one of them on the line");
    else {
      const signed = r.debit && !isZero(r.debit) ? r.debit : `-${r.credit}`.replace(/^--/, "");
      if (signed.startsWith("-")) line.credit = padMoney(signed.slice(1));
      else line.debit = padMoney(signed);
    }

    // The customer or supplier: on Accounts receivable only a customer, on Accounts payable only a supplier.
    const side = controlSide(account);
    const word = side === "receivable" ? "customer" : "supplier";
    const nameText = cell(r.cells, "name");
    if (nameText) {
      const found = names.get(nameText.toLowerCase());
      if (found === null) say(`two customers or suppliers are named "${nameText}": choose the one it is`);
      else if (!found) say(`no customer or supplier named "${nameText}": choose one, or add them first`);
      else if (side && !namesFor([found], side).length) say(`${found.name} is not a ${word}: a line on Accounts ${side} names a ${word}`);
      else line.contact_id = found.id;
    } else if (side) say(`it is on Accounts ${side}: choose the ${word} under Name`);
    if (side) {
      const dueText = cell(r.cells, "due_date");
      const due = dueText ? parseDate(dueText, ctx.prefs) : null;
      if (dueText && !due) say(`the due date "${dueText}" is not a date: enter it on the line`);
      line.due_date = due ?? "";
    }

    const code = cell(r.cells, "tax_code");
    if (code) {
      const rate = rates.find((x) => x.code.toLowerCase() === code.toLowerCase());
      if (rate) line.tax_rate_id = rate.id;
      else say(`no tax code "${code}" is in effect on the journal's date: choose the rate on the line`);
    }
    for (const [kind, column] of [["class", "class_id"], ["location", "location_id"], ["project", "project_id"]] as const) {
      const v = cell(r.cells, kind);
      if (!v) continue;
      const found = dims.get(kind)!.get(v.toLowerCase());
      if (found === null) say(`two of your ${kind === "class" ? "classes" : `${kind}s`} are named "${v}": choose the one it is`);
      else if (!found) say(`no active ${kind} named or coded "${v}": choose it, or add it under Settings, Tracking`);
      else line[column] = found.id;
    }
    return line;
  });

  const reference = [...numbers.values()][0]?.slice(0, 40);
  const memo = first("memo").slice(0, 4000);
  return {
    ok: true,
    journal: {
      lines, notes, ignored,
      ...(date ? { date } : {}), ...(reference ? { reference } : {}), ...(memo ? { memo } : {}),
      ...(currencyText && currencyText !== ctx.currency ? { currency: currencyText } : {}), ...(fxRate ? { fxRate } : {}),
    },
  };
}
