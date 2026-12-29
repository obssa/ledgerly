import SAMPLES from "./import-samples.json";
import { textFileProblem } from "./statements";
import { formatDate, type DatePrefs } from "./dates";

/** Module 1: what can be brought in from a spreadsheet (Excel or CSV), and what each needs. Columns and samples: import-samples.json. */
export const IMPORT_KINDS = {
  accounts: {
    label: "Chart of accounts",
    required: "Code, Name and Type are required. A parent is listed above its accounts; codes already in the chart are skipped.",
  },
  "bank-accounts": {
    label: "Bank and cash accounts",
    required: "Name and Kind (bank, cash or mobile money) are required. A sub-account names its main account under Sub-account of, listed above it or open already, and takes the code beside it. Accounts already open are skipped; their balances come from the opening balances.",
  },
  customers: { label: "Customers" },
  suppliers: { label: "Suppliers" },
  items: { label: "Products and services" },
  "opening-balances": {
    label: "Opening balances",
    required: "Your trial balance at the conversion date, one line per account. It replaces the opening balances entered before; any difference goes to opening balance equity. Receivables, payables and stock come from their open invoices, bills and stock counts.",
  },
  "open-invoices": {
    label: "Open invoices",
    required: "Customer, Invoice number, Date and Amount are required: what each customer still owed on the conversion date. Dates as 2026-06-15 or in your date format. A customer not in Evenbooks yet can be added by the import.",
  },
  "open-bills": {
    label: "Open bills",
    required: "Supplier, Supplier invoice number, Date and Amount are required: what was still owed to each supplier on the conversion date.",
  },
  "stock-on-hand": {
    label: "Stock on hand",
    required: "Item, Quantity and Unit cost are required: what was on hand on the conversion date, per item and warehouse. It is entered as opening stock (inventory against opening balance equity).",
  },
  "fixed-assets": {
    label: "Fixed assets",
    required: "Code, Name, Acquired on and Cost are required; a straight line asset needs its useful life, a reducing balance one its annual rate. Depreciation to date is what the old books had charged by the conversion date.",
  },
  journals: {
    label: "Journals",
    required: "Journal date, Account (its code or its name), and Debit or Credit are required. Rows with the same Journal number are one journal and keep that number; each journal balances, its tax included, and is dated after the conversion date (the opening balances cover everything up to it). A line on Accounts receivable or payable names the customer or supplier under Name. A Tax code adds the tax on its own line. They post as manual journals (above the approval limit they wait for approval), all or none. Stock is not journalled: it comes from its documents.",
  },
} as const;

/** A column of a sample file: its heading (as the importer reads it), whether it is required, how it is written. */
export interface SampleColumn { heading: string; required: boolean; type: "text" | "amount" | "date" | "number"; note: string }
export interface Sample { columns: SampleColumn[]; rows: string[][] }

/** The kinds that have a sample file: every import, a bank statement, and one journal's lines (Import lines on the journal form). */
export type TemplateKind = keyof typeof IMPORT_KINDS | "statement" | "journal-lines";

export function isTemplateKind(v: unknown): v is TemplateKind {
  return typeof v === "string" && (v === "statement" || v === "journal-lines" || v in IMPORT_KINDS);
}

/**
 * Import lines (30 Dec 2026): one journal's lines, for the journal form (lib/journalImport.ts). The same headings as
 * the Journals import, less what belongs to the journal itself (the form has its date, number, memo and currency),
 * and Due date for a line on Accounts receivable or payable.
 */
const JOURNAL_LINES_SAMPLE: Sample = {
  columns: [
    { heading: "Account", required: true, type: "text", note: "The account's code or its name" },
    { heading: "Debit", required: false, type: "amount", note: "A debit or a credit on each row; the journal balances, its tax included" },
    { heading: "Credit", required: false, type: "amount", note: "" },
    { heading: "Description", required: false, type: "text", note: "The line's own words" },
    { heading: "Name", required: false, type: "text", note: "A customer or supplier; needed on Accounts receivable or payable" },
    { heading: "Tax code", required: false, type: "text", note: "The amount is before tax; the tax is added on its own line" },
    { heading: "Class", required: false, type: "text", note: "By name or code" },
    { heading: "Location", required: false, type: "text", note: "By name or code" },
    { heading: "Project", required: false, type: "text", note: "By name or code" },
    { heading: "Due date", required: false, type: "date", note: "On Accounts receivable or payable: when it falls due; empty: aged from the journal's date" },
  ],
  rows: [
    ["6900", "15000", "", "Audit of the year", "", "VAT15", "", "", "", ""],
    ["Accounts payable", "", "17250", "Invoice 2026-88", "Addis Packaging PLC", "", "", "", "", "2026-12-31"],
  ],
};

