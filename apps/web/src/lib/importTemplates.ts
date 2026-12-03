import "server-only";
import type { Cell } from "./csv";
import { IMPORT_KINDS, sampleOf, type TemplateKind } from "./imports";
import { toXlsxBook } from "./xlsx";

/*
 * Module 1: the sample file of each import (and of a bank statement), as an Excel workbook or a CSV file: the columns
 * the importer reads with a few rows to replace with your own. The workbook's first sheet is the one imported; a second
 * sheet says what goes in each column. TINs, phones and codes are text columns, so Excel keeps their leading zeros.
 */

const WRITTEN: Record<string, string> = {
  text: "Text",
  amount: "Amount, for example 12500 or 12,500.50",
  date: "Date, for example 2026-09-15 (an Excel date is fine)",
  number: "Whole number",
};

const label = (kind: TemplateKind) => (kind === "statement" ? "Bank statement" : IMPORT_KINDS[kind].label);

export const templateFileName = (kind: TemplateKind, format: "xlsx" | "csv") => `evenbooks-${kind}-template.${format}`;

/** The rows of the sample: the headings, then the sample rows (as the importer reads them). */
export function templateRows(kind: TemplateKind): Cell[][] {
  const s = sampleOf(kind);
  return [s.columns.map((c) => c.heading), ...s.rows];
}

/** The CSV file: a byte order mark (so spreadsheets read Amharic names), the headings and the rows. */
export function templateCsv(kind: TemplateKind): string {
  const cell = (c: Cell) => {
    const t = c === null || c === undefined ? "" : String(c);
    return /[",\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  return `﻿${templateRows(kind).map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

/** The Excel workbook: the sample on the first sheet, how to fill it on the second. */
export function templateXlsx(kind: TemplateKind): Uint8Array {
  const s = sampleOf(kind);
  const where = kind === "statement" ? "Banking, the bank account, Import statement" : `Import, ${label(kind)}`;
  const guide: Cell[][] = [
    [`${label(kind)}: how to fill this file`],
    [`Replace the sample rows on the first sheet with your own. Keep the first line (the column names) as it is; columns marked optional may be left empty or taken out. Then import the file in Evenbooks (${where}): Check first, nothing is kept until every row is fine.`],
    [],
    ["Column", "Required", "Written as", "What goes in it", "Example"],
    ...s.columns.map((c, i) => [c.heading, c.required ? "Required" : "Optional", WRITTEN[c.type] ?? "Text", c.note, s.rows[0]?.[i] ?? ""]),
  ];
  return toXlsxBook([
    { name: label(kind), rows: templateRows(kind), textColumns: s.columns.map((c) => c.type === "text") },
    { name: "How to fill", rows: guide, headingRow: 3, textColumns: [true, true, true, true, true] },
  ], "YYYY-MM-DD");
}
