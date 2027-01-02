"use server";

import { companyDate } from "@/lib/data";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { acknowledgeOf } from "@/lib/editWarnings";
import { getSession } from "@/lib/session";
import { countTotal, denominationsFrom } from "@/lib/cash";
import { reconciliationBody } from "@/lib/reconcile";
import { pdfStatementFrom } from "@/lib/pdfRead";
import { spreadsheetFrom } from "@/lib/xlsxRead";
import { statementFrom } from "@/lib/statements";
import { draftStep } from "@/lib/draftStep";
import { postedHref, savedDraftHref } from "@/lib/transactionDrafts";
import { transferBody } from "@/lib/transfers";
import { nextFormHref, wantsNew } from "@/lib/savedNote";

/* Server Functions behind banking. The API checks who may open accounts (banking.manage), transfer and deposit. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot do this." };
  return formStateFromError(error);
}

const amount = (v: string | undefined) => (v ?? "").replace(/[,\s]/g, "");
const DETAILS = ["bank_name", "account_number", "branch", "provider", "wallet_number"] as const;

function details(form: FormData): Record<string, string> | undefined {
  if (!DETAILS.some((d) => form.has(`bank_details.${d}`))) return undefined;
  const out: Record<string, string> = {};
  for (const d of DETAILS) {
    const v = text(form, `bank_details.${d}`);
    if (v) out[d] = v;
  }
  return out;
}

export async function createBankAccount(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let id: string;
  try {
    id = (await ledgerly.createBankAccount({ name: text(form, "name") ?? "", kind: text(form, "kind") ?? "bank",
      ...(text(form, "currency") ? { currency: text(form, "currency") } : {}), ...(text(form, "parent_id") ? { parent_id: text(form, "parent_id") } : {}),
      ...(amount(text(form, "float_amount")) ? { float_amount: amount(text(form, "float_amount")) } : {}),
      ...(details(form) ? { bank_details: details(form) } : {}) }, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  // Opened from the chart's Add account: back to the chart, with the new account in it.
  redirect(text(form, "from") === "chart" ? `/accounts/${encodeURIComponent(id)}` : `/banking/${encodeURIComponent(id)}`);
}

export async function saveBankAccount(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.updateBankAccount(text(form, "id") ?? "", { ...(form.has("name") ? { name: text(form, "name") ?? "" } : {}),
      ...(form.has("float_amount") ? { float_amount: amount(text(form, "float_amount")) || null } : {}),
      ...(form.has("is_active") ? { is_active: form.get("is_active") === "true" } : {}), ...(details(form) ? { bank_details: details(form) } : {}) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Saved." };
}

/**
 * A transfer posted, which then opens the transfer it made (148); or kept as a draft (Save draft, E2), the same body as
 * its payload; or a reopened draft posted. With `transfer_id`, an edit of a posted transfer: it keeps its number, and
 * the page of the version that now stands opens, saying so. Save and new opens an empty transfer instead, which says
 * what was saved.
 */
