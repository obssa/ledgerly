"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { DATE_FORMATS } from "@/lib/dates";
import { formStateFromError, type FormState } from "@/lib/forms";
import { headingsOf, rewriteHeadings, suggestFields } from "@/lib/importMatch";
import { ADDS_CONTACTS, IMPORT_WORDS, importKind, type ImportField, type ImportResult } from "@/lib/imports";
import { getSession } from "@/lib/session";
import { textFrom } from "@/lib/statements";
import { spreadsheetFrom } from "@/lib/xlsxRead";

/** Step 11: the file's own headings, each with the heading of the field it is read as ("" for none), and the fields to choose from. */
export interface ColumnMatching { headings: string[]; chosen: string[]; fields: ImportField[] }

export type ImportState = FormState & { result?: ImportResult; matching?: ColumnMatching; importedAt?: number };

/**
 * Module 1: checks a CSV file, or imports it (all rows or none); the API applies the same rules as adding by hand.
 * Step 11: the columns as the person matched them (col_0, col_1, … each the heading of a field, or empty for a column
 * not read) are written over the file's heading line; the file's date format and whether to add missing customers or
 * suppliers go with it. A file whose required columns cannot be found still gets the matching step.
 */
export async function runImport(_: ImportState | undefined, form: FormData): Promise<ImportState> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  // An Excel workbook is read here (Module 6); a CSV file or pasted lines as before.
  const file = (await spreadsheetFrom(form)) ?? (await textFrom(form, IMPORT_WORDS));
  if ("error" in file) return { error: file.error };
  const kind = importKind(form.get("kind"));
  const headings = headingsOf(file.csv);
  const matched = headings.map((_, i) => form.get(`col_${i}`));
  const csv = matched.every((v) => typeof v === "string") && matched.length > 0 ? rewriteHeadings(file.csv, matched as string[]) : file.csv;
  const format = String(form.get("date_format") ?? "");
  const extra = {
    ...((DATE_FORMATS as readonly string[]).includes(format) ? { date_format: format } : {}),
    ...(ADDS_CONTACTS[kind] ? { add_contacts: form.get("add_contacts") === "1" } : {}),
  };
  const ctx = { token, companyId };
  try {
    const result = await ledgerly.importRows(kind, csv, form.get("mode") !== "import", ctx, extra);
    if (result.added > 0) refresh();
    const fields = result.fields ?? [];
    const matching = result.headings && fields.length > 0
      ? { headings, fields, chosen: result.headings.map((h) => fields.find((f) => f.field === h.field)?.heading ?? "") }
      : undefined;
    return { result, matching, ...(result.checked || result.added === 0 ? {} : { importedAt: Date.now() }) };
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot add these." };
    const state: ImportState = formStateFromError(error);
    // The required columns were not found: offer the matching step, with what each heading would be read as.
    if (error instanceof ApiError && error.status === 422 && state.fields?.csv && headings.length > 0) {
      try {
        const { fields, columns } = await ledgerly.importColumns(kind, ctx);
        const suggested = suggestFields(headings, columns);
        const chosen = suggested.map((f) => fields.find((x) => x.field === f)?.heading ?? "");
        return { ...state, error: `${state.fields.csv[0]} Match your columns below, then check again.`, matching: { headings, fields, chosen } };
      } catch {
        return state;
      }
    }
    return state;
  }
}
