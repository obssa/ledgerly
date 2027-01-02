"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";

import { useActionState, useState } from "react";
import { Dt } from "@/components/Dt";
import type { PostDatedCheques } from "@/lib/api";
import { todayIn } from "@/lib/dates";
import { parse, toString } from "@/lib/decimal";
import { formatMoney } from "@/lib/format";
import { PaymentRateFields, usePaymentRate } from "@/components/PaymentRate";
import type { FormState } from "@/lib/forms";
import { cancelPostDatedCheque, presentPostDatedCheque, recordPostDatedCheque } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { LineText } from "@/components/LineText";

type Option = { id: string; name: string };

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  if (state?.fields) return <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] text-bad">{Object.values(state.fields).flat().join(" ")}</p>;
  return null;
}

/** A cheque received from a customer, or written to a supplier, dated later than today. */
export function RecordPostDatedCheque({ customers, suppliers, banks, currencies, canReceive, canPay }: {
  customers: Option[]; suppliers: Option[]; banks: { id: string; code: string; name: string }[]; currencies: string[]; canReceive: boolean; canPay: boolean;
}) {
  const [state, action, pending] = useActionState(recordPostDatedCheque, undefined);
  const [direction, setDirection] = useState<"in" | "out">(canReceive ? "in" : "out");
  const people = direction === "in" ? customers : suppliers;
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-2.5">
      <Message state={state} />
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="field-label">The cheque</legend>
        {canReceive && <label className="flex items-center gap-2"><input type="radio" data-state="" name="direction" value="in" checked={direction === "in"} onChange={() => setDirection("in")} className="accent-brand" /> Received from a customer</label>}
        {canPay && <label className="flex items-center gap-2"><input type="radio" data-state="" name="direction" value="out" checked={direction === "out"} onChange={() => setDirection("out")} className="accent-brand" /> Written to a supplier</label>}
      </fieldset>
      <div>
        <label className="field-label" htmlFor="pdc_contact">{direction === "in" ? "Customer" : "Supplier"}</label>
        <select className="field" id="pdc_contact" name="contact_id" key={direction} required>
          <option value="">Choose…</option>
          {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="pdc_account">{direction === "in" ? "To be banked in" : "Drawn on"}</label>
        <select className="field" id="pdc_account" name="account_id" required>
          <AccountOptions accounts={banks} />
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <div><label className="field-label" htmlFor="pdc_number">Cheque number</label><input className="field num w-[140px]" id="pdc_number" name="cheque_number" maxLength={20} required /></div>
        {direction === "in" && <div className="min-w-[150px] flex-1"><label className="field-label" htmlFor="pdc_bank">Their bank</label><input className="field" id="pdc_bank" name="drawn_on" maxLength={80} /></div>}
      </div>
      <div className="flex flex-wrap gap-2">
        <div><label className="field-label" htmlFor="pdc_handed">{direction === "in" ? "Received on" : "Written on"}</label><DateInput className="field" id="pdc_handed" name="handed_on" defaultValue={today} max={today} required /></div>
        <div><label className="field-label" htmlFor="pdc_date">Dated</label><DateInput className="field" id="pdc_date" name="cheque_date" min={today} required /></div>
      </div>
      <div className="flex flex-wrap gap-2">
        <div>
          <label className="field-label" htmlFor="pdc_currency">Currency</label>
          <select className="field" id="pdc_currency" name="currency" defaultValue={currencies[0]} required>{currencies.map((c) => <option key={c} value={c}>{c}</option>)}</select>
        </div>
        <div><label className="field-label" htmlFor="pdc_amount">Amount</label><input className="field num w-[140px]" id="pdc_amount" name="amount" inputMode="decimal" required /></div>
      </div>
      <div><label className="field-label" htmlFor="pdc_note">Note</label><LineText className="field" id="pdc_note" name="note" maxLength={300} /></div>
      <div><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Recording…" : "Record the cheque"}</button></div>
      <p className="text-[13px] text-muted">It is held, not booked, until its date. A cheque dated today or earlier is recorded as a payment received or made.</p>
    </ActionForm>
  );
}

