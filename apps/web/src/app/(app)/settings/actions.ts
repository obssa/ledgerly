"use server";

import { companyDate } from "@/lib/data";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { ApiError, ledgerly } from "@/lib/api";
import { formStateFromError, text, type FormState } from "@/lib/forms";
import { getSession, selectCompany } from "@/lib/session";
import { formContentBody, settingsBody } from "@/lib/settings";

/*
 * Server Functions behind the company settings screen. The API decides who may change what (company.manage,
 * periods.close, periods.reopen); the screen only hides what a role cannot use.
 */

async function context(): Promise<{ token: string; companyId: string }> {
  const { token, companyId } = await getSession();
  if (!token) redirect("/sign-in");
  if (!companyId) redirect("/company/resume");
  return { token, companyId };
}

function refusal(error: unknown): FormState {
  if (error instanceof ApiError && error.status === 401) redirect("/sign-in");
  if (error instanceof ApiError && error.status === 403) return { error: "Your role cannot change this. Ask an owner or admin." };
  return formStateFromError(error);
}

export async function saveCompanySettings(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.saveCompanySettings(settingsBody(form), ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh(); // shows the saved values and the new version
  return { notice: "Company settings saved." };
}

/** Customize (111): sales and purchase form content, class and location tracking, custom fields. */
export async function saveFormContent(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.saveCompanySettings({ version: text(form, "version") ?? "", form_content: formContentBody(form) }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: "Saved. New invoices and bills show these fields." };
}

export async function setCurrency(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const currency = text(form, "currency") ?? "";
  const enabled = form.get("enabled") !== "false";
  try {
    await ledgerly.setCurrency({ currency, enabled }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: enabled ? `${currency} added.` : `${currency} turned off. Its rates and documents are kept.` };
}

export async function addExchangeRate(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = { currency: text(form, "currency") ?? "", rate_date: text(form, "rate_date") ?? "", rate: (text(form, "rate") ?? "").replace(/,/g, "") };
  try {
    await ledgerly.addExchangeRate(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: `Rate saved: 1 ${body.currency} = ${body.rate} on ${await companyDate(body.rate_date)}.` };
}

/** 146: official exchange rates offered on forms or not ("we type our own"), and which figure of the source. */
export async function saveOfficialRates(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const off = form.get("source") === "off";
  const figure = (["weighted_average", "buying", "selling"] as const).find((f) => f === form.get("figure"));
  try {
    await ledgerly.saveCompanySettings({ version: text(form, "version") ?? "", rates: { source: off ? "off" : "official", ...(figure ? { figure } : {}) } }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: off ? "Saved. Forms use only the rates the company enters." : "Saved. Forms offer the published rate when the company has none of its own for the day." };
}

export async function saveNumbering(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const saved = await ledgerly.saveNumbering({
      doc_type: text(form, "doc_type") ?? "",
      mode: form.get("mode") === "manual" ? "manual" : "automatic",
      prefix: text(form, "prefix") ?? "",
      date_part: (["month_year", "fiscal_year", "none"] as const).find((p) => p === form.get("date_part")) ?? "month_year",
      allow_custom: form.get("allow_custom") === "on",
      padding: Number(text(form, "padding") ?? 4),
    }, ctx);
    refresh();
    return { notice: saved.mode === "manual" ? "Saved. Numbers are typed from your invoice book." : `Saved. The next number will be ${saved.next_number}.` };
  } catch (error) {
    return refusal(error);
  }
}

/** A term from the form (109): days, or a day of the month and how near it a document goes to the next month. */
function termBody(form: FormData) {
  const kind = form.get("kind") === "day_of_month" ? "day_of_month" as const : "days" as const;
  const whole = (name: string) => (text(form, name) === undefined ? null : Number(text(form, name)));
  return {
    name: text(form, "name") ?? "",
    kind,
    days: kind === "days" ? whole("days") : null,
    day_of_month: kind === "day_of_month" ? whole("day_of_month") : null,
    next_month_within: kind === "day_of_month" ? whole("next_month_within") ?? 0 : 0,
  };
}

export async function addPaymentTerm(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const saved = await ledgerly.createPaymentTerm(termBody(form), ctx);
    refresh();
    return { notice: `${saved.name} added to the Terms list.` };
  } catch (error) {
    return refusal(error);
  }
}

export async function savePaymentTerm(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const saved = await ledgerly.updatePaymentTerm(text(form, "id") ?? "", { ...termBody(form), is_active: form.get("is_active") === "on" }, ctx);
    refresh();
    return { notice: saved.is_active ? "Saved." : `Saved. ${saved.name} is turned off: documents on it keep it, new ones cannot choose it.` };
  } catch (error) {
    return refusal(error);
  }
}

/**
 * 173: a payment method of the company's own ("Telebirr business"), working like one of the six kinds for good. The API
 * checks who may (payment_methods.create); renaming and switching off is company.manage.
 */
export async function addPaymentMethod(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    const saved = await ledgerly.createPaymentMethod({ name: text(form, "name") ?? "", works_like: text(form, "works_like") ?? "" }, ctx);
    refresh();
    return { notice: `${saved.name} added to the payment methods.` };
  } catch (error) {
    return refusal(error);
  }
}

