import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import type { JournalDetail } from "@/lib/api";
import { getCurrencies, getJournalEntry } from "@/lib/data";
import { foreignSide } from "@/lib/ledgerColumns";
import { formatAmount } from "@/lib/format";
import { entryLabel, entryTitle, openItemLabel, sourceHref } from "@/lib/journal";
import { ReverseJournal } from "../JournalForms";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { AttachmentsPanel } from "../../attachments/AttachmentsPanel";
import { TagsPanel } from "../../tags/TagsPanel";
import { RecordHistory, RecordStamp } from "@/components/RecordStamp";
import { AppliedList } from "@/components/AppliedList";

export const metadata = { title: "Journal entry" };

/**
 * Module 6: one entry of the books, its lines and dimensions, where it came from, and its reversal.
 *
 * An edit keeps the entry's number and leaves the version before in the books (142). The id of an earlier version (or of
 * the entry that cancels one) opens the entry that stands in its place; with ?as_was=1, as the list of earlier
 * versions and a replaced deposit ask, it is shown as it was: read-only, with the way to the entry as it stands.
 */
export default async function JournalEntryPage({ params, searchParams }: PageProps<"/journal/[id]">) {
  const { id } = await params;
  const { attachment, as_was: asWas } = await searchParams;
  const e = await getJournalEntry(id);
  if (!e) notFound();
  if (e.standing && asWas !== "1") redirect(`/journal/${encodeURIComponent(e.standing.id)}`);
  // An earlier version of an edited entry, or the entry that cancels one underneath: kept, never changed, never reversed.
  const earlier = e.status === "replaced";
  const cancels = earlier && e.source_type === "reversal";
  const stands = e.standing ?? e.replaced_by ?? null;
  const what = e.source_type === "manual" ? "journal" : "entry";
  // Where it came from: the document, payment or deposit that made it (lib/journal sourceHref).
  const from = sourceHref(e.source);
  const title = entryTitle(e);
  const dims = (l: JournalDetail["lines"][number]) => [l.location, l.class, l.project].filter(Boolean).join(" · ");
  // The Foreign debit and Foreign credit: each line in the entry's own currency, beside the company's.
  const base = (await getCurrencies()).base_currency;
  const foreign = e.currency !== base;
  const side = (v: string) => (v === "" ? "" : formatAmount(v));

  return (
    <>
      <PageTitle crumbs={<><Link href="/journal" className="hover:underline">Journal entries</Link> › <span className="num">{entryLabel(e)}</span></>}
        title={<>{title} {earlier || e.replaced_by ? <Pill>Replaced by an edit</Pill> : e.status === "reversed" ? <Pill>Reversed</Pill> : <Pill tone="good">Posted</Pill>}
          {(e.versions ?? 0) > 1 && !earlier && !e.replaced_by ? <span className="ml-2 align-middle"><Pill>Edited · version {e.versions}</Pill></span> : null}</>}
        actions={e.can.edit && !earlier ? <ConfirmLink href={`/journal/${encodeURIComponent(e.id)}/edit`} warnings={e.edit_warnings} className="btn btn-primary">Edit</ConfirmLink> : undefined} />
      {(earlier || e.replaced_by) && (
        <p role="note" className="mb-3 rounded-lg border border-line bg-brand-tint/40 px-3 py-2 text-[14px]">
          {cancels
            ? "This entry cancels the version before an edit. It is kept with that version and is not in any list or report."
            : `This is ${e.replaced_by ? `version ${e.replaced_by.version} of the ${what}, ` : `the ${what} `}as it was before an edit. It is kept and cannot be changed.`}
          {stands && <>{" "}<Link href={`/journal/${encodeURIComponent(stands.id)}`} className="font-semibold text-brand hover:underline">Open it as it stands (entry {entryLabel(stands)})</Link>.</>}
        </p>
      )}
      {e.edit_blocked && !earlier && <p role="note" className="mb-3 text-[13px] text-muted">{e.edit_blocked}</p>}
      <RecordStamp kind="journal_entry" id={id} />
      <Card className="mb-4" label="Entry">
        <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 text-sm">
          <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={e.date} /></dd></div>
          <div><dt className="text-muted">Journal no.</dt><dd className="num">{entryLabel(e)}</dd></div>
          {foreign && <div><dt className="text-muted">Currency</dt><dd>{e.currency}</dd></div>}
          <div><dt className="text-muted">Source</dt><dd>{from ? <Link href={from} className="font-semibold text-brand hover:underline">{e.source_label}{e.source?.number ? ` ${e.source.number}` : ""}</Link> : e.source_label}</dd></div>
          <div><dt className="text-muted">Posted by</dt><dd>{e.posted_by ?? "—"}</dd></div>
          {foreign && <div><dt className="text-muted">Exchange rate</dt><dd className="num">1 {e.currency} = {e.fx_rate} {base}</dd></div>}
          {e.reverses && !earlier && <div><dt className="text-muted">Reverses</dt><dd><Link href={`/journal/${encodeURIComponent(e.reverses.id)}`} className="num hover:underline">{entryLabel(e.reverses)}</Link></dd></div>}
          {e.reversed_by && !earlier && <div><dt className="text-muted">Reversed by</dt><dd><Link href={`/journal/${encodeURIComponent(e.reversed_by.id)}`} className="num hover:underline">{entryLabel(e.reversed_by)}</Link> on <span className="num"><Dt v={e.reversed_by.date} /></span></dd></div>}
        </dl>
        {e.memo && <p className="mt-3 whitespace-pre-line text-[14px]">{e.memo}</p>}
      </Card>
      <Card className="mb-4 !p-2" label="Lines">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Account</th><th scope="col">Description</th><th scope="col">Name</th><th scope="col">Dimensions</th><th scope="col" className="!text-right">Debit{foreign ? ` (${base})` : ""}</th><th scope="col" className="!text-right">Credit{foreign ? ` (${base})` : ""}</th>
              {foreign && <><th scope="col" className="!text-right">Foreign debit ({e.currency})</th><th scope="col" className="!text-right">Foreign credit ({e.currency})</th></>}</tr></thead>
            <tbody>
              {e.lines.map((l) => (
                <tr key={l.line_no}>
                  <td><Link href={`/accounts/${encodeURIComponent(l.account_id)}`} className="hover:underline"><span className="num">{l.code}</span> {l.account}</Link></td>
                  <td>{l.description ?? ""}</td>
                  <td>
                    {l.contact ?? ""}
                    {/* 140: a line on Accounts receivable or payable is an open item on that name's account. */}
                    {l.open_item && (
                      <span className="block text-[13px] text-muted">
                        <span className="num">{openItemLabel(l.open_item, formatAmount, foreign ? l.open_item.currency : undefined)}</span>
                        {l.open_item.status === "open" && l.open_item.due_date && <>, due <span className="num"><Dt v={l.open_item.due_date} /></span></>}
                      </span>
                    )}
                  </td>
                  <td className="text-[13px] text-muted">{dims(l)}</td>
                  <td className="num text-right">{l.debit === "0.00" ? "" : formatAmount(l.debit)}</td>
                  <td className="num text-right">{l.credit === "0.00" ? "" : formatAmount(l.credit)}</td>
                  {foreign && <><td className="num text-right">{side(foreignSide(l.amount_txn, "debit"))}</td><td className="num text-right">{side(foreignSide(l.amount_txn, "credit"))}</td></>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={4}>Total</td><td className="num text-right">{formatAmount(e.total)}</td><td className="num text-right">{formatAmount(e.total)}</td>{foreign && <td colSpan={2} />}</tr></tfoot>
          </table>
        </div>
      </Card>
      {/* 141: each open item with what it is applied to, and where to apply what is left of it. */}
      {e.lines.map((l) => {
        const item = l.open_item;
        if (!item || earlier) return null;
        const may = Boolean(e.can.apply?.[item.side]);
        const left = item.status === "open" && item.amount_open !== "0.00";
        const payable = item.side === "payable";
        const href = !l.contact_id ? null : payable ? `/payments-made/new?supplier=${encodeURIComponent(l.contact_id)}` : `/payments/new?customer=${encodeURIComponent(l.contact_id)}`;
        const applied = item.applications ?? [];
        if (applied.length === 0 && !(left && may && href)) return null;
        return (
          <Card key={l.line_no} className="mb-4 max-w-[900px]" label="Open item">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-[15px] font-bold">{l.contact}: <span className="num">{openItemLabel(item, formatAmount, foreign ? item.currency : undefined)}</span></h2>
              {left && may && href && <Link href={href} className="btn">{item.direction === "credit" ? "Apply" : payable ? "Pay it" : "Receive payment"}</Link>}
            </div>
            {left && may && href && (
              <p className="mt-1 text-[13px] text-muted">
                {item.direction === "credit"
                  ? `Apply opens ${payable ? "Pay bills" : "Receive a payment"} for ${l.contact ?? "this name"}: the credit is listed there under Credits available.`
                  : `${payable ? "Pay bills" : "Receive a payment"} lists this amount with ${payable ? "the supplier's bills" : "the customer's invoices"}, to be paid like one.`}
              </p>
            )}
            <AppliedList bare applications={applied} canUnapply={may} />
          </Card>
        );
      })}
      {/* 086: the files behind the entry: a board minute, a loan schedule, the bank's letter. */}
      {/* An earlier version is read-only: its files and tags are on the entry as it stands. */}
      {!earlier && <div className="mb-4 max-w-[600px]"><AttachmentsPanel kind="journal" documentId={e.id} flag={typeof attachment === "string" ? attachment : undefined} /></div>}
      {!earlier && <div className="mb-4 max-w-[600px]"><TagsPanel kind="journal" id={e.id} /></div>}
      {e.can.reverse && !earlier && (
        <Card className="max-w-[900px]" label="Reverse">
          <h2 className="mb-1 text-[15px] font-bold">Reverse this entry</h2>
          <p className="mb-3 text-[13px] text-muted">For a journal that should not count any more. A mirror entry is posted on the day you choose; this one is kept and marked reversed, and both show in the lists and reports. The reason goes in the audit log. To correct an amount, an account or the date, use Edit instead: the journal keeps its number and shows the new figures, with no reversal.</p>
          <ReverseJournal id={e.id} date={e.date} warnings={e.edit_warnings} />
        </Card>
      )}
      {!e.can.reverse && e.status === "posted" && e.source_type !== "manual" && (
        <p className="text-[13px] text-muted">This entry was made by a {e.source_label}: correct it there (void, reverse or credit it), so the document and the books agree.</p>
      )}
      <RecordHistory kind="journal_entry" id={id} />
    </>
  );
}
