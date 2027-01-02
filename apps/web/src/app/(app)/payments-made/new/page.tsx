import Link from "@/components/Link";
import { EntryPage } from "@/components/entry/EntryPage";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getPayOptions, getTransactionDraft } from "@/lib/data";
import { field } from "@/lib/transactionDrafts";
import { PayForm } from "./PayForm";
import { CreditsAvailable } from "@/components/CreditsAvailable";
import { SavedNote } from "@/components/entry/SavedNote";

export const metadata = { title: "Pay bills" };

/**
 * Step 1 picks the supplier (a plain GET form, so it works without JavaScript); step 2 records the payment. With
 * ?draft=, a payment saved as a draft (E2) opens again for its supplier, as it was saved. With ?currency= (Pay many
 * bills links here for bills in another currency), a new payment opens in that currency when the supplier may be paid in it.
 */
export default async function PayBillsPage({ searchParams }: PageProps<"/payments-made/new">) {
  const q = await searchParams;
  const { supplier, draft: draftId, currency } = q;
  const asked = typeof currency === "string" ? currency : null;
  const found = typeof draftId === "string" ? await getTransactionDraft(draftId) : null;
  const saved = found?.kind === "pay_bills" ? found : null;
  const who = typeof supplier === "string" ? supplier : field(saved?.payload, "contact_id") ?? null;
  const options = await getPayOptions(who);
  // The draft is for the supplier shown: choosing another starts a new payment.
  const draft = saved && field(saved.payload, "contact_id") === options.supplier?.id ? saved : null;

  return (
    <EntryPage>
      <PageTitle title={draft ? <>Pay bills <Pill>Draft</Pill></> : "Pay bills"}
        actions={<Link href={`/payments-made/scheduled/new${options.supplier ? `?supplier=${encodeURIComponent(options.supplier.id)}` : ""}`} className="btn">Schedule for a later day</Link>} />
      {/* After Save and new: the payment just recorded, with a link to it. */}
      <SavedNote kind="payment_made" query={q} />
      <Card className="mb-4" label="Supplier">
        <form className="flex flex-wrap items-end gap-2.5">
          <div className="min-w-[240px] max-w-[36rem] flex-1">
            <label className="field-label" htmlFor="supplier">Supplier</label>
            <select className="field" id="supplier" name="supplier" defaultValue={options.supplier?.id ?? ""}>
              <option value="">Choose a supplier</option>
              {options.suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>
          <button type="submit" data-assist="show-open" className="btn">Show open bills</button>
        </form>
      </Card>
      {/* 141: credits held with the supplier, used on the bills before any money is paid. */}
      {options.supplier && options.openItems && !options.demo && <CreditsAvailable items={options.openItems} />}
      {/* Not keyed by what is owed: after a credit is applied the list is drawn again with what is left, and the form
          keeps everything typed in it (each amount by the id of its row). */}
      {options.supplier && <PayForm key={`${options.supplier.id}-${draft?.id ?? "new"}-${asked ?? ""}`} options={{ ...options, supplier: options.supplier }} draft={draft} askedCurrency={asked} />}
    </EntryPage>
  );
}
