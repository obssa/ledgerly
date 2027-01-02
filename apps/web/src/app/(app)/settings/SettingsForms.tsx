"use client";
import { PhoneInput } from "@/components/PhoneInput";
import { ActionForm } from "@/components/ActionForm";
import Link from "@/components/Link";
import { DateInput } from "@/components/DateInput";
import { formatDate, todayIn } from "@/lib/dates";

import { Dt } from "@/components/Dt";
import { Pill } from "@/components/ui";

import { useActionState, useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { timeZoneGroups, zoneLabel, zoneOffset } from "@/lib/timezones";
import { FiscalStartFields } from "@/components/FiscalStartFields";
import type { AuthenticatorPolicy, CompanySettings, Currencies, Dimension, FormContent, Numbering, PaymentMethod, PaymentMethodList, PaymentTerm, RateFigure } from "@/lib/api";
import { KINDS as METHOD_KINDS, KIND_NAMES, WORKS_LIKE } from "@/lib/paymentMethods";
import { describeTerm } from "@/lib/terms";
import { DATE_PARTS, exampleNumber, type DatePart } from "@/lib/numbering";
import { INDUSTRIES, dialOf, taxIdOf } from "@/lib/countries";
import { CURRENCIES } from "@/lib/decimal";
import type { FormState } from "@/lib/forms";
import { requiredUnder, type WithoutApp } from "@/lib/settings";
import { AccountOptions } from "@/components/AccountOptions";
import { TRACKED_COLUMNS, TRACKED_FORMS, trackedColumns } from "@/lib/trackedColumns";
import { FORM_FIELDS, DATE_FORMAT_CHOICES, VAT_SHOWN, REMINDERS_SHOWN, TAX_REMINDERS_SHOWN, ISSUE_REPORTS_SHOWN, TEMPLATE_SHOWN, INTEREST_SHOWN, DELIVERY_NOTES_SHOWN, BALANCE_ROLES_SHOWN, CLAIMS_SHOWN, ASSISTANT_SHOWN, GETTING_STARTED_WAS, CHECKS_SHOWN, QUESTIONS_SHOWN } from "@/lib/settings";
import { addDimension, addExchangeRate, saveCompanySettings, saveNumbering, addPaymentMethod, addPaymentTerm, savePaymentMethod, savePaymentTerm, saveFormContent, saveOfficialRates, setCurrency, setPeriodLock, toggleDimension } from "./actions";

type Settings = CompanySettings & { demo: boolean };


const LEGAL_FORMS: Record<string, string> = {
  sole_proprietor: "Sole proprietor",
  partnership: "Partnership",
  private_limited: "Private limited company (PLC)",
  share_company: "Share company",
  cooperative: "Cooperative",
  non_profit: "Non-profit or NGO",
  branch_of_foreign: "Branch of a foreign company",
  public_body: "Public body",
  other: "Other",
};

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/**
 * Whether a form was changed since it was last saved or opened: set by any change in it, cleared when a save comes
 * back (the state from the previous render, not an effect).
 */
function useDirty(state: FormState | undefined) {
  const [dirty, setDirty] = useState(false);
  const [seen, setSeen] = useState(state);
  if (seen !== state) {
    setSeen(state);
    if (state?.notice) setDirty(false);
  }
  return { dirty, onChange: () => setDirty(true) };
}

/**
 * The save of a settings form, always in view: it stays at the foot of the screen while the form is scrolled, with what
 * happened beside the button ("Saved", a refusal, or changes not saved yet), so a long tab never hides its save or its
 * answer (1 Dec 2026: the button sat below the fold and "saved" showed at the top, off screen).
 */
function SaveBar({ label, pending, state, dirty }: { label: string; pending: boolean; state: FormState | undefined; dirty: boolean }) {
  const said = pending ? null
    : dirty ? <span className="text-[13px] font-semibold text-warn">Changes not saved yet</span>
    : state?.error ? <span className="text-[13px] font-semibold text-bad">Not saved: see the message above</span>
    : state?.notice ? <span className="text-[13px] font-semibold text-good">✓ {state.notice}</span>
    : null;
  return (
    <div data-sticky-actions className="sticky bottom-0 z-10 -mx-5 mt-7 flex flex-wrap items-center gap-3 border-t border-line bg-surface px-5 py-3 shadow-[0_-6px_12px_-10px_rgba(0,0,0,0.25)]">
      <button type="submit" className="btn btn-primary min-w-[180px] justify-center" disabled={pending}>
        {pending ? "Saving…" : label}
      </button>
      <span aria-live="polite">{said}</span>
    </div>
  );
}

/**
 * One save of the company's settings (PUT /company). Each settings tab has its own form that sends only its own
 * fields with the version it read (settingsBody leaves out what is not on the form), so saving one tab never
 * touches another's. Fields the role cannot change, or that are fixed, are disabled and not sent.
 */
function useSettingsSave(settings: Settings) {
  const [state, action, pending] = useActionState(saveCompanySettings, undefined);
  const editable = settings.can.manage && !settings.demo;
  const locked = (name: string) => !editable || settings.locked_fields.includes(name);
  const bad = (name: string) => Boolean(state?.fields?.[name]);
  const field = (name: keyof CompanySettings, label: string, opts: { type?: string; required?: boolean; hint?: string; dial?: string; pattern?: string; message?: string } = {}) => (
    <TextField key={name} name={name} label={label} defaultValue={(settings[name] as string | null) ?? ""} disabled={locked(name)} invalid={bad(name)} {...opts} />
  );
  return { state, action, pending, editable, locked, field };
}

function SettingsForm({ id, settings, save, submit, children }: {
  id: string; settings: Settings; save: ReturnType<typeof useSettingsSave>; submit: string; children: ReactNode;
}) {
  const { state, action, pending, editable } = save;
  const { dirty, onChange } = useDirty(state);
  return (
    <ActionForm id={id} action={action} state={state} pending={pending} onChange={onChange}>
      {state?.error && <Message state={state} />}
      <input type="hidden" name="version" value={settings.version} />
      {children}
      {editable && <SaveBar label={submit} pending={pending} state={state} dirty={dirty} />}
      {!editable && !settings.demo && <p className="mt-6 text-sm text-muted">Only an owner or admin can change these settings.</p>}
      {settings.demo && <p className="mt-6 text-sm text-muted">Not available in the demo.</p>}
    </ActionForm>
  );
}

const GRID = "grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]";

/**
 * 120: VAT registration, with its number and the day it takes effect, and what it turns on across the books: VAT on
 * sales, the VAT on bills reclaimed, VAT returns and their reminders, and "Tax invoice" on the invoices.
 */
function VatRegistration({ settings, editable, field }: { settings: Settings; editable: boolean; field: ReturnType<typeof useSettingsSave>["field"] }) {
  const [registered, setRegistered] = useState(settings.vat_registered);
  const links = "font-semibold text-brand hover:underline";
  return (
    <fieldset disabled={!editable} className="mt-5 rounded-xl border border-line-soft p-4">
      <legend className="px-1 text-[14px] font-bold">VAT registration</legend>
      <label className="flex items-center gap-2.5 text-sm font-semibold">
        <input type="hidden" name={VAT_SHOWN} value="1" />
        <input type="checkbox" data-state="" name="vat_registered" checked={registered} onChange={(e) => setRegistered(e.target.checked)} className="size-4" />
        The company is registered for VAT
      </label>
      {registered && (
        <div className={`${GRID} mt-4`}>
          {field("vat_number", "VAT registration number", { required: true })}
          {field("vat_registered_on", "Registered for VAT from", { type: "date", hint: "Empty: from the start of the books in Evenbooks" })}
        </div>
      )}
      <div className="mt-4 rounded-lg bg-[#f4f8f6] px-3.5 py-3 text-[13px]">
        <p className="font-semibold">{registered ? "What VAT registration turns on" : "Not registered for VAT"}</p>
        {registered ? (
          <ul className="mt-1.5 list-disc space-y-1 pl-5 text-muted">
            <li>Sales forms offer the VAT rates (standard, zero-rated, exempt) and charge VAT from the registration date.</li>
            <li>The VAT on bills and expenses is reclaimed as input VAT, instead of staying in their cost.</li>
            <li>VAT returns, the filing calendar and reminders in the <Link href="/tax" className={links}>Tax centre</Link>.</li>
            <li>Invoices print as a <strong>Tax invoice</strong> with the VAT registration number (<Link href="/settings/sales" className={links}>invoice layout</Link>).</li>
          </ul>
        ) : (
          <p className="mt-1.5 text-muted">
            Sales carry no VAT, the VAT paid on bills and expenses is part of their cost, and there are no VAT returns. Invoices print as
            Invoice. Withholding tax is not affected (<Link href="/tax?kind=withholding" className={links}>Withholding</Link>).
          </p>
        )}
      </div>
    </fieldset>
  );
}

/** Company tab: who the company is and how to reach it (Company name, Legal name, Contact info, Address). */
export function CompanyProfileForm({ settings }: { settings: Settings }) {
  const save = useSettingsSave(settings);
  const { editable, locked, field } = save;
  return (
    <SettingsForm id="settings-profile" settings={settings} save={save} submit="Save company details">
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Company name and registration</legend>
        {field("legal_name", "Legal name", { required: true })}
        {field("trading_name", "Trading name")}
        <Select name="legal_form" label="Legal form" defaultValue={settings.legal_form ?? ""} disabled={locked("legal_form")}>
          <option value="">Not set</option>
          {settings.options.legal_forms.map((f) => <option key={f} value={f}>{LEGAL_FORMS[f] ?? f}</option>)}
        </Select>
        <Select name="industry" label="Industry" defaultValue={settings.industry ?? ""} disabled={locked("industry")}>
          <option value="">Not set</option>
          {INDUSTRIES.map((i) => <option key={i.key} value={i.key}>{i.name}</option>)}
        </Select>
        {field("tin", settings.options.tax_id_label, { required: true, pattern: taxIdOf(settings.country_code).pattern, message: taxIdOf(settings.country_code).message })}
      </fieldset>

      <h3 className="mb-3 mt-7 text-[15px] font-bold">Contact details</h3>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Contact details</legend>
        {field("phone", "Phone", { type: "tel", required: true, dial: dialOf(settings.country_code) })}
        {field("email", "Company email", { type: "email" })}
        {field("website", "Website", { type: "url", hint: "For example example.com" })}
      </fieldset>

      <h3 className="mb-3 mt-7 text-[15px] font-bold">Address</h3>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Address</legend>
        {field("address_line1", "Address")}
        {field("address_line2", "Address, second line")}
        {field("city", "City")}
        {field("region", "Region")}
        {field("postal_code", "Postal code")}
      </fieldset>

      {settings.options.assistant && (
        <>
          <h3 className="mb-1 mt-7 text-[15px] font-bold">Assistant</h3>
          <fieldset disabled={!editable} className="flex flex-col gap-3">
            <legend className="sr-only">Assistant</legend>
            <label className="flex items-start gap-2.5 text-sm" htmlFor="assistant">
              <input type="hidden" name={ASSISTANT_SHOWN} value="1" />
              <input type="checkbox" id="assistant" name="assistant" defaultChecked={settings.assistant?.enabled ?? true} className="mt-0.5 size-4" />
              <span>Show <b>Help</b> to everyone in this company: a button at the top of every page that explains the page and answers questions from the user guide. It runs inside Evenbooks; nothing typed into it is sent anywhere else, and nothing is kept but the questions below.</span>
            </label>
            <label className="flex items-start gap-2.5 text-sm" htmlFor="getting-started">
              <input type="hidden" name={GETTING_STARTED_WAS} value={settings.assistant?.getting_started ? "1" : "0"} />
              <input type="checkbox" id="getting-started" name="getting_started" defaultChecked={settings.assistant?.getting_started ?? false} className="mt-0.5 size-4" />
              <span>Show <b>Getting started</b> on the Overview: the first steps for a new company (bank accounts, opening balances, tax, team, first invoice), each ticked when the books show it done. A new company has it for its first 90 days unless it is hidden sooner. It needs Help switched on.</span>
            </label>
            <label className="flex items-start gap-2.5 text-sm" htmlFor="assistant-questions">
              <input type="hidden" name={QUESTIONS_SHOWN} value="1" />
              <input type="checkbox" id="assistant-questions" name="questions" defaultChecked={settings.assistant?.questions ?? true} className="mt-0.5 size-4" />
              <span>Keep the questions <b>Help</b> could not answer, for 90 days, so Evenbooks can add the answers to the user guide. Evenbooks sees the question and the page, never the company or who asked; numbers and email addresses are left out. Unticked, none are kept and those kept are removed.</span>
            </label>
            {Object.keys(settings.options.assistant_checks ?? {}).length > 0 && (
              <fieldset className="mt-1 flex flex-col gap-2">
                <legend className="mb-1 text-sm font-semibold">Things to check before saving</legend>
                <p className="text-[13px] text-muted">Shown above the save buttons of invoices, bills, expenses, journals and payments when something looks out of the ordinary. They never stop a save. Untick one to stop it for everyone.</p>
                {Object.entries(settings.options.assistant_checks ?? {}).map(([key, label]) => (
                  <label key={key} className="flex items-start gap-2.5 text-sm" htmlFor={`check-${key}`}>
                    <input type="hidden" name={CHECKS_SHOWN} value={key} />
                    <input type="checkbox" id={`check-${key}`} name={`check.${key}`} defaultChecked={!(settings.assistant?.checks_off ?? []).includes(key)} className="mt-0.5 size-4" />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
            )}
          </fieldset>
        </>
      )}

      {settings.options.issue_reports && (
        <>
          <h3 className="mb-1 mt-7 text-[15px] font-bold">Testing</h3>
          <fieldset disabled={!editable} className="flex flex-col gap-3">
            <legend className="sr-only">Report an issue</legend>
            <label className="flex items-start gap-2.5 text-sm" htmlFor="issue-reports">
              <input type="hidden" name={ISSUE_REPORTS_SHOWN} value="1" />
              <input type="checkbox" id="issue-reports" name="issue_reports" defaultChecked={settings.issue_reports ?? true} className="mt-0.5 size-4" />
              <span>Show <b>Report an issue</b> to everyone in this company: a button at the bottom right of every page to send Evenbooks support a screenshot, a voice message and the page&apos;s link.</span>
            </label>
          </fieldset>
        </>
      )}
    </SettingsForm>
  );
}

/**
 * Accounting tab: the foundation of the books (fixed once something is posted), dates, tax defaults and approval
 * limits (Advanced, Accounting and Other preferences).
 */
export function BooksForm({ settings, today }: { settings: Settings; today?: string }) {
  const save = useSettingsSave(settings);
  const { editable, locked, field } = save;
  return (
    <SettingsForm id="settings-books" settings={settings} save={save} submit="Save accounting settings">
      <h3 className="mb-3 text-[15px] font-bold">Foundation of the books</h3>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Foundation of the books</legend>
        <Select name="base_currency" label="Currency of the books" defaultValue={settings.base_currency} disabled={locked("base_currency")} required>
          {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </Select>
        <FiscalStartFields calendars={settings.options.calendars} defaultCalendar={settings.calendar} defaultMonth={settings.fiscal_year_start_month}
          calendarDisabled={locked("calendar")} monthDisabled={locked("fiscal_year_start_month")} calendarRequired monthRequired today={today} />
        {field("conversion_date", "Conversion date", { type: "date", hint: settings.opening_locked_at ? "Locked with the opening balances" : "Last bank statement date before Evenbooks" })}
        <Select name="accounting_basis" label="Profit and loss defaults to" defaultValue={settings.accounting_basis} disabled={locked("accounting_basis")} required>
          <option value="accrual">Accrual basis</option>
          <option value="cash">Cash basis (a view of the same books)</option>
        </Select>
      </fieldset>

      <h3 className="mb-3 mt-7 text-[15px] font-bold">Dates</h3>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Dates</legend>
        <TimeZoneSelect current={settings.timezone} disabled={locked("timezone")} />
        {/* How every date is written: lists, reports, documents, emails and exports (Date format). */}
        <Select name="date_format" label="Date format" defaultValue={settings.date_format ?? "DD/MM/YYYY"} required>
          {DATE_FORMAT_CHOICES.map((f) => <option key={f} value={f}>{f} (today: {formatDate(todayIn(settings.timezone), { calendar: settings.calendar, dateFormat: f })})</option>)}
        </Select>
      </fieldset>

      <h3 className="mb-3 mt-7 text-[15px] font-bold">Tax</h3>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Tax</legend>
        {/* The default Amounts are (110): how new invoices, bills and receipts start. */}
        <Select name="amounts_are" label="New documents: amounts are" defaultValue={settings.amounts_are ?? "exclusive"} required>
          <option value="exclusive">Exclusive of tax</option>
          <option value="inclusive">Inclusive of tax</option>
          <option value="out_of_scope">Out of scope of tax</option>
        </Select>
      </fieldset>
      <VatRegistration settings={settings} editable={editable} field={field} />
      <fieldset disabled={!editable} className="mt-4 flex flex-col gap-3">
        <legend className="sr-only">Tax return reminders</legend>
        <label className="flex items-center gap-2.5 text-sm" htmlFor="tax-reminders">
          <input type="hidden" name={TAX_REMINDERS_SHOWN} value="1" />
          <input type="checkbox" id="tax-reminders" name="tax_reminders" defaultChecked={settings.tax_reminders ?? true} className="size-4" />
          Email the people who file tax when a return is due within ten days, and when it is overdue
        </label>
      </fieldset>

      <h3 className="mb-1 mt-7 text-[15px] font-bold">Approval</h3>
      <p className="mb-3 text-[13px] text-muted">Above these amounts ({settings.base_currency}), someone other than the person who made it approves an invoice, a bill or a manual journal. Leave empty for no limit.</p>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Approval limits</legend>
        {([["invoice_above", "Invoices above"], ["bill_above", "Bills above"], ["journal_above", "Manual journals above"]] as const).map(([key, label]) => (
          <div key={key}>
            <label className="field-label" htmlFor={`approval-${key}`}>{label}</label>
            <input className="field num" id={`approval-${key}`} name={`approval.${key}`} inputMode="decimal" defaultValue={settings.approval?.[key] ?? ""} placeholder="No limit" />
          </div>
        ))}
      </fieldset>
    </SettingsForm>
  );
}

/** Sales tab: how invoices look on paper, delivery notes, reminders to customers, and interest on late payment (Sales). */
/** A way to be paid, from the company's own bank and mobile money accounts (Banking), as the invoice prints it. */
export interface PayWay { id: string; label: string; text: string }

/**
 * How customers pay, printed on invoices. Never sample data in the box: it starts empty with a neutral hint, and the
 * company's own bank and wallet accounts fill it in one click (and stay editable); with none yet, a link to add one.
 */
function PaymentDetailsField({ defaultValue, ways, disabled }: { defaultValue: string; ways: PayWay[]; disabled: boolean }) {
  const id = useId();
  const fill = (text: string) => {
    const box = document.getElementById(id) as HTMLTextAreaElement | null;
    if (!box) return;
    box.value = text;
    box.dispatchEvent(new Event("input", { bubbles: true })); // the form sees the change (unsaved, kept as a draft)
    box.dispatchEvent(new Event("change", { bubbles: true }));
    box.focus();
  };
  return (
    <div className="sm:col-span-2">
      <label className="field-label" htmlFor={id}>How to pay (bank, account, reference)</label>
      <textarea className="field min-h-[72px]" id={id} name="invoice_template.payment_details" maxLength={600} defaultValue={defaultValue}
        placeholder="Your bank, account number and account name, and what to quote with the payment" />
      {!disabled && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px]">
          {ways.length > 0 ? (
            <>
              <span className="text-muted">Use an account of yours:</span>
              {ways.map((w) => (
                <button key={w.id} type="button" className="rounded-full border border-line bg-surface px-2.5 py-1 font-semibold text-brand hover:border-brand" onClick={() => fill(w.text)}>
                  {w.label}
                </button>
              ))}
            </>
          ) : (
            <span className="text-muted">
              No bank or mobile money account with its details yet. <Link href="/banking" className="font-semibold text-brand">Add one in Banking</Link> to fill this in one click, or type it here.
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function SalesSettingsForm({ settings, ways = [] }: { settings: Settings; ways?: PayWay[] }) {
  const save = useSettingsSave(settings);
  const { editable } = save;
  return (
    <SettingsForm id="settings-sales" settings={settings} save={save} submit="Save sales settings">
      <h3 className="mb-1 text-[15px] font-bold">Documents on paper and as PDF files</h3>
      <p className="mb-3 text-[13px] text-muted">For invoices, credit notes, quotes and sales orders: an accent colour for the headings, how customers pay you (printed on invoices), the terms and conditions for each kind, and a line at the foot of the page.</p>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Invoice template</legend>
        <input type="hidden" name={TEMPLATE_SHOWN} value="1" />
        <div>
          <label className="field-label" htmlFor="template-accent">Accent colour</label>
          <input className="field h-[42px] w-[90px] p-1" id="template-accent" name="invoice_template.accent" type="color" defaultValue={settings.invoice_template?.accent ?? "#111111"} />
        </div>
        <PaymentDetailsField defaultValue={settings.invoice_template?.payment_details ?? ""} ways={ways} disabled={!editable} />
        <div className="sm:col-span-2">
          <label className="field-label" htmlFor="template-footer">Footer line</label>
          <input className="field" id="template-footer" name="invoice_template.footer" maxLength={300} defaultValue={settings.invoice_template?.footer ?? ""} placeholder="Thank you for your business" />
        </div>
        {([["terms_invoice", "Terms and conditions on invoices", "Goods remain our property until paid in full."],
          ["terms_quote", "Terms and conditions on quotes", "Prices valid for 30 days. Delivery within 7 days of your order."],
          ["terms_sales_order", "Terms and conditions on sales orders", "Delivery to your premises within 7 days."],
          ["terms_purchase_order", "Terms and conditions on purchase orders", "Quote our order number on your invoice and delivery note."]] as const).map(([key, label, example]) => (
          <div key={key} className="sm:col-span-2">
            <label className="field-label" htmlFor={`template-${key}`}>{label}</label>
            <textarea className="field min-h-[72px]" id={`template-${key}`} name={`invoice_template.${key}`} maxLength={2000}
              defaultValue={settings.invoice_template?.[key] ?? ""} placeholder={example} />
          </div>
        ))}
      </fieldset>

      {/* 153: stock-moving delivery notes, for orders delivered in parts; off unless switched on. Printing one never needs this. */}
      <h3 className="mb-1 mt-7 text-[15px] font-bold">Delivery notes</h3>
      <p className="mb-3 max-w-[720px] text-[13px] text-muted">
        Every posted invoice and cash sale prints a delivery note without prices (<strong>Print delivery note</strong>), and the invoice or cash
        sale takes its goods out of stock. Switch this on only if the goods of one sales order leave in several loads before you invoice them.
      </p>
      <fieldset disabled={!editable} className="flex flex-col gap-2">
        <legend className="sr-only">Delivery notes</legend>
        <label className="flex items-center gap-2.5 text-sm" htmlFor="delivery-notes">
          <input type="hidden" name={DELIVERY_NOTES_SHOWN} value="1" />
          <input type="checkbox" id="delivery-notes" name="delivery_notes" defaultChecked={settings.delivery_notes ?? false} className="size-4" />
          Deliver sales orders in parts with delivery notes
        </label>
        <p className="max-w-[720px] pl-[26px] text-[13px] text-muted">
          On: a confirmed sales order offers <strong>Goods leaving?</strong>, and <strong>Sales › Delivery notes</strong> is in the menu. Each note takes
          its goods out of stock on its date; the invoice then bills them without moving them again. Off: notes already recorded stay, and can still be
          opened, printed and voided from their sales order.
        </p>
      </fieldset>

      <h3 className="mb-1 mt-7 text-[15px] font-bold">Payment reminders</h3>
      <p className="mb-3 text-[13px] text-muted">An email to the customer so many days after an invoice falls due, while something is still owed. Up to three steps; each goes once.</p>
      <fieldset disabled={!editable} className={`${GRID} items-end`}>
        <legend className="sr-only">Payment reminders</legend>
        <input type="hidden" name={REMINDERS_SHOWN} value="1" />
        <label className="flex items-center gap-2 text-sm" htmlFor="reminders-enabled">
          <input type="checkbox" id="reminders-enabled" name="reminders.enabled" defaultChecked={settings.reminders?.enabled ?? false} />
          Send reminders automatically
        </label>
        <div>
          <label className="field-label" htmlFor="reminders-days">Days after the due date</label>
          <input className="field num" id="reminders-days" name="reminders.days" inputMode="numeric" defaultValue={(settings.reminders?.days ?? [7, 30]).join(", ")} placeholder="7, 30" />
        </div>
      </fieldset>

      <h3 className="mb-1 mt-7 text-[15px] font-bold">Interest on late payment</h3>
      <p className="mb-3 text-[13px] text-muted">Simple interest a year on what an overdue invoice still owes, charged by hand on a draft invoice to the customer. Leave the rate empty to charge none.</p>
      <fieldset disabled={!editable} className={GRID}>
        <legend className="sr-only">Interest on late payment</legend>
        <input type="hidden" name={INTEREST_SHOWN} value="1" />
        <div>
          <label className="field-label" htmlFor="interest-rate">Rate, % a year</label>
          <input className="field num" id="interest-rate" name="late_interest.rate" inputMode="decimal" data-format="off" defaultValue={settings.late_interest?.rate ?? ""} placeholder="None" />
        </div>
        <div>
          <label className="field-label" htmlFor="interest-account">Income account</label>
          <select className="field" id="interest-account" name="late_interest.account_id" defaultValue={settings.late_interest?.account_id ?? ""}>
            <option value="">Choose…</option>
            <AccountOptions accounts={settings.options.income_accounts ?? []} all={settings.options.income_accounts_above} />
          </select>
        </div>
      </fieldset>
    </SettingsForm>
  );
}

/**
 * 163: the rates expense claims pay mileage and daily allowance at, in the company's own currency, and the expense
 * account each goes to. A claimant enters only the kilometres or the days; a kind with no rate is not offered. A changed
 * rate applies to claims made after it: a claim keeps the rate it was made at.
 */
export function ClaimRatesForm({ settings }: { settings: Settings }) {
  const save = useSettingsSave(settings);
  const accounts = settings.options.expense_accounts ?? [];
  const kinds = [
    { key: "mileage", label: "Mileage", rate: `Rate per km, ${settings.base_currency}`, example: "12.50" },
    { key: "per_diem", label: "Daily allowance", rate: `Rate per day, ${settings.base_currency}`, example: "1,500.00" },
  ] as const;
  return (
    <SettingsForm id="settings-claims" settings={settings} save={save} submit="Save the claim rates">
      <input type="hidden" name={CLAIMS_SHOWN} value="1" />
      {kinds.map((k) => (
        <fieldset key={k.key} disabled={!save.editable} className={`${GRID} mb-4`}>
          <legend className="mb-2 text-[15px] font-bold">{k.label}</legend>
          <div>
            <label className="field-label" htmlFor={`claims-${k.key}-rate`}>{k.rate}</label>
            <input className="field num" id={`claims-${k.key}-rate`} name={`claims.${k.key}.rate`} inputMode="decimal"
              defaultValue={settings.claims?.[k.key]?.rate ?? ""} placeholder={`None, e.g. ${k.example}`} aria-invalid={Boolean(save.state?.fields?.[`claims.${k.key}.rate`]) || undefined} />
          </div>
          <div>
            <label className="field-label" htmlFor={`claims-${k.key}-account`}>Expense account</label>
            <select className="field" id={`claims-${k.key}-account`} name={`claims.${k.key}.account_id`} defaultValue={settings.claims?.[k.key]?.account_id ?? ""}
              aria-invalid={Boolean(save.state?.fields?.[`claims.${k.key}.account_id`]) || undefined}>
              <option value="">Choose…</option>
              <AccountOptions accounts={accounts} all={settings.options.expense_accounts_above} />
            </select>
            {save.state?.fields?.[`claims.${k.key}.account_id`] && <p className="mt-1 text-[12px] font-semibold text-bad">{save.state.fields[`claims.${k.key}.account_id`]?.[0]}</p>}
          </div>
        </fieldset>
      ))}
    </SettingsForm>
  );
}

/**
 * Team tab: who must sign in with an authenticator app (SECURITY.md S2). Whoever is not required chooses for
 * themselves. Before saving, it says who the choice would send to set one up, so nobody is shut out by surprise:
 * until they have, the books stay closed to them.
 */
export function AuthenticatorPolicyForm({ settings, without }: { settings: Settings; without: WithoutApp[] }) {
  const save = useSettingsSave(settings);
  const saved = settings.authenticator ?? "owners_admins";
  const [policy, setPolicy] = useState<AuthenticatorPolicy>(saved);
  const asked = requiredUnder(policy, without);
  const name = (p: WithoutApp) => `${p.name}${p.me ? " (you)" : ""}`;
  return (
    <SettingsForm id="settings-authenticator" settings={settings} save={save} submit="Save the sign-in rule">
      <fieldset disabled={!save.editable} className="max-w-[420px]">
        <legend className="sr-only">Authenticator app</legend>
        <label className="field-label" htmlFor="authenticator">Required for</label>
        <select className="field" id="authenticator" name="authenticator" defaultValue={saved}
          onChange={(e) => setPolicy(e.target.value as AuthenticatorPolicy)}>
          <option value="owners_admins">Owners and admins (recommended)</option>
          <option value="everyone">Everyone in the company</option>
          <option value="optional">Nobody: each person chooses</option>
        </select>
      </fieldset>
      <div aria-live="polite" className="mt-3 max-w-[640px] text-[13px]">
        {policy === "optional" ? (
          <p className="text-muted">Nobody is required. Whoever already uses one keeps it until they turn it off under Sign-in security.</p>
        ) : asked.length === 0 ? (
          <p className="text-muted">Everyone this applies to already signs in with an authenticator app.</p>
        ) : (
          <p className="rounded-lg bg-warn-tint px-3 py-2 text-warn">
            <strong>{asked.length === 1 ? "1 person" : `${asked.length} people`} without an authenticator app</strong>{" "}
            {policy === saved ? "must" : "will have to"} set one up before they can open the books: {asked.map(name).join(", ")}.
            {asked.some((p) => p.me) && " You will be taken to Sign-in security to set up yours; it takes about a minute."}
          </p>
        )}
      </div>
    </SettingsForm>
  );
}

/**
 * 160: the roles that see an account's balance when choosing it on a form. Owners and admins always do; anyone else
 * only when their role is ticked here, or they are ticked by name in the list of people.
 */
export function BalanceRolesForm({ settings, choices }: { settings: Settings; choices: string[] }) {
  const save = useSettingsSave(settings);
  const chosen = settings.balance_roles ?? [];
  return (
    <SettingsForm id="settings-balance-roles" settings={settings} save={save} submit="Save who sees balances">
      <input type="hidden" name={BALANCE_ROLES_SHOWN} value="1" />
      <fieldset disabled={!save.editable}>
        <legend className="field-label">Roles that also see them</legend>
        <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
          {choices.map((r) => (
            <label key={r} className="flex items-center gap-2 text-[14px] capitalize" htmlFor={`balance-role-${r}`}>
              <input type="checkbox" id={`balance-role-${r}`} name="balance_roles" value={r} defaultChecked={chosen.includes(r)} className="size-4" />
              {r}
            </label>
          ))}
        </div>
      </fieldset>
    </SettingsForm>
  );
}

/** Moves the lock date. An earlier date, or clearing it, reopens periods and needs a reason (owner or admin). */
export function PeriodLockForm({ settings }: { settings: Settings }) {
  const [state, action, pending] = useActionState(setPeriodLock, undefined);
  if (settings.demo || !settings.can.close_periods) return null;

  return (
    <ActionForm action={action} state={state} pending={pending} className="mt-4">
      <Message state={state} />
      <TextField name="books_closed_until" label="Close the books up to" type="date" defaultValue={settings.books_closed_until ?? ""} invalid={Boolean(state?.fields?.books_closed_until)} />
      {settings.can.reopen_periods && (
        <>
          <label className="mt-3 flex items-center gap-2.5 text-sm font-semibold">
            <input type="checkbox" name="clear" className="size-4" /> Reopen every period
          </label>
          <div className="mt-3">
            <TextField name="reason" label="Reason (needed to reopen)" invalid={Boolean(state?.fields?.reason)} />
          </div>
        </>
      )}
      <button type="submit" className="btn mt-4" disabled={pending}>{pending ? "Saving…" : "Save lock date"}</button>
    </ActionForm>
  );
}

/**
 * Foreign currencies and their rates. An owner or admin adds and turns off currencies; an accountant enters the rate
 * of a day (a second entry for the same day corrects it). Invoices take the rate of their own date.
 */
export function CurrenciesPanel({ settings, currencies }: { settings: Settings; currencies: Currencies }) {
  const [added, add, adding] = useActionState(setCurrency, undefined);
  const [rated, rate, rating] = useActionState(addExchangeRate, undefined);
  const [toggled, toggle, toggling] = useActionState(setCurrency, undefined);
  const [chosen, choose, choosing] = useActionState(saveOfficialRates, undefined);
  // 146: the official rates of the company's source, read only, beside its own; none when it types its own.
  const official = currencies.official;
  const offered = official?.setting.source === "official";
  // A central bank's figures are official; the blend of many central banks is a reference rate and is called one.
  const kind = !official || official.source === "nbe" || official.name ? "official" : "reference";
  const enabled = currencies.data.filter((c) => c.is_enabled);
  const manage = settings.can.manage && !settings.demo;
  const enterRates = settings.can.enter_rates && !settings.demo && enabled.length > 0;
  const today = todayIn(settings.timezone);
  // A rate older than the API uses (7 days) asks for a fresh one before the next document in that currency.
  const maxAge = currencies.rate_max_age_days ?? 7;
  const stale = (date: string | null) => !date || (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${date}T00:00:00Z`)) / 86_400_000 > maxAge;

  return (
    <div>
      <div className="mt-3"><Message state={toggled} /></div>
      {currencies.data.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Only {currencies.base_currency}. Add a currency to invoice or pay in it.</p>
      ) : (
        // A list, not a table: the card is a narrow column, where four table columns crushed their headings.
        <ul className="mt-3 border-y border-line" aria-label="Currencies">
          {currencies.data.map((c) => (
            <li key={c.currency} className="border-t border-line py-3 first:border-t-0">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-bold">
                    {c.currency}
                    {!c.is_enabled && <span className="ml-2 align-middle"><Pill tone="neutral">Off</Pill></span>}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-muted">
                    {c.accounts && c.accounts.length > 0 ? (
                      <>Held in{" "}
                        {c.accounts.map((a, i) => (
                          <span key={a.id}>{i > 0 && ", "}<a href={`/banking/${encodeURIComponent(a.id)}`} className="font-semibold text-ink hover:underline"><span className="num">{a.code}</span> {a.name}</a></span>
                        ))}
                      </>
                    ) : "No bank or cash account in it"}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  {c.latest_rate ? (
                    <>
                      <p className="num text-sm font-semibold">{c.latest_rate} <span className="font-normal text-muted">{currencies.base_currency}</span></p>
                      <p className="num text-[12px] text-muted"><Dt v={c.latest_rate_date} /></p>
                    </>
                  ) : <p className="text-[13px] text-muted">{official?.rates[c.currency] ? "No rate of its own" : "No rate yet"}</p>}
                  {official?.rates[c.currency] && (
                    <p className="mt-1 text-[12px] text-muted" title={official.rates[c.currency].source_label}>
                      {official.rates[c.currency].reference ? "Reference" : "Official"}{" "}
                      <span className="num font-semibold text-ink">{official.rates[c.currency].rate}</span>{" "}
                      <span className="num">(<Dt v={official.rates[c.currency].rate_date} />)</span>
                    </p>
                  )}
                </div>
              </div>
              {c.is_enabled && stale(c.latest_rate_date) && !official?.rates[c.currency] && (
                <p role="status" className="mt-1.5 text-[12px] font-semibold text-warn">
                  {c.latest_rate ? `Older than ${maxAge} days` : "Enter a rate"}: new {c.currency} documents need a rate of the day.
                </p>
              )}
              {manage && (
                <ActionForm action={toggle} state={toggled} pending={toggling} className="mt-1.5">
                  <input type="hidden" name="currency" value={c.currency} />
                  <input type="hidden" name="enabled" value={c.is_enabled ? "false" : "true"} />
                  <button type="submit" className="text-[13px] font-semibold text-brand hover:underline" disabled={toggling}>
                    {c.is_enabled ? `Turn ${c.currency} off` : `Turn ${c.currency} on`}
                  </button>
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}

      {manage && (
        <ActionForm action={add} state={added} pending={adding} className="mt-4">
          <Message state={added} />
          <div className="flex flex-wrap items-end gap-2.5">
          <div className="min-w-[140px] flex-1">
            <Select name="currency" label="Add a currency" defaultValue="USD" required>
              {CURRENCIES.filter((c) => c !== currencies.base_currency && !currencies.data.some((d) => d.currency === c)).map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </div>
          <button type="submit" className="btn" disabled={adding}>{adding ? "Adding…" : "Add"}</button>
          </div>
        </ActionForm>
      )}

      {official && (
        <div className="mt-5 border-t border-line pt-4">
          <h3 className="mb-1 text-[15px] font-bold">{kind === "official" ? "Official rates" : "Reference rates"}</h3>
          <p className="text-[13px] text-muted">
            {offered
              ? <>When the company has no rate of its own for a day, forms offer the {kind} rate with its source and date. It can be overwritten on each document; a rate the company enters for a day always comes first. Posted documents keep their rate.</>
              : `${kind === "official" ? "Official" : "Reference"} rates are not offered: forms use only the rates the company enters.`}
          </p>
          <p className="mt-1.5 text-[12.5px] font-semibold">{official.credit}</p>
          {official.source === "frankfurter" && !official.name && (
            <p className="mt-1 text-[12.5px] text-muted">A reference rate blended from central bank rates; it is no central bank&apos;s own figure.</p>
          )}
          {manage ? (
            <ActionForm action={choose} state={chosen} pending={choosing} className="mt-3">
              <Message state={chosen} />
              <input type="hidden" name="version" value={settings.version} />
              <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
                <Select name="source" label="On forms" defaultValue={official.setting.source} required>
                  <option value="official">Offer the {kind} rate</option>
                  <option value="off">We type our own rates</option>
                </Select>
                {official.figures.length > 0 && (
                  <Select name="figure" label="Figure" defaultValue={official.setting.figure ?? official.figures[0]} required>
                    {official.figures.map((f) => <option key={f} value={f}>{RATE_FIGURES[f]}</option>)}
                  </Select>
                )}
              </div>
              <button type="submit" className="btn mt-3" disabled={choosing}>{choosing ? "Saving…" : "Save"}</button>
            </ActionForm>
          ) : official.setting.figure && offered ? (
            <p className="mt-1 text-[12.5px] text-muted">Figure: {RATE_FIGURES[official.setting.figure]}. An owner or admin can change it.</p>
          ) : null}
        </div>
      )}

      {enterRates && (
        <ActionForm action={rate} state={rated} pending={rating} className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-[15px] font-bold">Enter a rate</h3>
          <Message state={rated} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(120px,1fr))] gap-2.5">
            <Select name="currency" label="Currency" defaultValue={enabled[0].currency} required>
              {enabled.map((c) => <option key={c.currency} value={c.currency}>{c.currency}</option>)}
            </Select>
            <TextField name="rate_date" label="Date" type="date" defaultValue={today} required invalid={Boolean(rated?.fields?.rate_date)} />
            <TextField name="rate" label={`${currencies.base_currency} for 1 unit`} required invalid={Boolean(rated?.fields?.rate)} />
          </div>
          <button type="submit" className="btn mt-3" disabled={rating}>{rating ? "Saving…" : "Save rate"}</button>
        </ActionForm>
      )}
    </div>
  );
}

/** 146: the figures the National Bank of Ethiopia publishes, as the choice names them. */
const RATE_FIGURES: Record<RateFigure, string> = { weighted_average: "Weighted average", buying: "Buying rate", selling: "Selling rate" };

const KINDS: { kind: Dimension["kind"]; label: string; hint: string }[] = [
  { kind: "location", label: "Branches and locations", hint: "Shops, branches, sites" },
  { kind: "class", label: "Departments and classes", hint: "Departments, lines of business" },
  { kind: "project", label: "Projects", hint: "Jobs and contracts" },
];

/**
 * Locations, classes and projects that transactions are tagged with, so reports can be cut by them. Turned off,
 * never deleted: old entries keep their meaning.
 */
export function DimensionsPanel({ settings, dimensions }: { settings: Settings; dimensions: Dimension[] }) {
  const [added, add, adding] = useActionState(addDimension, undefined);
  const [toggled, toggle, toggling] = useActionState(toggleDimension, undefined);
  const manage = settings.can.manage_dimensions && !settings.demo;

  return (
    <div className="mt-3">
      <Message state={toggled} />
      {KINDS.map(({ kind, label }) => {
        const rows = dimensions.filter((d) => d.kind === kind);
        return (
          <div key={kind} className="mt-3">
            <h3 className="text-[14px] font-bold">{label}</h3>
            {rows.length === 0 ? (
              <p className="text-[13px] text-muted">None yet.</p>
            ) : (
              <ul className="mt-1">
                {rows.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-2 border-t border-line py-1.5 text-sm">
                    <span className={d.is_active ? "" : "text-muted line-through"}>
                      <span className="num mr-2 text-muted">{d.code}</span>{d.name}
                    </span>
                    {manage && (
                      <ActionForm action={toggle} state={toggled} pending={toggling}>
                        <input type="hidden" name="id" value={d.id} />
                        <input type="hidden" name="is_active" value={d.is_active ? "false" : "true"} />
                        <button type="submit" className="text-[13px] font-bold text-brand" disabled={toggling}>{d.is_active ? "Turn off" : "Turn on"}</button>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {manage && (
        <ActionForm action={add} state={added} pending={adding} className="mt-5 border-t border-line pt-4">
          <h3 className="mb-2 text-[15px] font-bold">Add</h3>
          <Message state={added} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
            <Select name="kind" label="Kind" defaultValue="location" required>
              {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </Select>
            <TextField name="code" label="Code" hint="e.g. HQ, MRK" required invalid={Boolean(added?.fields?.code)} />
            <TextField name="name" label="Name" required invalid={Boolean(added?.fields?.name)} />
          </div>
          <button type="submit" className="btn mt-3" disabled={adding}>{adding ? "Adding…" : "Add"}</button>
        </ActionForm>
      )}
    </div>
  );
}

const DOC_TYPES: Record<string, string> = {
  invoice: "Invoices", credit_note: "Credit notes", sales_receipt: "Cash sales", quote: "Quotes", sales_order: "Sales orders",
  bill: "Bills (our reference)", vendor_credit: "Supplier credits", purchase_order: "Purchase orders", expense: "Expenses",
  purchase_requisition: "Purchase requisitions",
};

/**
 * Customize (111): which fields the invoice and bill forms show, for sales and for purchases; how classes and
 * locations are tracked (off, one for the whole document, or one per line); the columns the bank deposit and journal
 * entry forms show on their lines (2 Jan 2027); and up to three custom fields.
 */
export function FormContentPanel({ settings }: { settings: Settings }) {
  const [state, action, pending] = useActionState(saveFormContent, undefined);
  const { dirty, onChange } = useDirty(state);
  const manage = settings.can.manage && !settings.demo;
  const c: FormContent = settings.form_content ?? {
    sales: {} as FormContent["sales"], purchases: {} as FormContent["purchases"], track_classes: "off", track_locations: "off", custom_fields: [],
  };
  return (
    <ActionForm action={action} state={state} pending={pending} className="mt-3" onChange={onChange}>
      <input type="hidden" name="version" value={settings.version} />
      {state?.error && <Message state={state} />}
      <fieldset disabled={!manage}>
        <legend className="sr-only">Form content</legend>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Field</th><th scope="col" className="!text-center">Sales forms</th><th scope="col" className="!text-center">Purchase forms</th></tr></thead>
            <tbody>
              {FORM_FIELDS.map((f) => (
                <tr key={f.key}>
                  <td>{f.label}</td>
                  {(["sales", "purchases"] as const).map((side) => (
                    <td key={side} className="text-center">
                      {f[side]
                        ? <input type="checkbox" name={`${side}.${f.key}`} defaultChecked={Boolean(c[side]?.[f.key])} aria-label={`${f.label}, ${side === "sales" ? "sales" : "purchase"} forms`} className="size-4" />
                        : <span className="text-muted" aria-hidden="true">—</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-2.5">
          <Select name="track_classes" label="Track classes" defaultValue={c.track_classes}>
            <option value="off">Off</option>
            <option value="line">On each line (usual)</option>
            <option value="transaction">One for the whole transaction</option>
          </Select>
          <Select name="track_locations" label="Track locations" defaultValue={c.track_locations}>
            <option value="off">Off</option>
            <option value="line">On each line (usual)</option>
            <option value="transaction">One for the whole transaction</option>
          </Select>
        </div>
        <p className="mt-2 text-[13px] text-muted">
          <strong>On each line</strong>: every line of an invoice, bill or expense gets its own class or location, so one sale for two
          departments, or goods from two branches, is split right in the reports. One choice beside <strong>+ Add line</strong> sets every line at once.{" "}
          <strong>One for the whole transaction</strong>: one choice at the top of the form for all its lines.{" "}
          <strong>Off</strong>: not asked. Changing this keeps what was recorded: a line without its own takes its document&apos;s.
        </p>
        <h3 id="form-columns" className="mt-5 scroll-mt-20 text-[15px] font-bold">Bank deposit and journal entry</h3>
        <p className="mt-1 text-[13px] text-muted">
          The columns the lines of these two forms show. A column turned off is not asked, and a deposit or journal saved after that
          keeps nothing in it; one saved before keeps what it has until it is edited. A column shows once there is a class,
          location or project to choose.
        </p>
        <div className="overflow-x-auto">
          <table className="tbl mt-2">
            <thead><tr><th scope="col">Column</th>{TRACKED_FORMS.map((f) => <th key={f.key} scope="col" className="!text-center">{f.label}</th>)}</tr></thead>
            <tbody>
              {TRACKED_COLUMNS.map((col) => (
                <tr key={col.key}>
                  <td>{col.label}</td>
                  {TRACKED_FORMS.map((f) => (
                    <td key={f.key} className="text-center">
                      <input type="checkbox" name={`${f.key}.${col.key}`} defaultChecked={trackedColumns(c, f.key)[col.key]}
                        aria-label={`${col.label}, ${f.label.toLowerCase()} form`} className="size-4" />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h3 className="mt-5 text-[15px] font-bold">Custom fields</h3>
        <p className="mt-1 text-[13px] text-muted">Up to three, such as a PO number or crop year. Leave a name empty to remove it.</p>
        {[0, 1, 2].map((i) => {
          const f = c.custom_fields[i];
          return (
            <div key={i} className="mt-2 flex flex-wrap items-end gap-3">
              <div className="min-w-[200px] flex-1"><TextField name={`custom.${i}.name`} label={`Field ${i + 1} name`} defaultValue={f?.name ?? ""} /></div>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`custom.${i}.sales`} defaultChecked={f?.sales ?? true} className="size-4" />Sales</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`custom.${i}.purchases`} defaultChecked={f?.purchases ?? false} className="size-4" />Purchases</label>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`custom.${i}.print`} defaultChecked={f?.print ?? true} className="size-4" />Print on the document</label>
            </div>
          );
        })}
      </fieldset>
      {manage && <SaveBar label="Save form content" pending={pending} state={state} dirty={dirty} />}
    </ActionForm>
  );
}

/**
 * The Terms list (109): each term sets the due date of the invoices and bills on it, from their date in the
 * company's calendar. Days ("Net 30"), or a day of the month ("Due end of month" is day 31, the last day of any month),
 * due the next month when a document is dated within so many days of it. Turned off, never deleted.
 */
export function TermsPanel({ settings, terms }: { settings: Settings; terms: PaymentTerm[] }) {
  const manage = settings.can.manage && !settings.demo;
  return (
    <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-6 gap-y-4">
      {terms.map((t) => <TermRow key={t.id} term={t} manage={manage} />)}
      {manage && <TermRow manage />}
    </div>
  );
}

function TermRow({ term, manage }: { term?: PaymentTerm; manage: boolean }) {
  const [state, action, pending] = useActionState(term ? savePaymentTerm : addPaymentTerm, undefined);
  const [kind, setKind] = useState<PaymentTerm["kind"]>(term?.kind ?? "days");
  const bad = (name: string) => Boolean(state?.fields?.[name]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="border-t border-line pt-3">
      {term && <input type="hidden" name="id" value={term.id} />}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-bold">{term ? term.name : "Add a term"}</h3>
        {term && <span className="text-[13px] text-muted">{term.is_active ? describeTerm(term) : "Turned off"}</span>}
      </div>
      <Message state={state} />
      <fieldset disabled={!manage} className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">
        <legend className="sr-only">{term ? `Term ${term.name}` : "New term"}</legend>
        <TextField name="name" label="Name" defaultValue={term?.name ?? ""} required invalid={bad("name")} />
        <Select name="kind" label="Due" defaultValue={kind} required onChange={(v) => setKind(v as PaymentTerm["kind"])}>
          <option value="days">In a number of days</option>
          <option value="day_of_month">On a day of the month</option>
        </Select>
        {kind === "days"
          ? <TextField name="days" label="Days" type="number" defaultValue={String(term?.days ?? 30)} invalid={bad("days")} />
          : (
            <>
              <Select name="day_of_month" label="Day" defaultValue={String(term?.day_of_month ?? 31)}>
                {Array.from({ length: 30 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                <option value="31">Last day of the month</option>
              </Select>
              <TextField name="next_month_within" label="Next month if dated within (days)" type="number" defaultValue={String(term?.next_month_within ?? 0)} invalid={bad("next_month_within")} />
            </>
          )}
      </fieldset>
      {term && (
        <label className="mt-2 flex items-center gap-2.5 text-sm">
          <input type="checkbox" name="is_active" defaultChecked={term.is_active} disabled={!manage} className="size-4" />
          In use (turned off, it stays on the documents that have it)
        </label>
      )}
      {manage && <button type="submit" className="btn mt-3" disabled={pending}>{pending ? "Saving…" : term ? "Save" : "Add term"}</button>}
    </ActionForm>
  );
}

/**
 * 173: the company's payment methods. The six built-in ones (Bank transfer, Cash, Cheque, Mobile money, Card, Other) keep
 * their names; the company's own ("Telebirr business") are named as it likes and renamed at any time. Each works like
 * one kind for good: its rules are that kind's (a cheque needs its number, a bank transfer goes in the bank file, cash
 * counts toward the cash limit). Switched off, never deleted: the payments that have it keep it.
 */
export function PaymentMethodsPanel({ settings, methods }: { settings: Settings; methods: PaymentMethodList }) {
  const manage = methods.can.manage && !settings.demo;
  const add = methods.can.add && !settings.demo;
  return (
    <div className="mt-3 grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-x-6 gap-y-4">
      {methods.data.map((m) => <PaymentMethodRow key={m.id} method={m} manage={manage} />)}
      {add && <PaymentMethodRow manage />}
    </div>
  );
}

function PaymentMethodRow({ method, manage }: { method?: PaymentMethod; manage: boolean }) {
  const [state, action, pending] = useActionState(method ? savePaymentMethod : addPaymentMethod, undefined);
  const bad = (name: string) => Boolean(state?.fields?.[name]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="border-t border-line pt-3">
      {method && <input type="hidden" name="id" value={method.id} />}
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-[15px] font-bold">{method ? method.name : "Add a payment method"}</h3>
        {method && <span className="text-[13px] text-muted">{!method.active ? "Switched off" : method.built_in ? "Built in" : `Works like ${KIND_NAMES[method.works_like].toLowerCase()}`}</span>}
      </div>
      <Message state={state} />
      <fieldset disabled={!manage} className="mt-2 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">
        <legend className="sr-only">{method ? `Payment method ${method.name}` : "New payment method"}</legend>
        {/* A built-in method keeps its name: the list's six kinds read the same in every company. */}
        <TextField name="name" label="Name" defaultValue={method?.name ?? ""} required disabled={method?.built_in} invalid={bad("name")}
          hint={method?.built_in ? "A built-in method keeps its name. Add one of your own instead." : undefined} />
        {method
          ? <TextField name="works_like_shown" label="Works like" defaultValue={WORKS_LIKE[method.works_like]} disabled hint="Fixed once added" />
          : (
            <Select name="works_like" label="Works like" defaultValue="mobile_money" required>
              {METHOD_KINDS.map((k) => <option key={k} value={k}>{WORKS_LIKE[k]}</option>)}
            </Select>
          )}
      </fieldset>
      {method && (
        <label className="mt-2 flex items-center gap-2.5 text-sm">
          <input type="checkbox" name="active" defaultChecked={method.active} disabled={!manage} className="size-4" />
          In use (switched off, it stays on the payments that have it)
        </label>
      )}
      {(method ? manage : true) && <button type="submit" className="btn mt-3" disabled={pending}>{pending ? "Saving…" : method ? "Save" : "Add method"}</button>}
    </ActionForm>
  );
}

/**
 * Numbering per document type. Automatic numbers are given in order when a document is saved (a draft
 * deleted later leaves a gap), and a person may type their own unless custom numbers are off; manual numbering is for
 * pre-printed, authority-approved invoice books. The counter is never set by hand: it skips numbers already used.
 */
export function NumberingPanel({ settings, numbering, stems }: { settings: Settings; numbering: Numbering[]; stems: Record<DatePart, string> }) {
  const manage = settings.can.manage && !settings.demo;
  return (
    <div className="mt-4">
      {/* One row per document, in columns, as a table; on a phone each row stacks. Each row is its own form. */}
      <div aria-hidden="true" className={`hidden border-b border-line pb-2 text-[11.5px] font-bold uppercase tracking-wide text-muted lg:grid ${NUMBERING_COLS}`}>
        <span>Document</span><span>Numbers</span><span>Prefix</span><span>Date in it</span><span>Digits</span><span>Options</span><span />
      </div>
      {numbering.map((n) => <NumberingRow key={n.doc_type} n={n} manage={manage} stems={stems} />)}
      <p className="mt-3 text-[12.5px] text-muted">
        <strong className="font-semibold text-ink">Month and year</strong>: {exampleNumber("INV-", stems.month_year, 4)}, the month and year of the
        document{settings.calendar === "ethiopian" ? " in E.C." : ""}; the counter goes back to 1 each fiscal year.{" "}
        <strong className="font-semibold text-ink">Fiscal year</strong>: {exampleNumber("INV-", stems.fiscal_year, 4)}.{" "}
        <strong className="font-semibold text-ink">Typed by hand</strong>: a person may type their own number, each number once.
        A bill shows the supplier&apos;s own number as its Bill no.; ours is a reference in the background.
      </p>
    </div>
  );
}

const NUMBERING_COLS = "lg:grid-cols-[minmax(140px,1.3fr)_minmax(140px,1fr)_minmax(80px,0.7fr)_minmax(140px,1fr)_72px_minmax(140px,1fr)_72px] lg:items-center lg:gap-x-3";

function NumberingRow({ n, manage, stems }: { n: Numbering; manage: boolean; stems: Record<DatePart, string> }) {
  const [state, action, pending] = useActionState(saveNumbering, undefined);
  const id = useId();
  const label = DOC_TYPES[n.doc_type] ?? n.doc_type;
  const bill = n.doc_type === "bill";
  // What the next number will look like as the row is changed, before it is saved (the API's own next number after).
  const [prefix, setPrefix] = useState(n.prefix);
  const [datePart, setDatePart] = useState<DatePart>(n.date_part ?? (n.include_year ? "fiscal_year" : "none"));
  const [padding, setPadding] = useState(n.padding);
  const changed = prefix !== n.prefix || datePart !== (n.date_part ?? (n.include_year ? "fiscal_year" : "none")) || padding !== n.padding;
  return (
    <ActionForm action={action} state={state} pending={pending} className="border-b border-line py-3 last:border-b-0" aria-label={`${label} numbering`}>
      <input type="hidden" name="doc_type" value={n.doc_type} />
      <fieldset disabled={!manage} className={`grid grid-cols-2 gap-3 lg:gap-y-0 ${NUMBERING_COLS}`}>
        <legend className="sr-only">{label} numbering</legend>
        <div className="col-span-2 lg:col-span-1">
          <p className="text-[14px] font-semibold">{label}</p>
          <p className="text-[12.5px] text-muted">
            {n.mode === "manual" ? "Typed from the invoice book"
              : changed ? <>Will look like <strong className="num font-semibold text-ink">{exampleNumber(prefix, stems[datePart], padding)}</strong></>
              : <>Next <strong className="num font-semibold text-ink">{n.next_number}</strong></>}
          </p>
        </div>
        <div>
          <label className="field-label lg:sr-only" htmlFor={`${id}-mode`}>Numbers</label>
          {/* A bill shows the supplier's number (its Bill no.); ours is a reference in the background, always in sequence. */}
          {bill ? (
            <><input type="hidden" name="mode" value="automatic" /><p id={`${id}-mode`} className="py-2 text-[13.5px] text-muted">Automatic</p></>
          ) : (
            <select className="field" id={`${id}-mode`} name="mode" defaultValue={n.mode} required>
              <option value="automatic">Automatic</option>
              <option value="manual">From a printed book</option>
            </select>
          )}
        </div>
        <div>
          <label className="field-label lg:sr-only" htmlFor={`${id}-prefix`}>Prefix</label>
          <input className={`field ${state?.fields?.prefix ? "!border-bad" : ""}`} id={`${id}-prefix`} name="prefix" defaultValue={n.prefix}
            aria-invalid={Boolean(state?.fields?.prefix) || undefined} onChange={(e) => setPrefix(e.target.value)} />
        </div>
        <div>
          <label className="field-label lg:sr-only" htmlFor={`${id}-date`}>Date in it</label>
          <select className={`field ${state?.fields?.date_part ? "!border-bad" : ""}`} id={`${id}-date`} name="date_part" value={datePart}
            onChange={(e) => setDatePart(e.target.value as DatePart)} required>
            {DATE_PARTS.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label lg:sr-only" htmlFor={`${id}-padding`}>Digits</label>
          <select className="field" id={`${id}-padding`} name="padding" value={String(padding)} onChange={(e) => setPadding(Number(e.target.value))} required>
            {[1, 2, 3, 4, 5, 6, 7, 8].map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </div>
        <div className="col-span-2 flex flex-col gap-1.5 text-[13.5px] lg:col-span-1">
          {bill ? (
            <span className="text-[12.5px] text-muted">Bill no. is the supplier&apos;s</span>
          ) : (
            <label className="flex items-center gap-2">
              <input type="checkbox" name="allow_custom" defaultChecked={n.allow_custom ?? true} className="size-4 shrink-0" />
              Typed by hand
            </label>
          )}
        </div>
        <div className="col-span-2 lg:col-span-1 lg:text-right">
          {manage && <button type="submit" className="btn" disabled={pending}>{pending ? "Saving…" : "Save"}</button>}
        </div>
      </fieldset>
      {(state?.error || state?.notice) && <div className="mt-2 [&>p]:mb-0"><Message state={state} /></div>}
    </ActionForm>
  );
}

function TextField({ name, label, type = "text", defaultValue = "", required, disabled, invalid, hint, dial, pattern, message }: {
  name: string; label: string; type?: string; defaultValue?: string; required?: boolean; disabled?: boolean; invalid?: boolean; hint?: string;
  /** A format the browser checks (a country's tax number), with the message said when it does not match. */
  pattern?: string; message?: string;
  /** A phone's country calling code ("251"): the field starts with it. */
  dial?: string;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      {type === "tel" && !disabled ? <PhoneInput id={id} name={name} dial={dial} defaultValue={defaultValue} required={required} invalid={invalid} /> : type === "date" ? <DateInput className={`field ${invalid ? "!border-bad" : ""}`} id={id} name={name} defaultValue={defaultValue} required={required} disabled={disabled} aria-invalid={invalid || undefined} aria-describedby={hint ? `${id}-hint` : undefined} /> : (
        <input
        className={`field ${invalid ? "!border-bad" : ""}`}
        id={id}
        name={name}
        type={type}
        defaultValue={defaultValue}
        required={required}
        pattern={pattern}
        data-message={message}
        disabled={disabled}
        aria-invalid={invalid || undefined}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />)}
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

const subscribeNothing = () => () => {};

/** The company's time zone, chosen from the list the API accepts, grouped by region, each with its offset from UTC. */
function TimeZoneSelect({ current, disabled }: { current: string | null | undefined; disabled?: boolean }) {
  // Offsets only once in the browser: its zone data and the server's may differ by a recent rule change.
  const inBrowser = useSyncExternalStore(subscribeNothing, () => true, () => false);
  const value = current || "Africa/Addis_Ababa";
  return (
    <Select name="timezone" label="Time zone" defaultValue={value} disabled={disabled} required>
      {timeZoneGroups(value).map((g) => (
        <optgroup key={g.region} label={g.region === "Other" ? "Universal" : g.region}>
          {g.zones.map((z) => {
            const offset = inBrowser ? zoneOffset(z) : "";
            return <option key={z} value={z}>{offset ? `${zoneLabel(z)} (${offset})` : zoneLabel(z)}</option>;
          })}
        </optgroup>
      ))}
    </Select>
  );
}

function Select({ name, label, defaultValue, disabled, required, onChange, children }: {
  name: string; label: string; defaultValue: string; disabled?: boolean; required?: boolean; onChange?: (value: string) => void; children: ReactNode;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <select className="field" id={id} name={name} defaultValue={defaultValue} disabled={disabled} required={required} onChange={onChange && ((e) => onChange(e.target.value))}>{children}</select>
    </div>
  );
}
