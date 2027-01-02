import { Dt } from "@/components/Dt";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getBankAccounts, getReportPeriod, getTransfers } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { transferAmounts, transferFilters } from "@/lib/transfers";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";
import { BarSearch } from "@/components/report/BarSearch";

export const metadata = { title: "Transfers" };

const account = (a: { code: string | null; name: string | null }) => `${a.code ?? ""} ${a.name ?? ""}`.trim() || "—";

/**
 * Transfers between the company's own bank, wallet and cash accounts (148), newest first, each under its own number.
 * An edited transfer shows as it stands; a voided one stays listed, marked. The filters live in the address, so a
 * filtered list can be bookmarked or sent.
 */
export default async function TransfersPage({ searchParams }: PageProps<"/banking/transfers">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const filters = { from: period.picked.from ?? undefined, to: period.picked.to ?? undefined, ...transferFilters(q) };
  const [transfers, accounts] = await Promise.all([getTransfers(filters), getBankAccounts()]);
  const money = accounts.data.filter((a) => a.kind !== "undeposited_funds");
  const pageHref = (page: number) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (typeof v === "string" && v !== "" && k !== "page") next.set(k, v);
    if (page > 1) next.set("page", String(page));
    const query = next.toString();
    return query ? `/banking/transfers?${query}` : "/banking/transfers";
  };

  return (
    <>
      <PageTitle title="Transfers"
        actions={transfers?.can.create ? <>
          <Link href="/banking?tab=transfer" className="btn">Transfer drafts</Link>
          <Link href="/banking/transfers/new" className="btn btn-primary">New transfer</Link>
        </> : undefined} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["account", "status", "search"]} button="Show">
          <BarPanel label="Filter" count={[filters.account_id, filters.status].filter(Boolean).length} assist="report-view" run="Show">
            <div className={PANEL_ROW}>
              <div>
                <label className="field-label" htmlFor="account">Account</label>
                <select className="field" id="account" name="account" defaultValue={filters.account_id ?? ""}>
                  <option value="">All</option>
                  {money.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="status">Status</label>
                <select className="field" id="status" name="status" defaultValue={filters.status ?? ""}>
                  <option value="">All</option><option value="posted">Posted</option><option value="voided">Voided</option>
                </select>
              </div>
            </div>
          </BarPanel>
          <BarSearch label="Number or memo" value={filters.search} />
        </DateRangeFilter>
      </ReportBar>
      <Card className="!p-2" label="Transfers">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">No.</th><th scope="col">Date</th><th scope="col">From</th><th scope="col">To</th><th scope="col">Memo</th>
              <th scope="col" className="!text-right">Amount</th></tr></thead>
            <tbody>
              {(!transfers || transfers.data.length === 0) && <tr><td colSpan={6} className="text-muted">{transfers ? "No transfers here." : "Not available in the demo."}</td></tr>}
              {transfers?.data.map((t) => (
                <tr key={t.id}>
                  <td className="num font-semibold"><Link href={`/banking/transfers/${encodeURIComponent(t.id)}`} className="hover:underline">{t.number}</Link></td>
                  <td className="num"><Dt v={t.date} /></td>
                  <td>{account(t.from_account)}</td>
                  <td>{account(t.to_account)}</td>
                  <td className="max-w-[320px] truncate" title={t.memo ?? undefined}>
                    {t.memo ?? "—"}
                    {t.status === "voided" && <span className="ml-2"><Pill tone="bad">Voided</Pill></span>}
                    {t.version > 1 && <span className="ml-2"><Pill>Edited</Pill></span>}
                  </td>
                  <td className={`num text-right ${t.status === "voided" ? "text-muted line-through" : "font-semibold"}`}>{transferAmounts(t, formatAmount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {transfers && (transfers.page > 1 || transfers.more) && (
        <nav aria-label="Pages" className="mt-3 flex gap-2">
          {transfers.page > 1 && <Link href={pageHref(transfers.page - 1)} className="btn">Newer</Link>}
          {transfers.more && <Link href={pageHref(transfers.page + 1)} className="btn">Older</Link>}
        </nav>
      )}
    </>
  );
}
