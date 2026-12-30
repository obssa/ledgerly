"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { entryLabel, journalBody, reclassifyBody, recurringBody } from "@/lib/journal";
import { getSession } from "@/lib/session";
import { acknowledgeOf } from "@/lib/editWarnings";
import { draftStep } from "@/lib/draftStep";
import { savedDraftHref } from "@/lib/transactionDrafts";
import { preparedWithAssistant } from "@/lib/assist/logged";
import { JOURNAL_FILE_WORDS } from "@/lib/imports";
import { parseDelimited } from "@/lib/journalImport";
import { textFrom } from "@/lib/statements";
import { readXlsx, XlsxError } from "@/lib/xlsxRead";

/* Server Functions behind manual journals. The API checks who may post (journals.create) and every rule. */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot post journal entries." };
  return formStateFromError(error);
}

/**
 * Post a journal; "Save and new" opens a fresh form, saying which entry was saved. Save draft (E2) keeps the same body to
 * finish later; a reopened draft posts through the draft, which is then gone.
 */
export async function postJournal(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = journalBody(form);
  let to: string;
  try {
    const step = await draftStep("journal", form, body, ctx);
    const result = step && "posted" in step ? (step.posted.document as Awaited<ReturnType<typeof ledgerly.postJournal>>)
      : step ? null : await ledgerly.postJournal(body, ctx);
    // Posted now, from a form the assistant filled in: logged as prepared with it (never in the way of the save).
    if (result !== null && !("request" in result)) await preparedWithAssistant(form, "journal_entry", result.id, ctx);
    // Above the company's approval limit the journal waits for someone else instead of posting.
    if (result === null) {
      to = savedDraftHref("journal");
    } else if (text(form, "then") === "new") {
      to = "request" in result ? "/journal/new?saved=request" : `/journal/new?saved=${encodeURIComponent(entryLabel(result))}`;
    } else {
      to = "request" in result ? `/journal/requests/${encodeURIComponent(result.request.id)}` : `/journal/${encodeURIComponent(result.id)}`;
    }
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

/** Save the edit of a posted journal: it keeps its number and shows the new figures, the version before kept (or, above the limit, sent for approval). */
export async function editJournal(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let to: string;
  try {
    const result = await ledgerly.editJournal(text(form, "id") ?? "", { ...journalBody(form), ...acknowledgeOf(form) }, ctx);
    to = "request" in result ? `/journal/requests/${encodeURIComponent(result.request.id)}` : `/journal/${encodeURIComponent(result.id)}`;
  } catch (error) {
    return refusal(error);
  }
  refresh();
  redirect(to);
}

/** The journal number as it is typed: free, or taken (by which entry) with the next free one; and the next to suggest. */
export async function checkJournalReference(reference: string, entryId?: string): Promise<{ free: boolean; next: string; suggestion: string | null; message: string | null } | null> {
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return await ledgerly.journalReference({ ...(reference.trim() ? { reference: reference.trim().slice(0, 40) } : {}), ...(entryId ? { entry_id: entryId } : {}) }, { token, companyId });
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/**
 * Import lines (30 Dec 2026): the file chosen, or the rows pasted, in the journal form's pop-up, as rows of cells for
 * the form to read (lib/journalImport.ts). An Excel workbook's first sheet is read here, as the Import page reads it;
 * a CSV file or pasted rows as text. Nothing is sent to the API and nothing is kept: the form puts the lines in, and
 * they are checked and posted as typed lines are. Signed in only.
 */
export async function readJournalFile(form: FormData): Promise<{ rows: string[][]; fileName?: string } | { error: string }> {
  await context();
  const file = form.get("file");
  if (file instanceof File && file.size > 0) {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
      try {
        return { rows: readXlsx(new Uint8Array(await file.arrayBuffer())), fileName: file.name.slice(0, 200) };
      } catch (error) {
        if (error instanceof XlsxError) return { error: error.message };
        throw error;
      }
    }
  }
  const read = await textFrom(form, JOURNAL_FILE_WORDS);
  if ("error" in read) return read;
  return { rows: parseDelimited(read.csv), ...(read.fileName ? { fileName: read.fileName } : {}) };
}

export async function reverseJournal(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let id: string;
  try {
    id = (await ledgerly.reverseJournal(text(form, "id") ?? "", { date: text(form, "date") ?? "", reason: text(form, "reason") ?? "", ...acknowledgeOf(form) }, ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  refresh();
  redirect(`/journal/${encodeURIComponent(id)}`);
}

/** Move the ticked lines to another account by one manual journal (it may wait for approval). */
export async function reclassify(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = reclassifyBody(form);
  if (body.line_ids.length === 0) return { error: "Tick the lines to move." };
  let to: string;
  try {
    const result = await ledgerly.reclassify(body, ctx);
    to = "request" in result ? `/journal/requests/${encodeURIComponent(result.request.id)}` : `/journal/${encodeURIComponent(result.id)}`;
  } catch (error) {
    return refusal(error);
  }
  redirect(to);
}

/** Mark an entry of the review queue reviewed, with an optional note; it then leaves the queue. */
export async function reviewEntry(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.reviewEntry(text(form, "id") ?? "", text(form, "note") ?? null, ctx);
    refresh();
    return { notice: "Marked reviewed." };
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) return { error: "Your role does not review entries." };
    return refusal(error);
  }
}

/** Set up a recurring journal, or save changes to one (it then posts as you). */
export async function saveRecurring(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  let id: string;
  try {
    id = (await ledgerly.saveRecurringJournal(text(form, "id") ?? null, recurringBody(form), ctx)).id;
  } catch (error) {
    return refusal(error);
  }
  refresh();
  redirect(`/journal/recurring/${encodeURIComponent(id)}`);
}

export async function recurringStep(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const step = text(form, "step");
  if (step !== "pause" && step !== "resume") return { error: "Choose pause or resume." };
  try {
    const nextOn = text(form, "next_on");
    await ledgerly.recurringJournalStep(text(form, "id") ?? "", step, step === "resume" && nextOn ? { next_on: nextOn } : {}, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: step === "pause" ? "Paused: nothing posts until it is resumed." : "Resumed: it posts as you from now on." };
}

export async function postDueRecurring(): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.postDueRecurring(ctx);
    refresh();
    const paused = done.data.filter((r) => r.error);
    return paused.length > 0
      ? { error: `Posted ${done.posted} entries. Paused: ${paused.map((r) => `${r.name} (${r.error})`).join("; ")}` }
      : { notice: `Posted ${done.posted} ${done.posted === 1 ? "entry" : "entries"}.` };
  } catch (error) {
    return refusal(error);
  }
}

/** Approve, reject (with a note) or withdraw a manual journal waiting for approval. */
export async function decideJournalRequest(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const step = text(form, "step");
  if (step !== "approve" && step !== "reject" && step !== "withdraw") return { error: "Choose what to do with the request." };
  const id = text(form, "id") ?? "";
  let posted: string | null = null;
  try {
    const result = await ledgerly.decideJournalRequest(id, step, step === "reject" ? { note: text(form, "note") ?? "" } : step === "approve" ? acknowledgeOf(form) : {}, ctx);
    if (step === "approve" && "number" in result) posted = result.id;
  } catch (error) {
    return refusal(error);
  }
  if (posted) redirect(`/journal/${encodeURIComponent(posted)}`);
  refresh();
  return { notice: step === "reject" ? "Rejected. The person who asked sees your note." : "Withdrawn." };
}
