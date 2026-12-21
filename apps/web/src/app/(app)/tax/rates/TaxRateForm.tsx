"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";

import { useActionState } from "react";
import { todayIn } from "@/lib/dates";
import { RATE_KINDS } from "@/lib/tax";
import { addTaxRate } from "../actions";

/**
 * A new tax rate: its code, name and kind, the rate as a percentage, and the day it takes effect. 164: once reverse
 * charge is switched on, a VAT rate can be one for services bought from abroad.
 */
export function TaxRateForm({ reverseCharge = false }: { reverseCharge?: boolean }) {
  const [state, action, pending] = useActionState(addTaxRate, undefined);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3">
      {state?.error && <p role="alert" className="col-span-full rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="col-span-full rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <div>
        <label className="field-label" htmlFor="rate-code">Code</label>
        <input className={`field ${bad("code") ? "!border-bad" : ""}`} id="rate-code" name="code" maxLength={20} required pattern="[A-Za-z0-9_]+" placeholder="TOT2"
          aria-describedby="rate-code-hint" />
        <p id="rate-code-hint" className="mt-1.5 text-[13px] text-muted">Letters, digits and _; saved in capitals.</p>
      </div>
      <div>
        <label className="field-label" htmlFor="rate-name">Name</label>
        <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="rate-name" name="name" maxLength={80} required placeholder="Turnover tax 2%" />
      </div>
      <div>
        <label className="field-label" htmlFor="rate-kind">Kind</label>
        <select className={`field ${bad("kind") ? "!border-bad" : ""}`} id="rate-kind" name="kind" required defaultValue="tot">
          {Object.entries(RATE_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="rate-rate">Rate (%)</label>
        <input className={`field num ${bad("rate") ? "!border-bad" : ""}`} id="rate-rate" name="rate" inputMode="decimal" data-format="off" required placeholder="2" />
      </div>
      <div>
        <label className="field-label" htmlFor="rate-from">Takes effect on</label>
        <DateInput className={`field ${bad("effective_from") ? "!border-bad" : ""}`} id="rate-from" name="effective_from" defaultValue={todayIn()} required />
      </div>
      {reverseCharge && (
        <label className="col-span-full flex items-start gap-2.5 text-sm" htmlFor="rate-reverse">
          <input type="checkbox" id="rate-reverse" name="reverse_charge" className="mt-0.5 size-4" />
          <span>Reverse charge: VAT on services bought from abroad
            <span className="block text-[13px] text-muted">VAT kind only. The supplier is owed the price; your company owes the VAT and, when registered, reclaims it. Use it on bills and expenses.</span>
          </span>
        </label>
      )}
      <div className="col-span-full"><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add rate"}</button></div>
    </ActionForm>
  );
}