/** A payment method renamed (a built-in one keeps its name) or switched off: the payments that have it keep it. */
export async function savePaymentMethod(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const name = text(form, "name");
  try {
    const saved = await ledgerly.updatePaymentMethod(text(form, "id") ?? "", { ...(name !== undefined ? { name } : {}), active: form.get("active") === "on" }, ctx);
    refresh();
    return { notice: saved.active ? "Saved." : `Saved. ${saved.name} is switched off: payments made by it keep it, new ones cannot choose it.` };
  } catch (error) {
    return refusal(error);
  }
}

export async function addDimension(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const body = { kind: text(form, "kind") ?? "", code: text(form, "code") ?? "", name: text(form, "name") ?? "" };
  try {
    await ledgerly.addDimension(body, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: `${body.code} added.` };
}

export async function toggleDimension(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const active = form.get("is_active") === "true";
  try {
    await ledgerly.updateDimension(text(form, "id") ?? "", { is_active: active }, ctx);
  } catch (error) {
    return refusal(error);
  }
  refresh();
  return { notice: active ? "Turned on." : "Turned off. Old entries keep it." };
}

export async function setPeriodLock(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  try {
    // An earlier date, or "no period closed", reopens periods: the API asks for periods.reopen and a reason.
    const { books_closed_until } = await ledgerly.setPeriodLock(
      { books_closed_until: form.get("clear") === "on" ? null : (text(form, "books_closed_until") ?? null), reason: text(form, "reason") },
      ctx,
    );
    refresh();
    return { notice: books_closed_until ? `Books are closed up to ${books_closed_until}.` : "No period is closed now." };
  } catch (error) {
    // Closing (a later date) is for accountants, owners and admins; reopening (an earlier date, or none) for owners and admins.
    if (error instanceof ApiError && error.status === 403) {
      return { error: "Your role cannot do this. An accountant, owner or admin can close periods; only an owner or admin can reopen them." };
    }
    return refusal(error);
  }
}


/** The demo's "Start fresh": a new, empty demo company; this session moves to it. */
export async function demoStartFresh(): Promise<FormState> {
  const ctx = await context();
  let company: string;
  try {
    company = (await ledgerly.demoStartFresh(ctx)).company_id;
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
    return refusal(error);
  }
  await selectCompany(company);
  redirect("/");
}

/** The demo's "Fill with demo data": the sample books, put in by the server in the next minute or two. */
export async function demoFill(): Promise<FormState> {
  const ctx = await context();
  try {
    await ledgerly.demoFill(ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 422) return { error: (error.body as { message?: string }).message ?? "Not possible right now." };
    return refusal(error);
  }
  return { notice: "Filling with the sample books. They are ready in a minute or two: refresh to see them." };
}

/**
 * Archives the company being worked in (owners and admins, with its legal name typed, as the API asks): read-only from
 * now on, nothing deleted, still exportable, and the API keeps who and why in the audit log. The person then goes on in
 * another of their companies still in use; with none, they stay in this one, read-only.
 */
export async function archiveCompany(_: FormState | undefined, form: FormData): Promise<FormState> {
  const ctx = await context();
  const reason = text(form, "reason");
  try {
    await ledgerly.archiveCompany({ confirm: text(form, "confirm") ?? "", ...(reason ? { reason: reason.slice(0, 500) } : {}) }, ctx);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403 && (error.body as { type?: string } | null)?.type === "DemoAccount") {
      return { error: "Not available in the demo: the demo company is shared by every visitor." };
    }
    // Already archived (423), or books made read-only by the subscription (402): the API says which.
    if (error instanceof ApiError && (error.status === 402 || error.status === 423)) {
      return { error: (error.body as { message?: string } | null)?.message ?? "This company is read-only." };
    }
    return refusal(error);
  }
  const { data } = await ledgerly.companies(ctx.token).catch(() => ({ data: [] as { id: string; status?: string | null }[] }));
  const next = data.find((c) => c.id !== ctx.companyId && c.status !== "archived");
  if (next) await selectCompany(next.id);
  redirect("/settings?archived=1");
}
