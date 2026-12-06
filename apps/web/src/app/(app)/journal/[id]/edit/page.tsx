import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { getJournalEntry, getJournalOptions } from "@/lib/data";
import { JournalForm } from "../../JournalForms";

export const metadata = { title: "Edit journal entry" };

/**
 * Module 6: edit a posted manual journal. Saving reverses it on its date and posts the corrected journal, keeping this
 * version in its history with the reason; above the approval limit the edit waits for approval.
 */
export default async function EditJournalPage({ params }: PageProps<"/journal/[id]/edit">) {
  const { id } = await params;
  const [entry, options] = await Promise.all([getJournalEntry(id), getJournalOptions()]);
  if (!entry) notFound();
  const title = <>Edit entry <span className="num">#{entry.number}</span>{entry.reference ? <> · Journal no. <span className="num">{entry.reference}</span></> : null}</>;

  return (
    <>
      <PageTitle crumbs={<Link href={`/journal/${encodeURIComponent(entry.id)}`}>Entry #{entry.number}</Link>} title={title} />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p> : !entry.can.edit ? (
        <Card label="Not editable">
          <p className="text-[14px]">{entry.edit_blocked ?? (entry.source_type === "manual" ? "This journal cannot be edited." : `This entry was made by a ${entry.source_label}: correct it there.`)}</p>
          {entry.replaced_by && (
            <p className="mt-2 text-[14px]">It was edited: <Link href={`/journal/${encodeURIComponent(entry.replaced_by.id)}`} className="font-semibold text-brand hover:underline">open the journal as it stands (entry #{entry.replaced_by.number})</Link>.</p>
          )}
        </Card>
      ) : (
        <Card label="Entry">
          <JournalForm options={options} entry={entry} />
        </Card>
      )}
    </>
  );
}