export async function transferMoney(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = transferBody((name) => text(form, name));
  const editing = text(form, "transfer_id");
  let to: string;
  try {
    if (editing) {
      const version = Number(text(form, "lock_version"));
      const edited = await ledgerly.updateTransfer(editing, { ...body, reason: text(form, "reason") ?? "", ...acknowledgeOf(form),
        ...(Number.isInteger(version) && version > 0 ? { lock_version: version } : {}) }, ctx);
      to = `/banking/transfers/${encodeURIComponent(edited.id)}?corrected=1`;
    } else {
      const step = await draftStep("transfer", form, body, ctx);
      if (step && "saved" in step) to = savedDraftHref("transfer");
      else if (step) {
        const { id = "", number } = step.posted.document;
        to = wantsNew(form) ? nextFormHref("transfer", { id, number: typeof number === "string" ? number : null }) : postedHref(step.posted);
      } else {
        const made = await ledgerly.transferMoney(body, ctx);
        to = wantsNew(form) ? nextFormHref("transfer", made) : `/banking/transfers/${encodeURIComponent(made.id)}?made=1`;
      }
    }
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

/** Voids a posted transfer, with the reason: its entries are reversed on its own date. */
export async function voidTransfer(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.voidTransfer(text(form, "id") ?? "", text(form, "reason") ?? "", ctx, acknowledgeOf(form));
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Voided. Its entry is reversed." };
}

const fileName = (form: FormData) => {
  const f = form.get("file");
  return f instanceof File ? f.name.slice(0, 200) : undefined;
};

export async function importStatement(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  // Module 5: a statement saved as a PDF (with its text) or an Excel workbook is read here, into the CSV the API reads by
  // its column names.
  const pdf = await pdfStatementFrom(form);
  const sheet = pdf === null ? await spreadsheetFrom(form) : null;
  const statement = pdf !== null ? pdf : sheet === null ? await statementFrom(form) : "error" in sheet ? sheet : { ...sheet, fileName: fileName(form) };
  if ("error" in statement) return { error: statement.error, fields: { file: [statement.error] } };
  let result: { imported: number; skipped: number; from: string; to: string };
  try {
    result = await ledgerly.importStatement(text(form, "account_id") ?? "", { csv: statement.csv, ...(statement.fileName ? { file_name: statement.fileName } : {}) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  const skipped = result.skipped > 0 ? `; ${result.skipped} already imported, skipped` : "";
  return { notice: `Imported ${result.imported} line${result.imported === 1 ? "" : "s"} from ${await companyDate(result.from)} to ${await companyDate(result.to)}${skipped}.` };
}

const STEPS = { match: "Matched.", categorise: "Categorised and posted.", split: "Split and posted in one entry.", exclude: "Excluded.", undo: "Back to review." } as const;

/** One review step on a statement line; the step and its fields come from the form that was submitted. */
export async function reviewStatementLine(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const step = text(form, "step") as keyof typeof STEPS | undefined;
  if (!step || !(step in STEPS)) return { error: "Choose what to do with the line." };
  const body: Record<string, unknown> = {};
  for (const field of ["journal_line_id", "account_id", "contact_id", "memo", "reason", "fx_rate", "class_id"]) {
    const v = text(form, field);
    if (v) body[field] = field === "fx_rate" ? amount(v) : v;
  }
  if (step === "split") {
    // 077: the parts, part_account_<n>, part_amount_<n>, part_memo_<n>; a row without an account is left out.
    const parts: Record<string, string>[] = [];
    for (const [key, value] of form.entries()) {
      const m = /^part_account_(\d{1,2})$/.exec(key);
      if (!m || typeof value !== "string" || value === "") continue;
      const memo = text(form, `part_memo_${m[1]}`);
      parts.push({ account_id: value, amount: (text(form, `part_amount_${m[1]}`) ?? "").replace(/[,\s]/g, ""), ...(memo ? { memo } : {}) });
    }
    body.parts = parts;
  }
  try {
    await ledgerly.reviewStatementLine(text(form, "line_id") ?? "", step, step === "undo" ? { ...body, ...acknowledgeOf(form) } : body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: STEPS[step] };
}

/** 076: every line to review that a bank rule fits is categorised by it. */
export async function applyBankRules(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let result: { categorised: number; skipped: { rule: string; reason: string }[] };
  try {
    result = await ledgerly.applyBankRules(text(form, "account_id") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  const skipped = result.skipped.length > 0 ? ` ${result.skipped.length} left to review: ${result.skipped[0].reason}` : "";
  return { notice: `${result.categorised} line${result.categorised === 1 ? "" : "s"} categorised by the rules.${skipped}` };
}

/** 076: a new bank rule, or a change to one (id given). */
export async function saveBankRule(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body: Record<string, unknown> = {};
  for (const f of ["name", "contains", "target_account_id", "direction"]) if (text(form, f)) body[f] = text(form, f);
  // Optional fields the form shows: emptied, they are cleared (a saved rule loses its memo or contact). A field the
  // form does not show (no classes, no contacts for this role) is not sent, so a saved rule keeps what it has.
  for (const f of ["bank_account_id", "contact_id", "class_id", "memo"]) if (form.has(f)) body[f] = text(form, f) || null;
  for (const f of ["amount_min", "amount_max"]) body[f] = (text(form, f) ?? "").replace(/[,\s]/g, "") || null;
  if (text(form, "priority")) body.priority = Number(text(form, "priority"));
  const id = text(form, "id");
  try {
    if (id) await ledgerly.updateBankRule(id, body, ctx);
    else await ledgerly.createBankRule(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: id ? "Rule saved." : "Rule added. Lines to review that it fits show it as a suggestion." };
}

/** 076: a rule archived (it fits nothing), brought back, or deleted. */
export async function bankRuleStep(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  const step = text(form, "step");
  try {
    if (step === "delete") await ledgerly.deleteBankRule(id, ctx);
    else await ledgerly.updateBankRule(id, { is_active: step === "restore" }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: step === "delete" ? "Rule deleted." : step === "restore" ? "Rule back in use." : "Rule archived: it fits nothing now." };
}

export async function startReconciliation(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const accountId = text(form, "account_id") ?? "";
  let id: string;
  try {
    id = (await ledgerly.startReconciliation(accountId, { statement_date: text(form, "statement_date") ?? "", ending_balance: amount(text(form, "ending_balance")) }, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  redirect(`/banking/${encodeURIComponent(accountId)}/reconcile/${encodeURIComponent(id)}`);
}

/** A reconciliation's page, with what was just done to it: the form that did it is gone, so the page says it. */
const reconciliationPage = (r: { id: string; account: { id: string } }, done: "finished" | "undone") =>
  `/banking/${encodeURIComponent(r.account.id)}/reconcile/${encodeURIComponent(r.id)}?done=${done}`;

/** Save the ticks (and the statement's date and balance); with intent=finish, then finish at a zero difference. */
export async function saveReconciliation(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const id = text(form, "id") ?? "";
  let finished: string | null = null;
  try {
    await ledgerly.saveReconciliation(id, reconciliationBody(form), ctx);
    if (text(form, "intent") === "finish") finished = reconciliationPage(await ledgerly.completeReconciliation(id, ctx), "finished");
  } catch (error) {
    refresh();
    return refusal(error);
  }
  if (finished) redirect(finished);
  refresh();
  return { notice: "Saved." };
}

export async function undoReconciliation(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let undone: string;
  try {
    undone = reconciliationPage(await ledgerly.undoReconciliation(text(form, "id") ?? "", text(form, "reason") ?? "", ctx), "undone");
  } catch (error) {
    return refusal(error);
  }
  redirect(undone);
}

export async function discardReconciliation(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const accountId = text(form, "account_id") ?? "";
  try {
    await ledgerly.discardReconciliation(text(form, "id") ?? "", text(form, "reason") ?? "", ctx);
  } catch (error) {
    return refusal(error);
  }
  redirect(`/banking/${encodeURIComponent(accountId)}/reconcile`);
}

/** Count a cash box: by name, with the notes and coins (or the total); a difference is posted to cash over and short. */
export async function countCash(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let pieces: Record<string, number>;
  try {
    pieces = denominationsFrom(form);
  } catch {
    return { error: "Enter whole numbers of notes and coins.", fields: { denominations: ["Whole numbers only."] } };
  }
  const counted = amount(text(form, "counted"));
  let result: { counted: string; difference: string; entry: number | null };
  try {
    result = await ledgerly.countCash(text(form, "account_id") ?? "", {
      counted_on: text(form, "counted_on") ?? "", counted_by_name: text(form, "counted_by_name") ?? "",
      ...(Object.keys(pieces).length > 0 ? { denominations: pieces } : { counted: counted || countTotal(pieces) }),
      ...(text(form, "note") ? { note: text(form, "note") } : {}),
    }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  const diff = result.difference;
  return { notice: diff === "0.00" ? `Counted ${result.counted}: as the books say.`
    : `Counted ${result.counted}: ${diff.startsWith("-") ? `${diff.slice(1)} short` : `${diff} over`}, posted to cash over and short (journal JE-${result.entry}).` };
}
