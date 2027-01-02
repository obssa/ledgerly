import Link from "@/components/Link";
import { SAVEABLE } from "@/lib/saved-reports";
import { PrintButton } from "./PrintButton";
import { FoldLink } from "@/components/Fold";
import { Icon } from "@/components/app-shell/Icon";
import { MENU_ITEM } from "@/components/document/DocumentMenu";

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

const SUMMARY = "btn cursor-pointer list-none [&::-webkit-details-marker]:hidden";
const CHEVRON = "size-3.5 rotate-90 text-muted group-open:-rotate-90";

/**
 * Every report, grouped by the accounting cycle: **All reports**, a button in the report's title row that opens the
 * list over the page, so the report itself starts right under the toolbar (1 Jan 2027). A <details>, so it opens
 * without JavaScript; a click anywhere else or Escape closes it (DismissMenus). The report the page shows is marked.
 */
export function ReportsNav({ current }: { current: string }) {
  return (
    <details data-menu="" className="group print:hidden">
      <summary data-assist="all-reports" className={SUMMARY}>All reports<Icon name="chevron" className={CHEVRON} /></summary>
      <nav aria-label="Reports by accounting cycle" className="title-menu-panel grid w-[min(64rem,100%)] grid-cols-[repeat(auto-fill,minmax(210px,1fr))] gap-x-4 !p-3">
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

/**
 * The report's title row: All reports (`nav`, the page's own address in the list), one **Export** menu (saving the
 * report to open again or be sent, a CSV or an Excel download of it as shown) and Print, which is also how it is saved
 * as a PDF. Each download and print is recorded in the audit log.
 */
export function ExportLink({ report, params, nav }: { report: string; params: Record<string, string | undefined>; nav?: string }) {
  const query = new URLSearchParams(Object.entries(params).filter(([, v]) => v) as [string, string][]).toString();
  const save = `/reports/saved?${new URLSearchParams({ report, ...Object.fromEntries(Object.entries(params).filter(([, v]) => v)) }).toString()}`;
  const csv = `/reports/export/${report}${query ? `?${query}` : ""}`;
  const xlsx = `/reports/export/${report}?${new URLSearchParams([...new URLSearchParams(query), ["format", "xlsx"]]).toString()}`;
  // A report that folds in place (components/Fold.tsx) names `collapse`: its links follow what is folded now.
  const folds = "collapse" in params;
  return (
    <span className="flex flex-wrap gap-2 print:hidden">
      {nav && <ReportsNav current={nav} />}
      <span data-assist="report-export" className="flex flex-wrap gap-2">
        <details data-menu="" className="group">
          <summary data-assist="export-menu" className={SUMMARY}>Export<Icon name="chevron" className={CHEVRON} /></summary>
          <div className="title-menu-panel w-[min(17rem,100%)]">
            {SAVEABLE[report] && (folds
              ? <FoldLink where="self" className={MENU_ITEM} href={save}>Save this report</FoldLink>
              : <Link className={MENU_ITEM} href={save}>Save this report</Link>)}
            {folds ? <FoldLink where="self" plain className={MENU_ITEM} href={csv}>Download CSV</FoldLink> : <a className={MENU_ITEM} href={csv}>Download CSV</a>}
            {folds ? <FoldLink where="self" plain className={MENU_ITEM} href={xlsx}>Download Excel</FoldLink> : <a className={MENU_ITEM} href={xlsx}>Download Excel</a>}
          </div>
        </details>
        <PrintButton report={report} params={params} />
      </span>
    </span>
  );
}

