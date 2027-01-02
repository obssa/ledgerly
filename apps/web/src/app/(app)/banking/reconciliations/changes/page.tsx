import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { ChangesTable } from "@/components/ReconciliationChanges";
import { ReportFooter } from "@/components/ReportHeader";
import { Card, PageTitle } from "@/components/ui";
import { getBankAccounts, getReconciliationChanges, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { CHANGE_KIND, RECONCILIATION_CHANGES, RECONCILIATIONS, isChangeKind, reconciliationChangesHref } from "@/lib/reconciliations";
import { ExportLink, ReportsNav } from "../../../reports/ReportsNav";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Changes to reconciled transactions" };

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

/**
 * 150: every transaction edited, voided or reversed after a completed reconciliation had ticked it, across the bank,
 * wallet and cash accounts, newest first: what it was reconciled with, what it is now, the difference, who and why.
 * Narrowed by account, by effect and by the day the change was made.
 */
export default async function ReconciliationChangesPage({ searchParams }: PageProps<"/banking/reconciliations/changes">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const page = typeof q.page === "string" && /^[1-9]\d{0,3}$/.test(q.page) ? Number(q.page) : 1;
  const filters = { account_id: uuid(q.account_id), kind: isChangeKind(q.kind) ? q.kind : undefined };
  const [list, banks] = await Promise.all([
    getReconciliationChanges({ bank_account_id: filters.account_id, kind: filters.kind, from: period.picked.from ?? undefined, to: period.picked.to ?? undefined,
      page: page > 1 ? String(page) : undefined }),
    getBankAccounts(),
  ]);
  const accounts = banks.data.filter((a) => a.kind !== "undeposited_funds");
  const filtered = Boolean(filters.account_id || filters.kind || period.picked.from || period.picked.to);
  const pageHref = (n: number) => reconciliationChangesHref({ ...periodQuery(period.picked), ...filters, page: n > 1 ? String(n) : undefined });

  return (
    <>
      <PageTitle title="Changes to reconciled transactions"
        description="Transactions edited, voided or reversed after a completed reconciliation had ticked them, each confirmed by the person who changed it."
        actions={list ? <ExportLink nav={RECONCILIATION_CHANGES} report="reconciliation-changes" params={{ ...exportPeriod(period.picked), ...filters }} /> : <ReportsNav current={RECONCILIATION_CHANGES} />} />
      {!list ? <p className="mt-4 text-[14px] text-muted">These changes are not available here.</p> : (
        <>
          <ReportBar>
            <DateRangeFilter bar picked={period.picked} keep={q} fields={["account_id", "kind"]} label="Changed" button="Show">
              <BarPanel label="Filter" count={[filters.account_id, filters.kind].filter(Boolean).length} assist="report-view" run="Show">
                <div className={PANEL_ROW}>
                  <div className="min-w-[200px]"><label className="field-label" htmlFor="account_id">Account</label>
                    <select className="field" id="account_id" name="account_id" defaultValue={filters.account_id ?? ""}><option value="">All accounts</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}</select></div>
                  <div><label className="field-label" htmlFor="kind">Effect</label>
                    <select className="field" id="kind" name="kind" defaultValue={filters.kind ?? ""}><option value="">All</option>
                      {Object.entries(CHANGE_KIND).map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select></div>
                </div>
              </BarPanel>
            </DateRangeFilter>
          </ReportBar>
          <Card className="!p-2" label="Changes">
            <ChangesTable changes={list.data} across empty={filtered || page > 1
              ? "No changes match."
              : "No reconciled transaction has been changed. When one is edited, voided or reversed after its reconciliation is completed, it is listed here."} />
            {list.data.length > 0 && (
              <p className="px-3 py-2 text-right text-[13px]">
                {list.difference === null
                  ? "Accounts in different currencies: choose one account for its net difference."
                  : <>Net difference <span className="num font-semibold">{formatAmount(list.difference)}</span></>}
              </p>
            )}
          </Card>
          {(page > 1 || list.more) && (
            <nav aria-label="Pages" className="mt-3 flex gap-2 print:hidden">
              {page > 1 && <Link href={pageHref(page - 1)} className="btn">Newer</Link>}
              {list.more && <Link href={pageHref(page + 1)} className="btn">Older</Link>}
            </nav>
          )}
          <p className="mt-3 text-[13px] text-muted print:hidden">
            <strong className="font-semibold">Still reconciled</strong>: the bank side is unchanged and the reconciliation agrees as before.
            <strong className="font-semibold"> Came off</strong>: tick it in the account&apos;s next reconciliation if the statement shows it.
            {" "}<Link href={RECONCILIATIONS} className="font-semibold text-brand hover:underline">Reconciliation reports</Link>
          </p>
        </>
      )}
      <ReportFooter basis={null} currency={null} />
    </>
  );
}