type Cheque = PostDatedCheques["data"][number];

/** The cheque spread over the open documents, oldest due first, as far as it goes: what the form starts with. */
function firstFill(amount: string, docs: Cheque["open_documents"]): Record<string, string> {
  let left = parse(amount);
  const out: Record<string, string> = {};
  for (const d of docs) {
    const take = left < parse(d.amount_due) ? left : parse(d.amount_due);
    out[d.id] = take > 0n ? toString(take) : "";
    left -= take;
  }
  return out;
}

/**
 * A cheque in another currency through an account in the company's: the rate it is booked at today, filled in, and
 * what the account moves at it (or typed from the bank slip, and the rate follows), as on any such payment.
 */
function ChequeRate({ cheque, base }: { cheque: Cheque; base: string }) {
  const rate = usePaymentRate({ base, currency: cheque.currency, date: todayIn(), amount: cheque.amount, cross: true });
  return <PaymentRateFields r={rate} base={base} currency={cheque.currency} amount={cheque.amount} verb={cheque.direction === "in" ? "received" : "paid"} accountName={cheque.account.name} />;
}

/**
 * Present a held cheque on or after its date, applied to the customer's invoices (received) or the supplier's bills
 * (written) chosen here; or cancel it with a reason.
 */
export function ChequeStep({ cheque }: { cheque: Cheque }) {
  const [presented, present, presenting] = useActionState(presentPostDatedCheque, undefined);
  const [cancelled, cancel, cancelling] = useActionState(cancelPostDatedCheque, undefined);
  const { id, due, open_documents: docs } = cheque;
  const [fill] = useState(() => firstFill(cheque.amount, docs));
  const noun = cheque.direction === "in" ? "invoice" : "bill";
  return (
    <div className="grid gap-1.5">
      <Message state={presented} />
      <Message state={cancelled} />
      {due && (
        <ActionForm action={present} state={presented} pending={presenting} className="grid gap-1.5">
          <input type="hidden" name="id" value={id} />
          {docs.length > 0 ? (
            <fieldset className="grid gap-1 text-[12.5px]">
              <legend className="field-label">Apply it to</legend>
              {docs.map((d) => (
                <label key={d.id} className="flex items-center justify-between gap-2">
                  <span>
                    <span className="num font-semibold">{d.reference ?? d.number}</span>
                    <span className="block text-muted">{d.due_date ? <>Due <Dt v={d.due_date} /></> : <Dt v={d.issue_date} />} · owes <span className="num">{formatMoney(d.amount_due, cheque.currency)}</span></span>
                  </span>
                  <input className="field num w-[110px] text-right text-[13px]" name={`alloc:${d.id}`} inputMode="decimal" defaultValue={fill[d.id]}
                    aria-label={`Amount applied to ${d.reference ?? d.number}`} />
                </label>
              ))}
              <span className="text-muted">What is not applied stays on the payment, to apply later.</span>
            </fieldset>
          ) : (
            <p className="text-[12.5px] text-muted">No open {noun} of theirs in {cheque.currency}: the payment stays unapplied until you apply it.</p>
          )}
          {cheque.through_currency && <ChequeRate cheque={cheque} base={cheque.through_currency} />}
          <button type="submit" className="btn btn-primary !py-1 text-[13px]" disabled={presenting}>{presenting ? "Presenting…" : "Present"}</button>
        </ActionForm>
      )}
      <details>
        <summary className="cursor-pointer text-[12px] text-muted">Cancel</summary>
        <ActionForm action={cancel} state={cancelled} pending={cancelling} className="mt-1 grid gap-1">
          <input type="hidden" name="id" value={id} />
          <LineText className="field text-[13px]" name="reason" placeholder="Returned to the customer" maxLength={300} required aria-label="Why it is cancelled" />
          <button type="submit" className="btn !py-1 text-[13px]" disabled={cancelling}>Cancel the cheque</button>
        </ActionForm>
      </details>
    </div>
  );
}
