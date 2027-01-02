import { Dt } from "@/components/Dt";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { TransactionDrafts } from "@/components/TransactionDrafts";
import { getJournal, getJournalRequests, getReportPeriod, getTransactionDrafts } from "@/lib/data";
import { draftTabs } from "@/lib/transactionDrafts";
import { formatAmount } from "@/lib/format";
import { entryLabel, sourceHref, sourceWord } from "@/lib/journal";
import { pickSource } from "@/lib/journalSources";
import { SourceSelect } from "@/components/SourceSelect";
import { Cur } from "@/components/CompanyCurrency";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";
import { BarSearch } from "@/components/report/BarSearch";

export const metadata = { title: "Journal entries" };

/** Module 6: every entry of the books, newest first, by date, source or memo; manual journals posted from here. */
export default async function JournalPage({ searchParams }: PageProps<"/journal">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const filters = {
    from: (period.picked.from ?? undefined), to: (period.picked.to ?? undefined),
    source: pickSource(q.source),
    search: typeof q.search === "string" && q.search.trim() ? q.search.trim().slice(0, 100) : undefined,
    page: typeof q.page === "string" && /^\d{1,4}$/.test(q.page) ? q.page : undefined,
    // An edited entry is listed once, as it stands. Ticked: its earlier versions too (`earlier` is the switch's first name, in old links).
    versions: q.versions === "1" || q.earlier === "1" ? "1" : undefined,
  };
  const [journal, requests, drafts] = await Promise.all([getJournal(filters), getJournalRequests(), getTransactionDrafts("journal")]);
  const pageHref = (page: number) => `/journal?${new URLSearchParams(Object.entries({ ...filters, page: String(page) }).filter(([, v]) => v) as [string, string][]).toString()}`;
  // E2: journals saved as drafts, in a tab of their own.
  const { tabs, tab } = draftTabs(q, "Entries", drafts.length);
  const top = <>
    <PageTitle title="Journal entries" actions={<>
      {journal.can.create && <Link href="/journal/reclassify" className="btn">Reclassify lines</Link>}
      {/* Several journals from one file, posted at once (the Import page's Journals); one journal's lines are imported on its form. */}
      {journal.can.create && <Link href="/import?kind=journals" className="btn">Import journals</Link>}
      {journal.can.create && <Link href="/journal/new" className="btn btn-primary">New journal entry</Link>}
    </>} />
    <PageTabs label="Journal entries" path="/journal" query={{ ...q, saved: undefined }} tabs={tabs} open={tab} />
  </>;
  if (tab === "drafts") {
    return <>{top}<TransactionDrafts drafts={drafts} saved={q.saved === "draft"} empty="No journal drafts. Save draft on a new journal keeps it here to finish later." /></>;
  }

  return (
    <>
      {top}
      {requests.data.length > 0 && (
        <Card className="mb-4 !p-2" label="Waiting for approval">
          <h2 className="px-3 pt-2 text-[15px] font-bold">Waiting for approval ({requests.pending})</h2>
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead><tr><th scope="col">Date</th><th scope="col">Memo</th><th scope="col">Asked by</th><th scope="col" className="!text-right">Amount<Cur /></th></tr></thead>
              <tbody>
                {requests.data.map((r) => (
                  <tr key={r.id}>
                    <td className="num"><Dt v={r.date} /></td>
                    <td><Link href={`/journal/requests/${encodeURIComponent(r.id)}`} className="font-semibold hover:underline">{r.memo}</Link></td>
                    <td>{r.requested_by ?? "—"}</td>
                    <td className="num text-right">{formatAmount(r.total)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["versions", "search", "source"]}>
          <BarPanel label="Filter" count={[filters.source, filters.versions === "1"].filter(Boolean).length} assist="report-view">
            <div className={PANEL_ROW}>
              <SourceSelect value={filters.source} />
              <label className="flex h-[42px] items-center gap-2 text-sm" title="An edited entry is listed once, under its number, as it stands now. Tick to list the versions before each edit as well, marked Replaced; they are always kept.">
                <input type="checkbox" name="versions" value="1" defaultChecked={filters.versions === "1"} className="size-4" /> Show earlier versions of edited entries
              </label>
            </div>
          </BarPanel>
          <BarSearch label="Memo or journal no." value={filters.search} />
        </DateRangeFilter>
      </ReportBar>
      <Card className="!p-2" label="Entries">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Journal no.</th><th scope="col">Date</th><th scope="col">Memo</th><th scope="col">Transaction type</th><th scope="col">Posted by</th><th scope="col" className="!text-right">Amount<Cur /></th></tr></thead>
            <tbody>
              {journal.data.length === 0 && <tr><td colSpan={6} className="text-muted">{journal.demo ? "Not available in the demo." : "No entries."}</td></tr>}
              {journal.data.map((e) => {
                // The journal number opens the entry; the source opens the record that made it (a bill, a deposit), if any.
                const from = sourceHref(e.source);
                // An earlier version of an edited entry opens as it was; without as_was its page goes to the entry that stands.
                const replaced = e.status === "replaced";
                return (
                <tr key={e.id}>
                  <td className="num font-semibold"><Link href={`/journal/${encodeURIComponent(e.id)}${replaced ? "?as_was=1" : ""}`} className="hover:underline">{entryLabel(e)}</Link></td>
                  <td className="num"><Dt v={e.date} /></td>
                  <td className="max-w-[420px] truncate" title={e.memo ?? undefined}>{e.memo ?? "—"}{e.status === "reversed" && <span className="ml-2"><Pill>Reversed</Pill></span>}{replaced && <span className="ml-2"><Pill>Replaced</Pill></span>}</td>
                  <td className="text-[13px]">{from ? <Link href={from} className="hover:underline">{sourceWord(e)}</Link> : <span className="text-muted">{sourceWord(e)}</span>}</td>
                  <td className="text-[13px]">{e.posted_by ?? "—"}</td>
                  <td className="num text-right">{formatAmount(e.total)}</td>
                </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <nav aria-label="Pages" className="mt-3 flex gap-2">
        {journal.page > 1 && <Link href={pageHref(journal.page - 1)} className="btn">Newer</Link>}
        {journal.more && <Link href={pageHref(journal.page + 1)} className="btn">Older</Link>}
      </nav>
    </>
  );
}