/** The sample file of a kind: its columns and a few rows to replace with your own. */
export function sampleOf(kind: TemplateKind): Sample {
  if (kind === "journal-lines") return JOURNAL_LINES_SAMPLE;
  return (SAMPLES as unknown as Record<TemplateKind, Sample>)[kind];
}

/**
 * Step 11: the sample's rows with their dates written as the company writes them (its Date format and calendar), as
 * the importer reads them; stored dates (YYYY-MM-DD) without prefs. A bank statement's dates are the bank's, so
 * always Gregorian.
 */
export function sampleRows(kind: TemplateKind, prefs?: DatePrefs): string[][] {
  const s = sampleOf(kind);
  if (!prefs) return s.rows;
  const p: DatePrefs = kind === "statement" ? { ...prefs, calendar: "gregorian" } : prefs;
  return s.rows.map((r) => r.map((c, i) => (s.columns[i]?.type === "date" && c ? formatDate(c, p, "") : c)));
}

/** The sample as CSV lines (a heading line, then the rows), for the paste box. */
export function sampleCsv(kind: TemplateKind, prefs?: DatePrefs): string {
  const cell = (c: string) => (/[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  const s = sampleOf(kind);
  return [s.columns.map((c) => c.heading), ...sampleRows(kind, prefs)].map((r) => r.map(cell).join(",")).join("\n");
}

/** A column as the page lists it: "Name *" or "Email (optional)", with what goes in it. */
export function columnLabel(c: SampleColumn): string {
  return `${c.heading}${c.required ? " *" : " (optional)"}${c.note ? `: ${c.note}` : ""}`;
}

export type ImportKind = keyof typeof IMPORT_KINDS;

/** What a kind needs, in a sentence. */
export function importRequires(kind: ImportKind): string {
  const k = IMPORT_KINDS[kind];
  return "required" in k ? k.required : "Only Name is required.";
}

export function importKind(v: unknown): ImportKind {
  return typeof v === "string" && v in IMPORT_KINDS ? (v as ImportKind) : "customers";
}

/** What the import page says when no file was chosen, or a CSV file or the pasted rows are too large. */
export const IMPORT_WORDS = {
  missing: "Choose a CSV file or an Excel workbook (.xlsx), or paste the rows with their heading line.",
  fileTooLarge: "The CSV file is larger than 900 KB: save it as an Excel workbook (up to 5 MB), or split it into smaller files.",
  workbookTooLarge: "The workbook is larger than 5 MB: split it into smaller files.",
  pastedTooLarge: "The pasted rows are larger than 900 KB: paste fewer rows at a time, or choose the file instead.",
};

/** Why a file chosen for an import will not be read, said before it is sent; null when it may go. */
export const importFileProblem = (file: { name: string; type: string; size: number }) => textFileProblem(file, IMPORT_WORDS);

/** The same for Import lines on the journal form (one journal's lines, lib/journalImport.ts). */
export const JOURNAL_FILE_WORDS = {
  missing: "Choose an Excel workbook (.xlsx) or a CSV file, or paste the rows with their heading line.",
  fileTooLarge: "The CSV file is larger than 900 KB: save it as an Excel workbook (up to 5 MB).",
  workbookTooLarge: "The workbook is larger than 5 MB: keep only this journal's rows in it.",
  pastedTooLarge: "The pasted rows are larger than 900 KB: paste one journal's rows.",
};
export const journalFileProblem = (file: { name: string; type: string; size: number }) => textFileProblem(file, JOURNAL_FILE_WORDS);

export interface ImportResult {
  kind: ImportKind;
  checked: boolean;
  rows: number;
  added: number;
  errors: { row: number; name: string | null; messages: string[] }[];
  columns: string[];
  ignored_columns: string[];
  /** Account codes already in the chart, left as they are. */
  skipped?: string[];
  /** 096: rows of another program's chart that belong elsewhere here (a bank, the receivable), with where. */
  left_out?: { row: number; name: string | null; reason: string }[];
  /** Chart rows that look like a bank, wallet or cash account (a top-level General asset with a bank's name): added, and listed with what to do. */
  looks_like_bank?: { row: number; name: string; reason: string }[];
  /** Step 11: the customers or suppliers added (or, on a check, that would be). */
  contacts_added?: string[];
  /** Step 11: each heading of the file as written, with the field it was read as (null: not read). */
  headings?: { heading: string; field: string | null }[];
  /** Step 11: every field this kind reads, with the heading that names it. */
  fields?: ImportField[];
  /** Step 11: how the file's dates were read. */
  date_format?: string;
  /** Step 12, journals: what was noticed but does not stop the file (a journal's rows apart). */
  warnings?: { row: number; name: string | null; messages: string[] }[];
  /** Step 12, journals: each journal of the file, its rows, totals (the tax included) and whether it is fine. */
  summary?: JournalImportSummary[];
}

/** Step 12: one journal of an import file, as Check sums it up. */
export interface JournalImportSummary {
  journal: string | null;
  date: string;
  rows: [number, number];
  lines: number;
  debit: string;
  credit: string;
  tax: string;
  currency: string;
  balanced: boolean;
  ok: boolean;
}

/** Step 11: a field an import reads, for "Match your columns". */
export interface ImportField { field: string; label: string; required: boolean; heading: string }

/** Step 11: the kinds that can add the customers or suppliers a file names. */
export const ADDS_CONTACTS: Partial<Record<ImportKind, "customers" | "suppliers" | "customers and suppliers">> = {
  "open-invoices": "customers", "open-bills": "suppliers", journals: "customers and suppliers",
};

/** What the result says, in a sentence. */
export function importSummary(r: ImportResult): string {
  const what = r.kind === "accounts" ? "accounts" : IMPORT_KINDS[r.kind].label.toLowerCase();
  if (r.errors.length > 0) {
    return `${r.errors.length} of ${r.rows} rows need a fix; nothing was ${r.checked ? "kept (this was a check)" : "added"}. Correct the file and try again.`;
  }
  if (r.kind === "open-invoices" || r.kind === "open-bills") {
    const noun = r.kind === "open-bills" ? "bills" : "invoices";
    const who = r.kind === "open-bills" ? "supplier" : "customer";
    const n = r.contacts_added?.length ?? 0;
    const people = n === 0 ? "" : ` ${n} new ${who}${n === 1 ? "" : "s"} ${r.checked ? "will be" : "were"} added: ${r.contacts_added!.join(", ")}.`;
    return (r.checked ? `All ${r.rows} rows are fine. Import them to bring in the open ${noun}.` : `${r.added} open ${noun} brought in.`) + people;
  }
  if (r.kind === "journals") {
    const n = r.contacts_added?.length ?? 0;
    const people = n === 0 ? "" : ` ${n} new customer${n === 1 ? " or supplier" : "s or suppliers"} ${r.checked ? "will be" : "were"} added: ${r.contacts_added!.join(", ")}.`;
    const journals = r.summary?.length ?? 0;
    return (r.checked ? `All ${journals || r.rows} ${journals ? "journals" : "lines"} are fine. Import them to post the journals.` : `${r.added} journals posted (or sent for approval).`) + people;
  }
  if (r.kind === "opening-balances") {
    return r.checked ? `All ${r.rows} lines are fine. Import them to enter the opening balances.` : `Opening balances entered: ${r.added} accounts.`;
  }
  if (r.kind === "stock-on-hand") {
    return r.checked ? `All ${r.rows} lines are fine. Import them to enter the stock on hand.` : `Stock on hand entered: ${r.added} lines.`;
  }
  if (r.kind === "fixed-assets") {
    return r.checked ? `All ${r.rows} rows are fine. Import them to register the assets.` : `${r.added} fixed assets registered.`;
  }
  const where = r.kind === "bank-accounts" ? "already open" : "already in the chart";
  const skipped = r.skipped && r.skipped.length > 0 ? ` ${r.skipped.length} ${where}, left as they are (${r.skipped.join(", ")}).` : "";
  const left = r.left_out && r.left_out.length > 0 ? ` ${r.left_out.length} left out: they belong elsewhere here (listed below).` : "";
  const banks = r.looks_like_bank?.length ? ` ${r.looks_like_bank.length === 1 ? "1 looks" : `${r.looks_like_bank.length} look`} like a bank, wallet or cash account (listed below).` : "";
  const fine = r.left_out?.length ? `All ${r.rows - r.left_out.length} rows to add are fine.` : `All ${r.rows} rows are fine.`;
  return (r.checked ? `${fine} Import them to add the ${what}.` : `${r.added} ${what} added.`) + skipped + left + banks;
}
