import type { Account } from "./api";

/* Module 5, statements: what the review screen needs that is not on the server. The server checks everything again. */

export type StatementStatus = "imported" | "matched" | "categorised" | "excluded" | "reconciled";

export const STATEMENT_TABS: { status: StatementStatus | "all"; label: string }[] = [
  { status: "imported", label: "To review" },
  { status: "matched", label: "Matched" },
  { status: "categorised", label: "Categorised" },
  { status: "excluded", label: "Excluded" },
  { status: "all", label: "All" },
];

/** A statement or import file of text (CSV, OFX, MT940, a PDF) larger than this is refused; a year of lines fits. */
export const MAX_STATEMENT_BYTES = 900_000;

/** An Excel workbook larger than this is refused (lib/xlsxRead.ts). A form's Server Function takes 6 MB (next.config.ts). */
export const MAX_WORKBOOK_BYTES = 5 * 1024 * 1024;

/** The tab in the address bar, or "to review". */
export function statementTab(value: unknown): StatementStatus | "all" {
  return STATEMENT_TABS.some((t) => t.status === value) ? (value as StatementStatus | "all") : "imported";
}

/** Kept by their own documents (invoices, bills, payments, stock), so never a category for a bank line. */
const OWN_DOCUMENTS = ["receivable", "payable", "inventory", "opening_balance", "retained_earnings"];

/** Accounts a statement line can be categorised to: active, not the bank account itself, not kept by documents. */
export function categorisable(accounts: Account[], bankAccountId: string): Account[] {
  return accounts
    .filter((a) => a.is_active && a.id !== bankAccountId && !OWN_DOCUMENTS.includes(a.subtype ?? ""))
    .sort((a, b) => a.code.localeCompare(b.code));
}

/** What a form that takes a file or pasted lines tells the user when there is nothing to read, or too much. */
export interface TextFormWords { missing: string; fileTooLarge: string; workbookTooLarge: string; pastedTooLarge: string }

const STATEMENT_WORDS: TextFormWords = {
  missing: "Choose the statement file your bank or wallet exported (CSV, Excel, PDF, OFX, MT940 or camt.053), or paste its lines.",
  fileTooLarge: "The file is larger than 900 KB: export one month at a time.",
  workbookTooLarge: "The workbook is larger than 5 MB: export one month at a time.",
  pastedTooLarge: "The statement is larger than 900 KB: paste one month at a time.",
};

const WORKBOOK_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/**
 * Why a file chosen for a form that reads lines (a statement, an import) will not be read, said before it is sent: a
 * workbook over 5 MB, anything else over 900 KB. Null when it may go. A workbook is known here by its name or the type
 * the browser gives; the server reads the file itself and checks again. No kind of file is turned away here: a bank's
 * export is read by what is in it, whatever it is called.
 */
export function textFileProblem(file: { name: string; type: string; size: number }, words: TextFormWords): string | null {
  if (file.size === 0) return "This file is empty.";
  if (/\.xlsx$/i.test(file.name) || file.type === WORKBOOK_TYPE) return file.size > MAX_WORKBOOK_BYTES ? words.workbookTooLarge : null;
  return file.size > MAX_STATEMENT_BYTES ? words.fileTooLarge : null;
}

/** The same for a bank statement. */
export const statementFileProblem = (file: { name: string; type: string; size: number }) => textFileProblem(file, STATEMENT_WORDS);

/** The text from the form: an uploaded file (the "file" field), or lines pasted into the box (the "csv" field). */
export async function textFrom(form: FormData, words: TextFormWords): Promise<{ csv: string; fileName?: string } | { error: string }> {
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    if (file.size > MAX_STATEMENT_BYTES) return { error: words.fileTooLarge };
    return { csv: await file.text(), fileName: file.name.slice(0, 200) };
  }
  const pasted = form.get("csv");
  if (typeof pasted === "string" && pasted.trim() !== "") {
    if (pasted.length > MAX_STATEMENT_BYTES) return { error: words.pastedTooLarge };
    return { csv: pasted };
  }
  return { error: words.missing };
}

/** The statement from the form: an uploaded CSV file, or text pasted into the box. */
export const statementFrom = (form: FormData) => textFrom(form, STATEMENT_WORDS);

/** "+1,250.00" for money in, "−250.00" for money out, as a statement shows them. */
export function signed(amount: string): { text: string; direction: "in" | "out" } {
  const out = amount.trim().startsWith("-");
  const digits = out ? amount.trim().slice(1) : amount.trim();
  const [whole, cents = "00"] = digits.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return { text: `${out ? "−" : "+"}${grouped}.${cents.padEnd(2, "0").slice(0, 2)}`, direction: out ? "out" : "in" };
}
