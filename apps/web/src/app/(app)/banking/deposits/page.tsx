import { Dt } from "@/components/Dt";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { TransactionDrafts } from "@/components/TransactionDrafts";
import { getBankDeposits, getReportPeriod, getTransactionDrafts } from "@/lib/data";
import { draftTabs } from "@/lib/transactionDrafts";
import { formatAmount } from "@/lib/format";
import { Cur, BaseMoney } from "@/components/CompanyCurrency";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel } from "@/components/report/BarPanel";
import { BarSearch } from "@/components/report/BarSearch";

export const metadata = { title: "Bank deposits" };

/**
 * Bank deposits (131), newest first: what was banked, into which account, on which slip. An edited deposit shows as it
 * stands; a voided one stays listed, marked. Above the list, what is still waiting to be deposited.
 */
export default async function BankDepositsPage({ searchParams }: PageProps<"/banking/deposits">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const filters = {
    from: period.picked.from ?? undefined, to: period.picked.to ?? undefined,
    status: q.status === "posted" || q.status === "voided" ? q.status : undefined,
    search: typeof q.search === "string" && q.search.trim() ? q.search.trim().slice(0, 100) : undefined,
  };
  const [deposits, drafts] = await Promise.all([getBankDeposits(filters), getTransactionDrafts("deposit")]);
  const saved = typeof q.saved === "string" && /^\d{1,9}$/.test(q.saved) ? q.saved : null;
  // E2: deposits saved as drafts, in a tab of their own.
  const { tabs, tab } = draftTabs(q, "Deposits", drafts.length);
  const top = <>
    <PageTitle title="Bank deposits"
      actions={deposits?.can.create ? <Link href="/banking/deposits/new" className="btn btn-primary">Make a deposit</Link> : undefined} />
    <PageTabs label="Bank deposits" path="/banking/deposits" query={{ ...q, saved: undefined }} tabs={tabs} open={tab} />
  </>;
  if (tab === "drafts") {
    return <>{top}<TransactionDrafts drafts={drafts} saved={q.saved === "draft"} empty="No deposit drafts. Save draft on a new deposit keeps it here to finish later." /></>;
  }

  return (
    <>
      {top}
      {saved && <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">Deposit {saved} is saved and posted.</p>}
      {deposits && deposits.waiting.count > 0 && (
        <Card className="mb-4" label="Waiting to be deposited">
          <p className="text-sm">
            <span className="font-semibold">{deposits.waiting.count} {deposits.waiting.count === 1 ? "payment is" : "payments are"} waiting to be deposited</span>
            <span className="text-muted">, </span><span className="num font-semibold"><BaseMoney v={deposits.waiting.total} /></span>
            <span className="text-muted"> in undeposited funds.</span>
            {deposits.can.create && <Link href="/banking/deposits/new" className="ml-3 font-semibold text-primary hover:underline">Deposit them</Link>}
          </p>
        </Card>
      )}
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["status", "search"]} button="Show">
          <BarPanel label="Status" value={filters.status === "posted" ? "Posted" : filters.status === "voided" ? "Voided" : "All"} assist="report-view" run="Show">
            <label className="field-label" htmlFor="status">Status</label>
            <select className="field" id="status" name="status" defaultValue={filters.status ?? ""}>
              <option value="">All</option><option value="posted">Posted</option><option value="voided">Voided</option>
            </select>
          </BarPanel>
          <BarSearch label="Number, slip or memo" value={filters.search} />
        </DateRangeFilter>
      </ReportBar>
      <Card className="!p-2" label="Deposits">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">No.</th><th scope="col">Date</th><th scope="col">Deposited to</th><th scope="col">Slip</th><th scope="col">Memo</th>
              <th scope="col" className="!text-right">Lines</th><th scope="col" className="!text-right">Amount<Cur /></th></tr></thead>
            <tbody>
              {(!deposits || deposits.data.length === 0) && <tr><td colSpan={7} className="text-muted">{deposits ? "No deposits yet." : "Not available in the demo."}</td></tr>}
              {deposits?.data.map((d) => (
                <tr key={d.id}>
                  <td className="num font-semibold"><Link href={`/banking/deposits/${encodeURIComponent(d.id)}`} className="hover:underline">{d.number}</Link></td>
                  <td className="num"><Dt v={d.date} /></td>
                  <td>{d.account.code} {d.account.name}</td>
                  <td className="num">{d.slip_number ?? "—"}</td>
                  <td className="max-w-[320px] truncate" title={d.memo ?? undefined}>
                    {d.memo ?? "—"}
                    {d.status === "voided" && <span className="ml-2"><Pill tone="bad">Voided</Pill></span>}
                    {d.version > 1 && <span className="ml-2"><Pill>Edited</Pill></span>}
                  </td>
                  <td className="num text-right">{d.lines}</td>
                  <td className={`num text-right ${d.status === "voided" ? "text-muted line-through" : "font-semibold"}`}>
                    {formatAmount(d.total)}{deposits?.base_currency && d.currency !== deposits.base_currency && <span className="text-[13px] font-normal text-muted"> {d.currency}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
