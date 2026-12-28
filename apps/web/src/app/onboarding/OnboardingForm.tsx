"use client";
import { DateInput } from "@/components/DateInput";

import { useActionState, useEffect, useRef, useState, startTransition } from "react";
import { ActionForm } from "@/components/ActionForm";
import { createCompany, resendVerification } from "@/app/(auth)/actions";
import { DRAFT_MESSAGES, draftResult, type DraftResult } from "@/lib/onboardingDraftStatus";
import { INDUSTRIES, countryOf, dialOf, taxIdOf } from "@/lib/countries";
import { CountrySelect } from "@/components/CountrySelect";
import { PhoneInput } from "@/components/PhoneInput";
import { phoneOrEmpty } from "@/lib/validate";
import { CURRENCIES } from "@/lib/decimal";
import { FiscalStartFields } from "@/components/FiscalStartFields";

type Draft = Record<string, string>;

/**
 * Creates the company through POST /api/v1/companies (createCompany), then opens its books.
 * organisation: from the company switcher, the new company joins the same organisation (the API checks who may).
 * draft: what was typed before (115). The form is kept on the server while it is filled in, so confirming the email
 * address from its link, or coming back on another device, opens it as it was left.
 */
export function OnboardingForm({ organisation = null, draft = {}, email = null }: { organisation?: string | null; draft?: Draft; email?: string | null }) {
  const [state, formAction, pending] = useActionState(createCompany, undefined);
  const [resent, resend, resending] = useActionState(async () => resendVerification(), undefined);
  const [saved, setSaved] = useState<"saving" | DraftResult | null>(null);
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bad = (name: string) => Boolean(state?.fields?.[name]);
  const unconfirmed = state?.code === "EmailNotVerified";
  const keeps = organisation === null; // a further company of an organisation is not a first set-up: no draft

  // Kept as typed, a moment after the last change, once the person has typed or clicked in this form. Changes the form
  // makes by itself (a country's currency filled in as it opens) never save: they would write the form as it was opened
  // over a newer copy kept from another tab or a moment earlier (30 Nov 2026).
  // Once Create company is pressed nothing more is kept: that saves the form itself, and a save landing after it
  // would put back the draft the new company has just cleared.
  const touched = useRef(false);
  const sent = useRef(false);
  const touch = () => { touched.current = true; };
  const keep = () => {
    if (!keeps || !form.current || !touched.current || sent.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (!form.current || sent.current) return;
      setSaved("saving");
      // A route, not a Server Function, so a tab open across a release still saves. Each answer is said as it is:
      // only a request that never got through is called a connection problem.
      fetch("/onboarding/draft", { method: "PUT", body: new FormData(form.current), credentials: "same-origin" })
        .then((res) => draftResult(res.status), () => "offline" as const)
        .then((result) => { if (!sent.current) setSaved(result === "signed_out" ? null : result); });
    }, 800);
  };
  useEffect(() => {
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, []);

  const d = (name: string): string | undefined => draft[name];
  const month = Number(d("fiscal_year_start_month") ?? 7);
  // The currency, the phone's code and the tax ID's name follow the country, until the person picks a currency.
  const [country, setCountry] = useState(d("country_code") ?? "ET");
  // 120: registered for VAT, the company gives its VAT registration number (printed on every tax invoice) and, if it
  // registered after the start of its books here, the day it took effect.
  const [vat, setVat] = useState(d("vat_registered") === "1");
  // The standard chart of accounts, or only the system accounts for a company bringing its own.
  const [chart, setChart] = useState(d("chart") === "own" ? "own" : "standard");
  const [currency, setCurrency] = useState(d("base_currency") ?? countryOf(country)?.currency ?? "ETB");
  const [currencyPicked, setCurrencyPicked] = useState(d("base_currency") !== undefined);
  const taxId = taxIdOf(country);
  const pickCountry = (code: string) => {
    setCountry(code);
    const own = countryOf(code)?.currency;
    if (!currencyPicked && own && (CURRENCIES as readonly string[]).includes(own)) setCurrency(own);
  };

  return (
    <ActionForm ref={form} action={formAction} state={state} pending={pending} resetOnSuccess={false} className="max-w-[760px]"
      // A real input (typing, autofill, a paste) is the person's own; one a script dispatched is not.
      onChange={(e) => { if (e.nativeEvent.isTrusted) touch(); keep(); }}
      onKeyDownCapture={touch} onPointerDownCapture={touch} onPasteCapture={touch}
      // Sending saves the form itself (createCompany): a save still waiting would only repeat it.
      onSubmitCapture={() => { sent.current = true; if (timer.current) clearTimeout(timer.current); setSaved(null); }}>
      {unconfirmed ? (
        // The company is made once the email address is confirmed (SECURITY.md S3). The form stays as it is.
        <div role="status" className="mb-5 rounded-xl border border-[#f3d38a] bg-[#fffaeb] px-4 py-3.5 text-[14px] leading-relaxed text-ink">
          <b className="block text-[15px]">Confirm your email address to create the company</b>
          We sent a link to {email ? <b>{email}</b> : "your email address"} when you signed up. Open it (check your spam folder too),
          then come back here and press <b>I have confirmed it</b>. What you typed is saved: you can close this page and come back to it.
          {resent?.notice && <span className="mt-2 block font-semibold text-good">{resent.notice}</span>}
          {resent?.error && <span role="alert" className="mt-2 block font-semibold text-bad">{resent.error}</span>}
          <span className="mt-3 flex flex-wrap gap-2.5">
            <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Checking…" : "I have confirmed it, create my company"}</button>
            <button type="button" className="btn" disabled={resending} onClick={() => startTransition(() => resend())}>
              {resending ? "Sending…" : "Send the email again"}
            </button>
          </span>
        </div>
      ) : state?.error && (
        <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>
      )}
      {organisation && <input type="hidden" name="organisation_id" value={organisation} />}
      <div className="text-[13px] font-bold text-muted">{organisation ? "Another company in your organisation" : "Step 2 of 3"}</div>
      <h2 className="mb-6 mt-1.5 text-[26px] font-extrabold tracking-tight">{organisation ? "Add a company" : "Tell us about your business"}</h2>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-[18px]">
        <Field id="legal_name" label="Legal name" required invalid={bad("legal_name")} defaultValue={d("legal_name")} />
        <Field id="trading_name" label="Trading name" invalid={bad("trading_name")} defaultValue={d("trading_name")} />
        <div>
          <label className="field-label" htmlFor="country_code">Country</label>
          <CountrySelect id="country_code" name="country_code" value={country} onChange={pickCountry} required grouped empty={null} invalid={bad("country_code")} />
          <p id="country_help" className="mt-1.5 text-[13px] text-muted">Books follow IFRS for SMEs in every country.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="base_currency">Currency of your books</label>
          <select className="field" id="base_currency" name="base_currency" value={currency} required
            onChange={(e) => { setCurrency(e.target.value); setCurrencyPicked(true); }}>
            {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <Field id="tin" label={taxId.label} required invalid={bad("tin")} defaultValue={d("tin")} maxLength={30} pattern={taxId.pattern} message={taxId.message} />
        <div>
          <label className="field-label" htmlFor="phone">Phone</label>
          <PhoneInput id="phone" name="phone" dial={dialOf(country)} defaultValue={phoneOrEmpty(d("phone") ?? "")} required invalid={bad("phone")} />
        </div>
        <Field id="email" label="Company email" type="email" invalid={bad("email")} defaultValue={d("email")} maxLength={190} />
        <Field id="website" label="Website" type="url" invalid={bad("website")} defaultValue={d("website")} placeholder="example.com" maxLength={200} />
        <FiscalStartFields calendars={["gregorian", "ethiopian"]} defaultCalendar={d("calendar") === "ethiopian" ? "ethiopian" : "gregorian"}
          defaultMonth={Number.isInteger(month) && month >= 1 && month <= 12 ? month : 7} monthRequired ethiopianLabel="Ethiopian calendar (E.C., tax year from Hamle)" />
        <div>
          <label className="field-label" htmlFor="date_format">Date format</label>
          <select className="field" id="date_format" name="date_format" defaultValue={d("date_format") ?? "DD/MM/YYYY"}>
            <option value="DD/MM/YYYY">DD/MM/YYYY (27/11/2026)</option>
            <option value="MM/DD/YYYY">MM/DD/YYYY (11/27/2026)</option>
            <option value="YYYY-MM-DD">YYYY-MM-DD (2026-11-27)</option>
          </select>
          <p className="mt-1.5 text-[13px] text-muted">How every date is written. You can change it later in Settings.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="conversion_date">Last bank statement date</label>
          <DateInput className="field" id="conversion_date" name="conversion_date" defaultValue={d("conversion_date")} onValue={keep} />
          <p className="mt-1.5 text-[13px] text-muted">Opening balances are entered as at this date.</p>
        </div>
      </div>

      <fieldset className="mt-6">
        <legend className="field-label">Chart of accounts</legend>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-2.5">
          {([
            ["standard", "Standard chart (recommended)", "About 50 accounts set out for IFRS for SMEs, with your industry's. Rename, add or archive any of them later."],
            ["own", "My own chart", "Only the accounts Evenbooks needs to post invoices, bills, tax and stock. Rename and re-code them to your numbering, then add your own or import your chart."],
          ] as const).map(([value, title, note]) => (
            <label key={value} className="flex cursor-pointer flex-col gap-1 rounded-xl border border-[#d5dcd8] bg-surface p-3.5 has-[:checked]:border-2 has-[:checked]:border-brand has-[:checked]:bg-[#f0faf7] has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand/30">
              <input type="radio" data-state="" name="chart" value={value} checked={chart === value} onChange={() => setChart(value)} className="sr-only" />
              <span className="text-sm font-semibold">{title}</span>
              <span className="text-[13px] text-muted">{note}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset className="mt-6">
        <legend className="field-label">What does your business do?{chart === "standard" ? " (adds the right accounts)" : ""}</legend>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-2.5">
          {INDUSTRIES.map(({ key, name }) => (
            <label key={key} className="flex min-h-16 cursor-pointer items-center rounded-xl border border-[#d5dcd8] bg-surface p-3.5 text-sm font-semibold has-[:checked]:border-2 has-[:checked]:border-brand has-[:checked]:bg-[#f0faf7]">
              <input type="radio" name="industry" value={key} defaultChecked={key === (d("industry") ?? "retail_wholesale")} className="sr-only" />
              {name}
            </label>
          ))}
        </div>
      </fieldset>

      <label className="mt-6 flex items-center gap-2.5 text-sm font-semibold">
        <input type="checkbox" data-state="" name="vat_registered" className="size-4" checked={vat} onChange={(e) => setVat(e.target.checked)} /> The company is registered for VAT
      </label>
      {vat && (
        <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
          <Field id="vat_number" label="VAT registration number" required invalid={bad("vat_number")} defaultValue={d("vat_number")} maxLength={30} />
          <div>
            <label className="field-label" htmlFor="vat_registered_on">Registered for VAT from</label>
            <DateInput className="field" id="vat_registered_on" name="vat_registered_on" defaultValue={d("vat_registered_on")} onValue={keep} />
            <p className="mt-1.5 text-[13px] text-muted">Leave empty if the company was registered before the books start here.</p>
          </div>
        </div>
      )}
      <p className="mt-2 text-[13px] text-muted">
        {vat ? "Sales charge VAT, the VAT on bills is reclaimed, VAT returns are due monthly and invoices print as Tax invoice."
          : "Not registered: sales carry no VAT and the VAT on bills is part of their cost. You can change this later in Settings, Accounting."}
      </p>

      <fieldset className="mt-6">
        <legend className="field-label">Do you track income and costs by part of the business?</legend>
        <label className="mt-1 flex items-center gap-2.5 text-sm">
          <input type="checkbox" name="track_classes" defaultChecked={d("track_classes") === "1"} className="size-4" /> By class: a department or line of business, such as Retail and Export
        </label>
        <label className="mt-2 flex items-center gap-2.5 text-sm">
          <input type="checkbox" name="track_locations" defaultChecked={d("track_locations") === "1"} className="size-4" /> By location: a branch, shop or site, such as Bole and Adama
        </label>
        <p className="mt-1.5 text-[13px] text-muted">Each line of an invoice, bill or expense then gets its class or location, and reports show them apart. You can change this later in Settings, Forms.</p>
      </fieldset>

      <div className="mt-7 flex flex-wrap items-center gap-3">
        <button type="submit" className="btn btn-primary min-w-[200px] justify-center" disabled={pending}>
          {pending ? "Setting up your books…" : "Create company"}
        </button>
        {keeps && saved && saved !== "signed_out" && !pending && (
          <span role="status" className={`text-[13px] ${saved === "saving" || saved === "saved" ? "text-muted" : "text-bad"}`}>
            {saved === "saving" ? "Saving…" : DRAFT_MESSAGES[saved]}
          </span>
        )}
      </div>
    </ActionForm>
  );
}

function Field({ id, label, type = "text", required, invalid, defaultValue, placeholder, maxLength = 200, pattern, message }: {
  id: string; label: string; type?: string; required?: boolean; invalid?: boolean; defaultValue?: string; placeholder?: string; maxLength?: number;
  /** A format the live check holds the field to, and what it says when the field is not in it. */
  pattern?: string; message?: string;
}) {
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <input className={`field ${invalid ? "!border-bad" : ""}`} id={id} name={id} type={type} required={required} aria-invalid={invalid || undefined}
        defaultValue={defaultValue} placeholder={placeholder} maxLength={maxLength} pattern={pattern} data-message={message} />
    </div>
  );
}
