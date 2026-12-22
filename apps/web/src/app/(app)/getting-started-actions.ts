"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { SKIPPABLE, skippedAfter } from "@/lib/assist/gettingStarted";
import { getSession } from "@/lib/session";

/*
 * Server Functions behind Getting started on the Overview: hide the list, or mark a step as not needed (and take that
 * back). The API decides who may (company.manage) and records the change in the audit log with every other company
 * setting; the card only shows the buttons to those it will let.
 */

async function change(assistant: (now: { skipped: string[] }) => Record<string, unknown>): Promise<void> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  const ctx = { token, companyId };
  try {
    // The settings as they stand now: their version goes back with the change, so nobody else's change is overwritten.
    const settings = await ledgerly.companySettings(ctx);
    await ledgerly.saveCompanySettings({ version: settings.version, assistant: assistant({ skipped: settings.assistant?.skipped ?? [] }) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
    // Refused (the role changed meanwhile), or changed by someone else at the same moment: the page shows how it stands.
    if (!(error instanceof ApiError)) throw error;
  }
  refresh();
}

/** Takes the list off the Overview for everyone in the company. Settings, Company brings it back. */
export async function hideGettingStarted(): Promise<void> {
  await change(() => ({ getting_started: false }));
}

/** Marks a step as not needed for this company, or (needed=yes) takes that back. */
export async function markStartStep(form: FormData): Promise<void> {
  const key = String(form.get("step") ?? "");
  if (!(SKIPPABLE as readonly string[]).includes(key)) return;
  await change(({ skipped }) => ({ skipped: skippedAfter(skipped, key, form.get("needed") !== "yes") }));
}
