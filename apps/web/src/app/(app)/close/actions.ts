"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { entryLabel, journalBody } from "@/lib/journal";
import { getSession } from "@/lib/session";

/* Server Functions behind the year-end close. The API checks who may close (periods.close) and reopen (periods.reopen). */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

/**
 * A refusal in words. A 403 names who may do it: closing the year is for accountants, owners and admins
 * (periods.close); reopening it, posting audit adjustments and signing the audit off for owners and admins (periods.reopen).
 */
function refusal(error: unknown, forbidden: string): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: forbidden };
  return formStateFromError(error);
}

const FORBIDDEN = {
  close: "Your role cannot close the year. An accountant, owner or admin can.",
  adjust: "Only an owner or admin can post audit adjustments.",
  finalise: "Only an owner or admin can sign the audit off.",
  reopen: "Only an owner or admin can reopen a year.",
};

export async function closeYear(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.closeYear(text(form, "id") ?? "", ctx);
    refresh();
    return { notice: `Year closed: ${done.net_profit} moved to retained earnings (journal ${entryLabel(done.entry)}).` };
  } catch (error) {
    return refusal(error, FORBIDDEN.close);
  }
}

/** Post an audit adjustment into a closed year: dated its last day, the year closed again with it. */
export async function postAdjustment(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const { memo, lines } = journalBody(form);
    const done = await ledgerly.postAdjustment(text(form, "id") ?? "", { memo, lines }, ctx);
    refresh();
    return { notice: `Adjustment posted (journal ${entryLabel(done.adjustment)}); the year is closed again with it (journal ${entryLabel(done.closing)}), profit now ${done.net_profit}.` };
  } catch (error) {
    return refusal(error, FORBIDDEN.adjust);
  }
}

export async function finaliseAudit(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  if (text(form, "confirm") !== "yes") return { error: "Tick the box to confirm the audit is signed off." };
  try {
    await ledgerly.finaliseAudit(text(form, "id") ?? "", ctx);
    refresh();
    return { notice: "Audit signed off: the year takes no more adjustments and stays closed." };
  } catch (error) {
    return refusal(error, FORBIDDEN.finalise);
  }
}

export async function reopenYear(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const done = await ledgerly.reopenYear(text(form, "id") ?? "", text(form, "reason") ?? "", ctx);
    refresh();
    return { notice: `Year reopened: its closing entry is reversed (journal ${entryLabel(done.reversal)}).` };
  } catch (error) {
    return refusal(error, FORBIDDEN.reopen);
  }
}
