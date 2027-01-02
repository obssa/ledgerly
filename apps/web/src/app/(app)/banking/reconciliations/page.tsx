import { Dt } from "@/components/Dt";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { ReportFooter } from "@/components/ReportHeader";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getAllReconciliations, getBankAccounts, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { RECONCILIATIONS, RECONCILIATION_STATUS, isReconciliationStatus, reconcileHref, reconciliationHref, reconciliationsHref } from "@/lib/reconciliations";
import { ExportLink, ReportsNav } from "../../reports/ReportsNav";
import { ChangedMark } from "@/components/ReconciliationChanges";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Reconciliations" };

const TONE = { draft: "warn", completed: "good", undone: "neutral" } as const;
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

/**
 * Module 5: every reconciliation of every bank, wallet and cash account, newest statement first: where a reconciliation
 * report is found. A row opens its report (or the workspace, while in progress); the account's name opens the page a
 * new reconciliation of it is started from.
 */
export default async function ReconciliationsPage({ searchParams }: PageProps<"/banking/reconciliations">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const page = typeof q.page === "string" && /^[1-9]\d{0,3}$/.test(q.page) ? Number(q.page) : 1;
  const filters = { account_id: uuid(q.account_id), status: isReconciliationStatus(q.status) ? q.status : undefined };
  const [list, banks] = await Promise.all([
    getAllReconciliations({ bank_account_id: filters.account_id, status: filters.status, from: period.picked.from ?? undefined, to: period.picked.to ?? undefined,
      page: page > 1 ? String(page) : undefined }),
    getBankAccounts(),
  ]);
  const accounts = banks.data.filter((a) => a.kind !== "undeposited_funds");
  const filtered = Boolean(filters.account_id || filters.status || period.picked.from || period.picked.to);
  const pageHref = (n: number) => reconciliationsHref({ ...periodQuery(period.picked), ...filters, page: n > 1 ? String(n) : undefined });

  return (
    <>
      <PageTitle title="Reconciliations"
        description="Every bank, wallet and cash statement agreed with the books. Open one to see its report, print it or download it."
        actions={<>
          {list ? <ExportLink nav={RECONCILIATIONS} report="reconciliations" params={{ ...exportPeriod(period.picked), ...filters }} /> : <ReportsNav current={RECONCILIATIONS} />}
          {list?.can.reconcile && accounts.length > 0 && <a href="#start" className="btn btn-primary print:hidden">Start a reconciliation</a>}
        </>} />
      {!list ? <p className="mt-4 text-[14px] text-muted">Reconciliations are not available here.</p> : (
        <>
          <ReportBar>
            <DateRangeFilter bar picked={period.picked} keep={q} fields={["account_id", "status"]} label="Statement ends" button="Show">
              <BarPanel label="Filter" count={[filters.account_id, filters.status].filter(Boolean).length} assist="report-view" run="Show">
                <div className={PANEL_ROW}>
                  <div className="min-w-[200px]"><label className="field-label" htmlFor="account_id">Account</label>
                    <select className="field" id="account_id" name="account_id" defaultValue={filters.account_id ?? ""}><option value="">All accounts</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                  <div><label className="field-label" htmlFor="status">Status</label>
                    <select className="field" id="status" name="status" defaultValue={filters.status ?? ""}><option value="">All</option>
                      {Object.entries(RECONCILIATION_STATUS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
                </div>
              </BarPanel>
            </DateRangeFilter>
          </ReportBar>
          <Card className="!p-2" label="Reconciliations">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Account</th><th scope="col">Statement ends</th><th scope="col">Status</th><th scope="col" className="!text-right">Opening</th>
                  <th scope="col" className="!text-right">Ending</th><th scope="col" className="!text-right">Not yet on the statement</th>
                  <th scope="col">Completed by</th><th scope="col">Completed on</th></tr></thead>
                <tbody>
                  {list.data.length === 0 && (
                    <tr><td colSpan={8} className="text-muted">
                      {filtered || page > 1
                        ? <>No reconciliations match. <Link href={RECONCILIATIONS} className="font-semibold text-brand hover:underline">Show all</Link></>
                        : <>No reconciliations yet. To start one, choose the account below, enter the date its statement ends and the statement&apos;s ending balance, then tick what the statement shows.</>}
                    </td></tr>
                  )}
                  {list.data.map((r) => (
                    <tr key={r.id}>
                      <td>{r.account
                        ? <><Link href={reconcileHref(r.account.id)} className="hover:underline"><span className="num">{r.account.code}</span> {r.account.name}</Link> <span className="text-[12px] text-muted">{r.account.currency}</span></>
                        : "—"}</td>
                      <td className="num font-semibold"><Link href={reconciliationHref(r.account_id, r.id)} className="text-brand hover:underline"><Dt v={r.statement_date} /></Link></td>
                      <td><Pill tone={TONE[r.status]}>{RECONCILIATION_STATUS[r.status]}</Pill>
                        {r.status === "undone" && r.undo_reason && <div className="mt-0.5 max-w-[260px] text-[12px] text-muted [overflow-wrap:anywhere]">{r.undo_reason}</div>}
                        <ChangedMark changed={r.changed} /></td>
                      <td className="num text-right">{formatAmount(r.opening_balance)}</td>
                      <td className="num text-right font-semibold">{formatAmount(r.ending_balance)}</td>
                      <td className="num text-right">{r.outstanding_total === null ? "—" : formatAmount(r.outstanding_total)}</td>
                      <td>{r.completed_by ?? "—"}</td>
                      <td className="num whitespace-nowrap"><Dt v={r.completed_at} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {(page > 1 || list.more) && (
            <nav aria-label="Pages" className="mt-3 flex gap-2 print:hidden">
              {page > 1 && <Link href={pageHref(page - 1)} className="btn">Newer</Link>}
              {list.more && <Link href={pageHref(page + 1)} className="btn">Older</Link>}
            </nav>
          )}
          {list.can.reconcile && accounts.length > 0 && (
            <Card id="start" className="mt-4 max-w-[900px] scroll-mt-24 print:hidden" label="Start a reconciliation">
              <h2 className="mb-1 text-[15px] font-bold">Start a reconciliation</h2>
              <p className="mb-3 text-[13px] text-muted">Choose the account the statement is for. Its page shows where the last reconciliation ended and starts the next one.</p>
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(260px,1fr))] gap-2">
                {accounts.filter((a) => a.is_active).map((a) => (
                  <li key={a.id}>
                    <Link href={reconcileHref(a.id)} className="block rounded-lg border border-line px-3 py-2 text-sm hover:bg-[#f0faf7]">
                      <span className="font-semibold"><span className="num">{a.code}</span> {a.name}</span>
                      <span className="block text-[12px] text-muted">{a.reconciled_through ? <>Reconciled through <Dt v={a.reconciled_through} /></> : "Not reconciled yet"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      )}
      <ReportFooter basis={null} currency={null} />
    </>
  );
}
