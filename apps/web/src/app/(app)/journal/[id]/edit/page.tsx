import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { getCompanyDay, getJournalEntry, getJournalOptions, getNextJournalReference } from "@/lib/data";
import { trackedColumns } from "@/lib/trackedColumns";
import { parseAcknowledged } from "@/lib/editWarnings";
import { entryLabel } from "@/lib/journal";
import { JournalForm } from "../../JournalForms";

export const metadata = { title: "Edit journal entry" };

/**
 * Module 6: edit a posted manual journal. Saving keeps its number and shows the new figures; the version before stays
 * in its history with the reason, and no reversal shows anywhere; above the approval limit the edit waits for approval.
 */
export default async function EditJournalPage({ params, searchParams }: PageProps<"/journal/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [entry, options, day] = await Promise.all([getJournalEntry(id), getJournalOptions(), getCompanyDay()]);
  if (!entry) notFound();
  // An earlier version is never edited: the edit is of the journal as it stands.
  if (entry.standing) redirect(`/journal/${encodeURIComponent(entry.standing.id)}/edit`);
  // An older journal without a number of its own is given the next one as it is edited; one with a number keeps it.
  const next = entry.reference ? undefined : (await getNextJournalReference()) ?? undefined;
  const title = <>Edit journal <span className="num">{entryLabel(entry)}</span></>;

  return (
    <>
      <PageTitle crumbs={<Link href={`/journal/${encodeURIComponent(entry.id)}`} className="num">{entryLabel(entry)}</Link>} title={title}
        actions={options && entry.can.edit ? <CustomizeFormLink section="form-columns" /> : undefined} />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p> : !entry.can.edit ? (
        <Card label="Not editable">
          <p className="text-[14px]">{entry.edit_blocked ?? (entry.source_type === "manual" ? "This journal cannot be edited." : `This entry was made by a ${entry.source_label}: correct it there.`)}</p>
          {entry.replaced_by && (
            <p className="mt-2 text-[14px]">It was edited: <Link href={`/journal/${encodeURIComponent(entry.replaced_by.id)}`} className="font-semibold text-brand hover:underline">open the journal as it stands ({entryLabel(entry.replaced_by)})</Link>.</p>
          )}
        </Card>
      ) : (
        <Card label="Entry">
          <JournalForm options={options} entry={entry} nextReference={next} acknowledged={acknowledged} columns={trackedColumns(day.formContent, "journal")} />
        </Card>
      )}
    </>
  );
}
