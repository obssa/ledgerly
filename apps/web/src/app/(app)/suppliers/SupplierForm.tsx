"use client";

import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { AssistFields } from "@/components/FormDrafts";
import { useActionState, useId, useState } from "react";
import { CountrySelect } from "@/components/CountrySelect";
import { FormSection, OptionalSection } from "@/components/FormSection";
import { PhoneInput } from "@/components/PhoneInput";
import { dialOf } from "@/lib/countries";
import { AccountSelect } from "@/components/QuickAdd";
import { TermsSelect } from "@/components/TermsSelect";
import type { PaymentTerm, Supplier } from "@/lib/api";
import { CURRENCIES } from "@/lib/decimal";
import { COST_ACCOUNT_CHOICES } from "@/lib/chart";
import type { FormState } from "@/lib/forms";
import { WITHHOLDING_SHOWN } from "@/lib/suppliers";
import { createSupplier, saveSupplier, setSupplierActive } from "./actions";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** New supplier (no `supplier`) or edit. Read-only when the role cannot edit; the API checks again. */
export function SupplierForm({ supplier, accounts, above, readOnly = false, terms = [], canAddAccount = false, companyCountry }: {
  supplier?: Supplier; accounts: { id: string; code: string; name: string; parent_id?: string | null }[]; readOnly?: boolean;
  /** The main accounts above the listed ones that the list leaves out: headings in the account list. */
  above?: { id: string; code: string; name: string; parent_id: string | null }[];
  terms?: PaymentTerm[];
  /** The "+ Add new" in the account list (not in the demo). */
  canAddAccount?: boolean;
  /** The company's own country: a new supplier's, until another is picked, and the phone's code without one. */
  companyCountry?: string;
}) {
  const [state, action, pending] = useActionState(supplier ? saveSupplier : createSupplier, undefined);
  const bad = (name: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === name || k.startsWith(`${name}.`)));
  const v = (name: keyof Supplier) => (supplier?.[name] as string | null | undefined) ?? "";
  const payout = supplier?.payout ?? {};
  const [country, setCountry] = useState(supplier ? (supplier.address?.country ?? "") : (companyCountry ?? ""));
  const dial = dialOf(country || companyCountry);
  const phoneId = useId(), walletId = useId(), notesId = useId();

  const hasPayout = Object.values(payout).some((x) => typeof x === "string" && x.trim() !== "");

  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      {supplier && <input type="hidden" name="id" value={supplier.id} />}
      {!supplier && !readOnly && <AssistFields form="supplier" />}

      {/* Two sections to a row on a wide window (app/globals.css, .form-sections). */}
      <div className="form-sections">
      <FormSection title="Name and contact" first>
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
          <legend className="sr-only">Name and contact</legend>
          <Field name="name" label="Name" defaultValue={v("name")} required invalid={bad("name")} />
          <Field name="email" label="Email" type="email" defaultValue={v("email")} invalid={bad("email")} />
          <div>
            <label className="field-label" htmlFor={phoneId}>Phone</label>
            <PhoneInput id={phoneId} name="phone" dial={dial} defaultValue={v("phone")} invalid={bad("phone")} />
          </div>
          <Field name="website" label="Website" type="url" defaultValue={v("website")} invalid={bad("website")} placeholder="example.com" />
        </fieldset>
      </FormSection>

      <FormSection title="Address">
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[18px]">
          <legend className="sr-only">Address</legend>
          <Field name="address.line1" label="Address" defaultValue={supplier?.address?.line1 ?? ""} invalid={bad("address.line1")} />
          <Field name="address.line2" label="Address line 2" defaultValue={supplier?.address?.line2 ?? ""} invalid={bad("address.line2")} />
          <Field name="address.city" label="City" defaultValue={supplier?.address?.city ?? ""} invalid={bad("address.city")} />
          <Field name="address.region" label="Region" defaultValue={supplier?.address?.region ?? ""} invalid={bad("address.region")} />
          <Field name="address.postal_code" label="Postal code" defaultValue={supplier?.address?.postal_code ?? ""} invalid={bad("address.postal_code")} />
          <div>
            <label className="field-label" htmlFor="address_country">Country</label>
            <CountrySelect id="address_country" name="address.country" value={country} onChange={setCountry} invalid={bad("address.country")} />
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Terms and currency" hint="What a new bill from them starts with. Each bill can still be changed.">
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
          <legend className="sr-only">Terms and currency</legend>
          <TermsSelect terms={terms} value={supplier?.payment_terms_id} days={supplier?.payment_terms_days} invalid={bad("payment_terms_id")} />
          <div>
            <label className="field-label" htmlFor="currency">Bill currency</label>
            <select className="field" id="currency" name="currency" defaultValue={supplier?.currency ?? ""}>
              <option value="">The company&apos;s currency</option>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <AccountSelect className="sm:col-span-2" id="default_expense_account_id" name="default_expense_account_id" label="Default account for their bills"
            accounts={accounts} above={above} defaultValue={supplier?.default_expense_account_id ?? ""} none="None: choose on each bill"
            choices={COST_ACCOUNT_CHOICES} canAdd={canAddAccount && !readOnly} invalid={bad("default_expense_account_id")}
            hint={<p className="mt-1.5 text-[13px] text-muted">What their bills are for, such as rent or stock. New bill lines start with it. What you owe them always goes to Accounts payable on its own.</p>} />
        </fieldset>
      </FormSection>

      <FormSection title="Tax">
        <fieldset disabled={readOnly}>
          <legend className="sr-only">Tax</legend>
          <div className="max-w-[520px]">
            <Field name="tax_id" label="Tax ID (TIN)" defaultValue={v("tax_id")} invalid={bad("tax_id")} />
          </div>
          <label className="mt-4 flex items-center gap-2.5 text-sm font-semibold">
            <input type="hidden" name={WITHHOLDING_SHOWN} value="1" />
            <input type="checkbox" name="withholding_exempt" defaultChecked={supplier?.withholding_exempt ?? false} className="size-4" /> Exempt from withholding tax
          </label>
          <div className="mt-3 max-w-[520px]">
            <Field name="withholding_exempt_reason" label="Exemption certificate" defaultValue={supplier?.withholding_exempt_reason ?? ""}
              hint="Without one, withholding is deducted when the bill is paid" invalid={bad("withholding_exempt_reason")} />
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Notes">
        <fieldset disabled={readOnly}>
          <legend className="sr-only">Notes</legend>
          <label className="sr-only" htmlFor={notesId}>Notes</label>
          <textarea className={`field min-h-[76px] ${bad("notes") ? "!border-bad" : ""}`} id={notesId} name="notes" maxLength={2000} defaultValue={v("notes")}
            aria-describedby={`${notesId}-hint`} />
          <p id={`${notesId}-hint`} className="mt-1.5 text-[13px] text-muted">For your own records. They are not printed on anything sent to the supplier.</p>
        </fieldset>
      </FormSection>

      {/* Nobody has to fill these in: a supplier saves without them, and they can be added when the first payment is due. */}
      <OptionalSection title="Bank details for paying them" open={hasPayout || bad("payout")}
        hint="Used on bank payment files and cheques. A change here is recorded in the audit log with the old and new details.">
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-[18px]">
          <legend className="sr-only">Bank details for paying them</legend>
          <Field name="payout.bank_name" label="Bank" defaultValue={payout.bank_name ?? ""} invalid={bad("payout.bank_name")} hint="The supplier's own bank" />
          <Field name="payout.account_name" label="Account name" defaultValue={payout.account_name ?? ""} invalid={bad("payout.account_name")} />
          <Field name="payout.account_number" label="Account number" defaultValue={payout.account_number ?? ""} invalid={bad("payout.account_number")} />
          <Field name="payout.mobile_money_provider" label="Mobile money" defaultValue={payout.mobile_money_provider ?? ""} hint="For example telebirr or M-PESA" />
          <div>
            <label className="field-label" htmlFor={walletId}>Wallet number</label>
            <PhoneInput id={walletId} name="payout.mobile_money_number" dial={dial} defaultValue={payout.mobile_money_number ?? ""} invalid={bad("payout.mobile_money_number")} />
          </div>
        </fieldset>
      </OptionalSection>
      </div>

      {/* A new one is an entry page with the save bar (components/entry); on its own page the button stays in place. */}
      {!readOnly && (supplier ? (
        <button type="submit" className="btn btn-primary mt-7 min-w-[180px] justify-center" disabled={pending}>{pending ? "Saving…" : "Save supplier"}</button>
      ) : (
        <EntryBar><button type="submit" data-entry-main="" className="btn btn-primary min-w-[180px] justify-center" disabled={pending}>{pending ? "Saving…" : "Add supplier"}</button></EntryBar>
      ))}
    </ActionForm>
  );
}

/** Archive or restore: an archived supplier leaves the lists, and keeps every bill and record. */
export function ArchiveSupplier({ supplier }: { supplier: Supplier }) {
  const [state, action, pending] = useActionState(setSupplierActive, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="id" value={supplier.id} />
      <input type="hidden" name="is_active" value={supplier.is_active ? "false" : "true"} />
      <button type="submit" className="btn" disabled={pending}>{supplier.is_active ? "Archive supplier" : "Restore supplier"}</button>
    </ActionForm>
  );
}

function Field({ name, label, type = "text", defaultValue = "", required, invalid, hint, placeholder }: {
  name: string; label: string; type?: string; defaultValue?: string; required?: boolean; invalid?: boolean; hint?: string; placeholder?: string;
}) {
  const id = useId();
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <input className={`field ${invalid ? "!border-bad" : ""}`} id={id} name={name} type={type} defaultValue={defaultValue} required={required} placeholder={placeholder}
        aria-invalid={invalid || undefined} aria-describedby={hint ? `${id}-hint` : undefined} />
      {hint && <p id={`${id}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}
