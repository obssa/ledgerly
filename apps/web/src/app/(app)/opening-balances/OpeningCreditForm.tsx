"use client";
import { Dt } from "@/components/Dt";
import { ActionForm } from "@/components/ActionForm";

import { useActionState, useState } from "react";
import { enterOpeningCredit } from "./actions";

type Option = { id: string; name: string };

/**
 * One opening credit: what a customer had paid or been credited beyond their invoices, or an advance a supplier held,
 * on the conversion date. Who and how much; it waits on their account as not applied.
 */
export function OpeningCreditForm({ conversionDate, customers, suppliers, currencies }: {
  conversionDate: string; customers: Option[]; suppliers: Option[]; currencies: string[];
}) {
  const [state, action, pending] = useActionState(enterOpeningCredit, undefined);
  const [side, setSide] = useState<"receivable" | "payable">("receivable");
  const bad = (name: string) => (state?.fields?.[name] ? "!border-bad" : "");
  const payable = side === "payable";
  const people = payable ? suppliers : customers;
  const who = payable ? "credit_supplier_id" : "credit_customer_id";

  return (
    <ActionForm action={action} state={state} pending={pending} className="mt-4 grid gap-3 rounded-xl border border-line p-3">
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="field-label">Bring in</legend>
        {(["receivable", "payable"] as const).map((t) => (
          <label key={t} className="flex items-center gap-2">
            <input type="radio" data-state="" name="side" value={t} checked={side === t} onChange={() => setSide(t)} className="accent-brand" />
            {t === "receivable" ? "A customer's credit" : "An advance paid to a supplier"}
          </label>
        ))}
      </fieldset>
      <div className="flex flex-wrap gap-2.5">
        <div className="min-w-[220px] flex-1">
          <label className="field-label" htmlFor={who}>{payable ? "Supplier" : "Customer"}</label>
          <select className={`field ${bad(who)}`} id={who} name={who} key={side} required>
            <option value="">Choose…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="credit_currency">Currency</label>
          <select className={`field ${bad("credit_currency")}`} id="credit_currency" name="credit_currency" defaultValue={currencies[0]} required>
            {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="credit_amount">Not applied on <Dt v={conversionDate} /></label>
          <input className={`field num ${bad("credit_amount")}`} id="credit_amount" name="credit_amount" inputMode="decimal" required />
        </div>
      </div>
      <div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Bringing in…" : payable ? "Bring in the advance" : "Bring in the credit"}</button>
      </div>
    </ActionForm>
  );
}
