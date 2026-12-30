import "server-only";
import type { Cell } from "./csv";
import { formatDate, type DatePrefs } from "./dates";
import { IMPORT_KINDS, sampleOf, sampleRows, type TemplateKind } from "./imports";
import { toXlsxBook } from "./xlsx";

/*
 * Module 1: the sample file of each import (and of a bank statement), as an Excel workbook or a CSV file: the columns
 * the importer reads with a few rows to replace with your own. The workbook's first sheet is the one imported; a second
 * sheet says what goes in each column. TINs, phones and codes are text columns, so Excel keeps their leading zeros.
 */

/** How each kind of column is written; a date as the company writes it (step 11), or YYYY-MM-DD without prefs. */
const written = (type: string, prefs?: DatePrefs): string => ({
  text: "Text",
  amount: "Amount, for example 12500 or 12,500.50",
  date: `Date, for example ${prefs ? formatDate("2026-09-15", prefs) : "2026-09-15"} or 2026-09-15 (an Excel date is fine)`,
  number: "Whole number",
} as Record<string, string>)[type] ?? "Text";

const label = (kind: TemplateKind) => (kind === "statement" ? "Bank statement" : kind === "journal-lines" ? "Journal lines" : IMPORT_KINDS[kind].label);

export const templateFileName = (kind: TemplateKind, format: "xlsx" | "csv") => `evenbooks-${kind}-template.${format}`;

/** The rows of the sample: the headings, then the sample rows (as the importer reads them), dates the company's way when prefs are given. */
export function templateRows(kind: TemplateKind, prefs?: DatePrefs): Cell[][] {
  const s = sampleOf(kind);
  return [s.columns.map((c) => c.heading), ...sampleRows(kind, prefs)];
}

/** The CSV file: a byte order mark (so spreadsheets read Amharic names), the headings and the rows. */
export function templateCsv(kind: TemplateKind, prefs?: DatePrefs): string {
  const cell = (c: Cell) => {
    const t = c === null || c === undefined ? "" : String(c);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return `﻿${templateRows(kind, prefs).map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/**
 * Where the filled file is imported, and what happens then. A bank statement is imported on the account's Statement
 * lines tab, straight away (StatementController::import): a row that cannot be read refuses the whole file, rows
 * without an amount are skipped, and lines imported before are not added again. The other imports are checked first.
 */
function importedHow(kind: TemplateKind): string {
  if (kind === "statement") {
    return "Then import it in Evenbooks: Banking, Bank and cash, open the account, the Statement lines tab, Import a statement. "
      + "If a row's date or amount cannot be read, nothing is imported and Evenbooks names the rows to correct. "
      + "Rows without an amount (a balance brought forward, a total) are skipped, and lines already imported into the account are not added again.";
  }
  if (kind === "journal-lines") {
    return "Then bring it into a journal in Evenbooks: Accounting, Journal entries, New journal entry, Import lines. "
      + "The rows become the journal's lines on the form, for you to check; nothing is posted until you save. Rows without an amount are skipped.";
  }
  return `Then import the file in Evenbooks (Import, ${label(kind)}): Check first, nothing is kept until every row is fine.`;
}

/** The second sheet, How to fill: where the file goes, then each column with what goes in it. */
export function templateGuide(kind: TemplateKind, prefs?: DatePrefs): Cell[][] {
  const s = sampleOf(kind);
  const example = sampleRows(kind, prefs)[0] ?? [];
  return [
    [`${label(kind)}: how to fill this file`],
    [`Replace the sample rows on the first sheet with your own. Keep the first line (the column names) as it is; columns marked optional may be left empty or taken out. ${importedHow(kind)}`],
    [],
    ["Column", "Required", "Written as", "What goes in it", "Example"],
    ...s.columns.map((c, i) => [c.heading, c.required ? "Required" : "Optional", written(c.type, prefs), c.note, example[i] ?? ""]),
  ];
}

/**
 * The Excel workbook: the sample on the first sheet, how to fill it on the second. The sample's dates are Excel date
 * cells, shown in the company's date format (step 11); the importer reads a date cell whatever its format.
 */
export function templateXlsx(kind: TemplateKind, prefs?: DatePrefs): Uint8Array {
  const s = sampleOf(kind);
  return toXlsxBook([
    { name: label(kind), rows: templateRows(kind), textColumns: s.columns.map((c) => c.type === "text") },
    { name: "How to fill", rows: templateGuide(kind, prefs), headingRow: 3, textColumns: [true, true, true, true, true] },
  ], prefs?.dateFormat ?? "YYYY-MM-DD");
}
