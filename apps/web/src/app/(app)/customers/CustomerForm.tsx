"use client";

import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { AssistFields } from "@/components/FormDrafts";
import { useActionState, useId, useState } from "react";
import { CountrySelect } from "@/components/CountrySelect";
import { FormSection } from "@/components/FormSection";
import { PhoneInput } from "@/components/PhoneInput";
import { dialOf } from "@/lib/countries";
import { TermsSelect } from "@/components/TermsSelect";
import type { Customer, PaymentTerm } from "@/lib/api";
import { DELIVERY_SAME, EXEMPT_SHOWN } from "@/lib/customers";
import { CURRENCIES } from "@/lib/decimal";
import type { FormState } from "@/lib/forms";
import { createCustomer, saveCustomer, setCustomerActive } from "./actions";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** New customer (no `customer`) or edit. Read-only when the role cannot edit; the API checks again. */
export function CustomerForm({ customer, readOnly = false, priceLists = [], terms = [], companyCountry }: {
  customer?: Customer; readOnly?: boolean; priceLists?: { id: string; name: string; currency: string }[]; terms?: PaymentTerm[];
  /** The company's own country: a new customer's, until another is picked, and the phone's code without one. */
  companyCountry?: string;
}) {
  const [state, action, pending] = useActionState(customer ? saveCustomer : createCustomer, undefined);
  const bad = (name: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === name || k.startsWith(`${name}.`)));
  const v = (name: keyof Customer) => (customer?.[name] as string | null | undefined) ?? "";
  const [country, setCountry] = useState(customer ? (customer.address?.country ?? "") : (companyCountry ?? ""));
  const phoneId = useId(), notesId = useId();
  // The goods go to the billing address unless the customer has a delivery address of their own.
  const delivery = customer?.delivery_address;
  const ownDelivery = Boolean(delivery && Object.values(delivery).some((x) => typeof x === "string" && x.trim() !== ""));
  const [sameAddress, setSameAddress] = useState(!ownDelivery);
  const [deliveryCountry, setDeliveryCountry] = useState(delivery?.country ?? "");

  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      {customer && <input type="hidden" name="id" value={customer.id} />}
      {!customer && !readOnly && <AssistFields form="customer" />}

      {/* Two sections to a row on a wide window (app/globals.css, .form-sections). */}
      <div className="form-sections">
      <FormSection title="Name and contact" first>
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
          <legend className="sr-only">Name and contact</legend>
          <Field name="name" label="Name" defaultValue={v("name")} required invalid={bad("name")} />
          <Field name="email" label="Email" type="email" defaultValue={v("email")} invalid={bad("email")} />
          <div>
            <label className="field-label" htmlFor={phoneId}>Phone</label>
            <PhoneInput id={phoneId} name="phone" dial={dialOf(country || companyCountry)} defaultValue={v("phone")} invalid={bad("phone")} />
          </div>
          <Field name="website" label="Website" type="url" defaultValue={v("website")} invalid={bad("website")} placeholder="example.com" />
        </fieldset>
      </FormSection>

      <FormSection title="Billing address">
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[18px]">
          <legend className="sr-only">Billing address</legend>
          <Field name="address.line1" label="Address" defaultValue={customer?.address?.line1 ?? ""} invalid={bad("address.line1")} />
          <Field name="address.line2" label="Address line 2" defaultValue={customer?.address?.line2 ?? ""} invalid={bad("address.line2")} />
          <Field name="address.city" label="City" defaultValue={customer?.address?.city ?? ""} invalid={bad("address.city")} />
          <Field name="address.region" label="Region" defaultValue={customer?.address?.region ?? ""} invalid={bad("address.region")} />
          <Field name="address.postal_code" label="Postal code" defaultValue={customer?.address?.postal_code ?? ""} invalid={bad("address.postal_code")} />
          <div>
            <SelectLabel id="address_country" label="Country" />
            <CountrySelect id="address_country" name="address.country" value={country} onChange={setCountry} invalid={bad("address.country")} />
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Delivery address" hint="Where their goods go. A new invoice starts its Ship to with it.">
        <fieldset disabled={readOnly}>
          <legend className="sr-only">Delivery address</legend>
          <label className="flex items-center gap-2.5 text-sm font-semibold">
            <input type="checkbox" data-state="" name={DELIVERY_SAME} value="1" checked={sameAddress} onChange={(e) => setSameAddress(e.target.checked)} className="size-4" /> Same as billing address
          </label>
          {/* Ticked: no address of their own is kept (customerBody clears it), and Ship to follows the billing address.
              The fields stay in the page, out of sight, so what was typed comes back when the box is unticked again
              and when an unfinished form is opened again. */}
          <div hidden={sameAddress}>
            <div className="mt-4 grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[18px]">
              <Field name="delivery_address.line1" label="Address" defaultValue={delivery?.line1 ?? ""} invalid={bad("delivery_address.line1")} />
              <Field name="delivery_address.line2" label="Address line 2" defaultValue={delivery?.line2 ?? ""} invalid={bad("delivery_address.line2")} />
              <Field name="delivery_address.city" label="City" defaultValue={delivery?.city ?? ""} invalid={bad("delivery_address.city")} />
              <Field name="delivery_address.region" label="Region" defaultValue={delivery?.region ?? ""} invalid={bad("delivery_address.region")} />
              <Field name="delivery_address.postal_code" label="Postal code" defaultValue={delivery?.postal_code ?? ""} invalid={bad("delivery_address.postal_code")} />
              <div>
                <SelectLabel id="delivery_country" label="Country" />
                <CountrySelect id="delivery_country" name="delivery_address.country" value={deliveryCountry || country} onChange={setDeliveryCountry} invalid={bad("delivery_address.country")} />
              </div>
            </div>
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Terms and currency" hint="What a new invoice for them starts with. Each invoice can still be changed.">
        <fieldset disabled={readOnly} className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-[18px]">
          <legend className="sr-only">Terms and currency</legend>
          <TermsSelect terms={terms} value={customer?.payment_terms_id} days={customer?.payment_terms_days} invalid={bad("payment_terms_id")} />
          <Field name="credit_limit" label="Credit limit" defaultValue={customer?.credit_limit ?? ""} hint="Empty means no limit. Going over it warns, it does not block." invalid={bad("credit_limit")} />
          <div>
            <SelectLabel id="currency" label="Invoice currency" />
            <select className="field" id="currency" name="currency" defaultValue={customer?.currency ?? ""}>
              <option value="">The company&apos;s currency</option>
              {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {(priceLists.length > 0 || customer?.price_list_id) && (
            <div>
              <SelectLabel id="price_list_id" label="Price list" />
              <select className="field" id="price_list_id" name="price_list_id" defaultValue={customer?.price_list_id ?? ""}>
                <option value="">None (each product&apos;s own price)</option>
                {priceLists.map((l) => <option key={l.id} value={l.id}>{l.name} ({l.currency})</option>)}
                {customer?.price_list_id && !priceLists.some((l) => l.id === customer.price_list_id) && <option value={customer.price_list_id}>A list no longer in use</option>}
              </select>
            </div>
          )}
        </fieldset>
      </FormSection>

      <FormSection title="Tax">
        <fieldset disabled={readOnly}>
          <legend className="sr-only">Tax</legend>
          <div className="max-w-[520px]">
            <Field name="tax_id" label="Tax ID (TIN)" defaultValue={v("tax_id")} invalid={bad("tax_id")} />
          </div>
          <label className="mt-4 flex items-center gap-2.5 text-sm font-semibold">
            <input type="hidden" name={EXEMPT_SHOWN} value="1" />
            <input type="checkbox" name="tax_exempt" defaultChecked={customer?.tax_exempt ?? false} className="size-4" /> Exempt from VAT
          </label>
          <div className="mt-3 max-w-[520px]">
            <Field name="tax_exempt_reason" label="Reason for the exemption" defaultValue={customer?.tax_exempt_reason ?? ""} hint="For example the certificate number" invalid={bad("tax_exempt_reason")} />
          </div>
        </fieldset>
      </FormSection>

      <FormSection title="Notes">
        <fieldset disabled={readOnly}>
          <legend className="sr-only">Notes</legend>
          <label className="sr-only" htmlFor={notesId}>Notes</label>
          <textarea className={`field min-h-[76px] ${bad("notes") ? "!border-bad" : ""}`} id={notesId} name="notes" maxLength={2000} defaultValue={v("notes")}
            aria-describedby={`${notesId}-hint`} />
          <p id={`${notesId}-hint`} className="mt-1.5 text-[13px] text-muted">For your own records. They are not printed on anything sent to the customer.</p>
        </fieldset>
      </FormSection>
      </div>

      {/* A new one is an entry page with the save bar (components/entry); on its own page the button stays in place. */}
      {!readOnly && (customer ? (
        <button type="submit" className="btn btn-primary mt-7 min-w-[180px] justify-center" disabled={pending}>{pending ? "Saving…" : "Save customer"}</button>
      ) : (
        <EntryBar><button type="submit" data-entry-main="" className="btn btn-primary min-w-[180px] justify-center" disabled={pending}>{pending ? "Saving…" : "Add customer"}</button></EntryBar>
      ))}
    </ActionForm>
  );
}

/** Archive or restore: an archived customer leaves the lists, and keeps every invoice and record. */
export function ArchiveCustomer({ customer }: { customer: Customer }) {
  const [state, action, pending] = useActionState(setCustomerActive, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="id" value={customer.id} />
      <input type="hidden" name="is_active" value={customer.is_active ? "false" : "true"} />
      <button type="submit" className="btn" disabled={pending}>{customer.is_active ? "Archive customer" : "Restore customer"}</button>
    </ActionForm>
  );
}

function SelectLabel({ id, label }: { id: string; label: string }) {
  return <label className="field-label" htmlFor={id}>{label}</label>;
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
