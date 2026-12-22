import Link from "@/components/Link";
import { SAVEABLE } from "@/lib/saved-reports";
import { PrintButton } from "./PrintButton";
import { FoldLink } from "@/components/Fold";

/** The reports, grouped by the accounting cycle; every entry is a page that exists. */
const CYCLE: { stage: string; reports: [string, string][] }[] = [
  { stage: "Financial statements", reports: [["Profit and loss", "/reports"], ["Balance sheet", "/reports/balance-sheet"], ["Cash flow statement", "/reports/cash-flow"],
    ["Changes in equity", "/reports/changes-in-equity"], ["Statements and notes (to print)", "/reports/notes-pack"], ["Cash forecast (13 weeks)", "/reports/cash-forecast"]] },
  { stage: "Ledger and trial balance", reports: [["Trial balance", "/reports/trial-balance"], ["General ledger", "/reports/general-ledger"], ["Journal report", "/reports/journal"], ["Journal entries", "/journal"],
    ["Payables and receivables check", "/reports/payables-receivables-check"], ["Audit adjustments", "/close"]] },
  { stage: "Transactions", reports: [["Transaction list by date", "/reports/transaction-list"], ["Invoice list", "/reports/invoice-list"], ["Open invoices", "/reports/open-invoices"],
    ["Payments received", "/reports/payments-received"], ["Bill list", "/reports/bill-list"], ["Unpaid bills", "/reports/unpaid-bills"], ["Payments made", "/reports/payments-made"]] },
  { stage: "Banking", reports: [
    ["Reconciliation reports", "/banking/reconciliations"],
    ["Changes to reconciled transactions", "/banking/reconciliations/changes"],
    ["Transfers", "/banking/transfers"],
    ["Bank register", "/banking"],
  ] },
  { stage: "Customers and suppliers", reports: [["Sales analysis", "/reports/sales"], ["AR ageing summary", "/reports/ar-ageing"], ["AR ageing detail", "/reports/ar-ageing?view=detail"], ["Customer statements", "/customers"],
    ["Purchases analysis", "/reports/purchases"], ["AP ageing summary", "/reports/ap-ageing"], ["AP ageing detail", "/reports/ap-ageing?view=detail"], ["Supplier statements", "/suppliers"]] },
  { stage: "Inventory and assets", reports: [["Inventory valuation", "/reports/inventory-valuation"], ["Stock movement", "/reports/stock-movement"],
    ["Stock ageing (slow-moving)", "/reports/stock-ageing"], ["Bin cards", "/inventory"], ["Fixed asset register", "/fixed-assets"]] },
  { stage: "Foreign currency", reports: [["Realized gains and losses", "/reports/exchange-gains"], ["Unrealized gains and losses", "/reports/exchange-gains/unrealized"],
    ["Revalue foreign balances", "/revaluation"]] },
  { stage: "Tax", reports: [["VAT return worksheet", "/tax"], ["Withholding register", "/tax?kind=withholding"]] },
  { stage: "Audit", reports: [["Changes: who changed what", "/reports/changes"], ["Audit log", "/audit"]] },
  { stage: "Saved", reports: [["Saved and scheduled reports", "/reports/saved"]] },
  { stage: "Management", reports: [["Budget vs actuals", "/reports/budget-vs-actuals"], ["Budgets", "/budgets"], ["Financial health", "/reports/financial-health"], ["Profit by location, class or project", "/reports/profit-by-dimension"], ["Profit by tag", "/reports/by-tag"], ["Custom report", "/reports/custom"],
    ["Project profitability", "/projects"], ["Review queue", "/journal/review"]] },
];

/**
 * Every report, grouped by the accounting cycle, as a row above the report that opens into the list: the report
 * keeps the whole width of the page (as a report list on a page of its own would). Closed, it says where
 * this report sits.
 */
export function ReportsNav({ current }: { current: string }) {
  const group = CYCLE.find((g) => g.reports.some(([, href]) => href === current));
  const here = group?.reports.find(([, href]) => href === current)?.[0];
  return (
    <details className="group w-full basis-full rounded-[14px] border border-line bg-surface print:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-2.5 text-sm [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">
          <span className="font-semibold">All reports</span>
          {group && here && <span className="text-muted"> · {group.stage} › {here}</span>}
        </span>
        <span className="shrink-0 text-[13px] font-semibold text-primary"><span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span></span>
      </summary>
      <nav aria-label="Reports by accounting cycle" className="grid grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-x-4 border-t border-line p-3">
        {CYCLE.map((g) => (
          <div key={g.stage} className="mb-2">
            <div className="px-3 pb-1 pt-2 text-[13px] font-bold text-muted">{g.stage}</div>
            {g.reports.map(([label, href]) => (
              <Link key={label} href={href} aria-current={href === current ? "page" : undefined}
                className={`block rounded-lg px-3 py-1.5 text-sm font-semibold ${href === current ? "bg-[#f0faf7] text-brand" : "hover:bg-[#f0faf7]"}`}>{label}</Link>
            ))}
          </div>
        ))}
      </nav>
    </details>
  );
}

/** A CSV or Excel download, or print and save as PDF, of the report as shown (each recorded in the audit log), and saving it to open again or be sent. */
export function ExportLink({ report, params }: { report: string; params: Record<string, string | undefined> }) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  const save = `/reports/saved?${new URLSearchParams({ report, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) }).toString()}`;
  const csv = `/reports/export/${report}${query ? `?${query}` : ""}`;
  const xlsx = `/reports/export/${report}?${new URLSearchParams([...new URLSearchParams(query), ["format", "xlsx"]]).toString()}`;
  // A report that folds in place (components/Fold.tsx) names `collapse`: its links follow what is folded now.
  const folds = "collapse" in params;
  return (
    <span data-assist="report-export" className="flex flex-wrap gap-2 print:hidden">
      {SAVEABLE[report] && (folds
        ? <FoldLink where="self" className="btn" href={save}>Save</FoldLink>
        : <Link className="btn" href={save}>Save</Link>)}
      {folds ? <FoldLink where="self" plain className="btn" href={csv}>Download CSV</FoldLink> : <a className="btn" href={csv}>Download CSV</a>}
      {folds ? <FoldLink where="self" plain className="btn" href={xlsx}>Download Excel</FoldLink> : <a className="btn" href={xlsx}>Download Excel</a>}
      <PrintButton report={report} params={params} />
    </span>
  );
}

