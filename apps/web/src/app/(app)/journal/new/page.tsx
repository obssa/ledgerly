import { Card, PageTitle } from "@/components/ui";
import { getJournalOptions, getNextJournalReference } from "@/lib/data";
import { JournalForm } from "../JournalForms";

export const metadata = { title: "New journal entry" };

/** Module 6: post a manual journal entry (an accrual, a correction, a reclassification). */
export default async function NewJournalPage({ searchParams }: PageProps<"/journal/new">) {
  const { saved } = await searchParams;
  const [options, next] = await Promise.all([getJournalOptions(), getNextJournalReference()]);

  return (
    <>
      <PageTitle title="Journal entry" />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <Card label="Entry">
          {/* A fresh form after "Save and new": the key drops what the last one held. */}
          <JournalForm key={typeof saved === "string" ? saved : "new"} options={options} nextReference={next ?? ""} saved={typeof saved === "string" ? saved : undefined} />
          <p className="mt-4 text-[13px] text-muted">
            Receivables, payables, stock, undeposited funds and retained earnings are kept by their documents and are not offered here:
            correct them with a credit note, a stock adjustment or a deposit.
          </p>
        </Card>
      )}
    </>
  );
}
