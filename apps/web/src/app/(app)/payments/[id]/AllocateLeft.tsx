"use client";

import { ActionForm } from "@/components/ActionForm";
import { ActionProblem, DialogFooter } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import type { Invoice } from "@/lib/api";
import { openElsewhere, type OtherCurrency } from "@/lib/payments";
import { ApplyAmountFields, useApplyAmount } from "@/components/ApplyAmount";

/**
 * What a payment has not settled yet (a customer's credit, an advance to a supplier), applied to an open invoice or
 * bill: the page's "allocate" action (PageActions), in its pop-up. The amount is held while typing to what is left and
 * to what the chosen document owes (components/ApplyAmount.tsx).
 */
export function AllocateLeft({ id, left, documents, made = false, currency, elsewhere = [] }: {
  id: string; left: string; documents: Invoice[]; made?: boolean; currency?: string; elsewhere?: OtherCurrency[];
}) {
  const { action, state, pending } = usePageAction("allocate");
  const noun = made ? "bill" : "invoice";
  const apply = useApplyAmount(documents, left, noun);
  if (documents.length === 0) return <NothingOpen made={made} currency={currency} elsewhere={elsewhere} />;
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={id} />
      <ApplyAmountFields a={apply} documents={documents} noun={noun} selectName="document_id" selectId="document_id" amountId="alloc_amount" currency={currency}
        invalid={Boolean(state?.fields?.amount)} />
      <DialogFooter cancelDisabled={pending}>
        <button type="submit" className="btn btn-primary" disabled={pending || Boolean(apply.problem)}>{pending ? "Applying…" : `Apply to the ${noun}`}</button>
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
