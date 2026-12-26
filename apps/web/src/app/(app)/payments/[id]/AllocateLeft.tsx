"use client";

import { ActionForm } from "@/components/ActionForm";
import { ActionProblem, DialogFooter } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import type { Invoice } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { openElsewhere, type OtherCurrency } from "@/lib/payments";

/**
 * What a payment has not settled yet (a customer's credit, an advance to a supplier), applied to an open invoice or
 * bill: the page's "allocate" action (PageActions), in its pop-up.
 */
export function AllocateLeft({ id, left, documents, made = false, currency, elsewhere = [] }: {
  id: string; left: string; documents: Invoice[]; made?: boolean; currency?: string; elsewhere?: OtherCurrency[];
}) {
  const { action, state, pending } = usePageAction("allocate");
  const noun = made ? "bill" : "invoice";
  if (documents.length === 0) return <NothingOpen made={made} currency={currency} elsewhere={elsewhere} />;
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={id} />
      <div>
        <label className="field-label" htmlFor="document_id">{made ? "Bill" : "Invoice"}</label>
        <select className="field" id="document_id" name="document_id" required>
          {documents.map((d) => <option key={d.id} value={d.id}>{d.number} · {made ? "to pay" : "owes"} {formatAmount(d.amount_due)}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="alloc_amount">Amount</label>
        <input className={`field num ${state?.fields?.amount ? "!border-bad" : ""}`} id="alloc_amount" name="amount" inputMode="decimal" defaultValue={left} required />
      </div>
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Applying…" : `Apply to the ${noun}`}</button>
      </DialogFooter>
    </ActionForm>
  );
}

/**
 * Nothing open in the payment's currency for what is left of it. When something is open in another currency, says
 * so: the payment's credit (or advance) applies only in its own. Also on the payment's page, where no button opens this.
 */
export function NothingOpen({ made = false, currency, elsewhere = [] }: { made?: boolean; currency?: string; elsewhere?: OtherCurrency[] }) {
  const noun = made ? "bill" : "invoice";
  if (currency && elsewhere.length > 0) {
    return <p className="text-sm text-muted">No open {noun} in {currency} yet. {openElsewhere(elsewhere)}; {made ? "an advance" : "a payment's credit"} applies only in its own currency.</p>;
  }
  return <p className="text-sm text-muted">No open {noun} in this currency yet. {made ? "The advance waits for the next bill." : "The credit waits for the next invoice."}</p>;
}
