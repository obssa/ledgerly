import { Card, PageTitle, Pill } from "@/components/ui";
import { getJournalOptions, getNextJournalReference, getTransactionDraft } from "@/lib/data";
import { JournalForm } from "../JournalForms";
import { FormValue } from "@/components/entry/FormValue";
import { ImportLinesButton } from "../ImportLines";

export const metadata = { title: "New journal entry" };

/**
 * Module 6: post a manual journal entry (an accrual, a correction, a reclassification). With ?draft=, a journal saved as
 * a draft (E2) opens again as it was saved. Import lines, in the title bar beside Close, brings one journal's lines in
 * from Excel, a CSV file or pasted rows (30 Dec 2026).
 */
export default async function NewJournalPage({ searchParams }: PageProps<"/journal/new">) {
  const { saved, draft: draftId } = await searchParams;
  const [options, next, found] = await Promise.all([getJournalOptions(), getNextJournalReference(),
    typeof draftId === "string" ? getTransactionDraft(draftId) : null]);
  const draft = found?.kind === "journal" ? found : null;

  return (
    <>
      <PageTitle title={<>Journal entry <FormValue field="reference" initial={next ?? ""} />{draft && <> <Pill>Draft</Pill></>}</>}
        actions={options ? <ImportLinesButton /> : undefined} />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <Card label="Entry">
          {/* A fresh form after "Save and new": the key drops what the last one held. */}
          <JournalForm key={draft ? `draft-${draft.id}` : typeof saved === "string" ? saved : "new"} options={options} nextReference={next ?? ""}
            saved={typeof saved === "string" ? saved : undefined} draft={draft} />
          <p className="mt-4 text-[13px] text-muted">
            A line on Accounts receivable or Accounts payable needs the customer or supplier under Name: it goes on their account as an
            open item and is not applied to an invoice or a bill by itself. Stock, undeposited funds, retained earnings and the
            sub-accounts of receivables and payables are kept by their documents and are not offered here: correct them with a
            credit note, a stock adjustment or a deposit.
          </p>
        </Card>
      )}
    </>
  );
}
