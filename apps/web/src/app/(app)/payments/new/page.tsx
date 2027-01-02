import { EntryPage } from "@/components/entry/EntryPage";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getReceiveOptions, getTransactionDraft } from "@/lib/data";
import { field } from "@/lib/transactionDrafts";
import { PaymentForm } from "./PaymentForm";
import { CreditsAvailable } from "@/components/CreditsAvailable";
import { SavedNote } from "@/components/entry/SavedNote";

export const metadata = { title: "Receive a payment" };

/**
 * Step 1 picks the customer (a plain GET form, so it works without JavaScript); step 2 records the payment. With
 * ?draft=, a payment saved as a draft (E2) opens again for its customer, as it was saved. With ?currency=, a new payment
 * opens in that currency when the customer may be paid in it.
 */
export default async function ReceivePaymentPage({ searchParams }: PageProps<"/payments/new">) {
  const q = await searchParams;
  const { customer, draft: draftId, currency } = q;
  const asked = typeof currency === "string" ? currency : null;
  const found = typeof draftId === "string" ? await getTransactionDraft(draftId) : null;
  const saved = found?.kind === "receive_payment" ? found : null;
  const who = typeof customer === "string" ? customer : field(saved?.payload, "contact_id") ?? null;
  const options = await getReceiveOptions(who);
  // The draft is for the customer shown: choosing another starts a new payment.
  const draft = saved && field(saved.payload, "contact_id") === options.customer?.id ? saved : null;

  return (
    <EntryPage>
      <PageTitle title={draft ? <>Receive a payment <Pill>Draft</Pill></> : "Receive a payment"} />
      {/* After Save and new: the payment just recorded, with a link to it. */}
      <SavedNote kind="payment" query={q} />
      <Card className="mb-4" label="Customer">
        <form className="flex flex-wrap items-end gap-2.5">
          <div className="min-w-[240px] max-w-[36rem] flex-1">
            <label className="field-label" htmlFor="customer">Customer</label>
            <select className="field" id="customer" name="customer" defaultValue={options.customer?.id ?? ""}>
              <option value="">Choose a customer</option>
              {options.customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
          <button type="submit" data-assist="show-open" className="btn">Show open invoices</button>
        </form>
      </Card>
      {/* 141: the customer's credits, used on the invoices before any money is received. */}
      {options.customer && options.openItems && !options.demo && <CreditsAvailable items={options.openItems} />}
      {/* Not keyed by what is owed: after a credit is applied the list is drawn again with what is left, and the form
          keeps everything typed in it (each amount by the id of its row). */}
      {options.customer && <PaymentForm key={`${options.customer.id}-${draft?.id ?? "new"}-${asked ?? ""}`} options={{ ...options, customer: options.customer }} draft={draft} askedCurrency={asked} />}
    </EntryPage>
  );
}
