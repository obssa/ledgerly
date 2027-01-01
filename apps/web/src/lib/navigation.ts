/**
 * Where everything is: the app's sections, in the order an accountant works through the cycle (sell, buy, move cash,
 * keep stock, keep the books, file tax, report). The sidebar, the tabs at the top of each page, the breadcrumb, the
 * quick-create menu and the Ctrl+K search all read this one list, so a page added here appears in all of them.
 * Every href is a page that exists (navigation.test.ts checks).
 */

export type IconName =
  | "home" | "sales" | "purchases" | "bank" | "inventory" | "projects" | "books" | "tax" | "reports" | "settings" | "payroll";

export type NavItem = {
  href: string;
  label: string;
  /** Other words people search for. */
  keywords?: string;
  soon?: boolean;
  /** Shown in the search and the sidebar, not as a tab at the top of the section. */
  tabHidden?: boolean;
  /** 153: shown only while this company setting is on (still opened by its address, and shown while it is open). */
  setting?: NavSetting;
};

/** 153: company settings that put a page in the menu: Delivery notes (Settings, Sales). */
export type NavSetting = "delivery_notes";
/** The company's choices the menu follows; one not known (yet) counts as off. */
export type NavSettings = Partial<Record<NavSetting, boolean>>;

/** Whether a page is in the menu and the search for these settings: always, unless it waits on a setting that is off. */
export const settingAllows = (item: { setting?: NavSetting }, settings: NavSettings): boolean => !item.setting || settings[item.setting] === true;

/**
 * A section's pages as the menu shows them: a page that waits on a setting that is off is left out, unless it is the
 * page open (`here`, from activeHref), so a delivery note opened from its sales order still has its tab.
 */
export function shownItems(items: NavItem[], settings: NavSettings, here: string | null = null): NavItem[] {
  return items.filter((i) => settingAllows(i, settings) || i.href === here);
}

export type NavSection = { id: string; label: string; icon: IconName; hint: string; items: NavItem[] };

export const SECTIONS: NavSection[] = [
  {
    id: "home", label: "Overview", icon: "home", hint: "Today's position",
    items: [{ href: "/", label: "Overview", keywords: "home dashboard kpi" }],
  },
  {
    id: "sales", label: "Sales", icon: "sales", hint: "Quote to cash",
    items: [
      { href: "/customers", label: "Customers", keywords: "clients debtors receivable statement" },
      { href: "/quotes", label: "Quotes", keywords: "estimates proforma" },
      { href: "/sales-orders", label: "Sales orders", keywords: "orders back orders" },
      { href: "/delivery-notes", label: "Delivery notes", keywords: "dispatch shipped goods out", setting: "delivery_notes" },
      { href: "/invoices", label: "Invoices", keywords: "sales bills to customers ar" },
      { href: "/invoices/recurring", label: "Recurring invoices", keywords: "subscription repeat schedule" },
      { href: "/sales-receipts", label: "Cash sales", keywords: "sales receipts pos till" },
      { href: "/payments", label: "Payments received", keywords: "receipts collections receive money" },
      { href: "/credit-notes", label: "Credit notes", keywords: "returns credit memo" },
      { href: "/refunds", label: "Refunds", keywords: "money back customer" },
      { href: "/customers/statements", label: "Statements", keywords: "customer statements balance forward open item send" },
    ],
  },
  {
    id: "purchases", label: "Purchases", icon: "purchases", hint: "Order to pay",
    items: [
      { href: "/suppliers", label: "Suppliers", keywords: "vendors creditors payable" },
      { href: "/purchase-requisitions", label: "Requisitions", keywords: "purchase requests" },
      { href: "/purchase-orders", label: "Purchase orders", keywords: "po lpo" },
      { href: "/goods-received", label: "Goods received", keywords: "grn receiving" },
      { href: "/bills", label: "Bills", keywords: "supplier invoices ap purchases" },
      { href: "/bills/credits", label: "Supplier credits", keywords: "debit notes returns" },
      { href: "/payments-made", label: "Payments made", keywords: "pay suppliers disbursements" },
      { href: "/payments-made/batch", label: "Pay many bills", keywords: "batch payment run" },
      { href: "/payments-made/scheduled", label: "Scheduled payments", keywords: "plan pay later future date bill pay reminder" },
      { href: "/payments-made/bank-file", label: "Bank payment file", keywords: "csv transfer upload", tabHidden: true },
      { href: "/expenses", label: "Expenses", keywords: "spend direct costs receipts" },
      { href: "/expense-claims", label: "Expense claims", keywords: "staff reimbursements" },
      { href: "/suppliers/statements", label: "Statements", keywords: "supplier statements reconcile what we owe" },
    ],
  },
  {
    id: "banking", label: "Banking", icon: "bank", hint: "Cash, wallets, reconciliation",
    items: [
      { href: "/banking", label: "Bank and cash", keywords: "accounts wallets telebirr mpesa petty cash reconcile statements transfers" },
      { href: "/banking/reconciliations", label: "Reconciliations", keywords: "reconcile reconciliation report bank rec statement reconciled through" },
      { href: "/banking/deposits", label: "Bank deposits", keywords: "deposit slip undeposited funds cheques cash bank" },
      { href: "/banking/transfers", label: "Transfers", keywords: "transfer move money between accounts trf top up withdraw" },
      { href: "/banking/rules", label: "Bank rules", keywords: "categorise automatic" },
      { href: "/banking/post-dated", label: "Post-dated cheques", keywords: "cheque pdc" },
    ],
  },
  {
    id: "inventory", label: "Inventory", icon: "inventory", hint: "Products and stock",
    items: [
      { href: "/products", label: "Products and services", keywords: "items sku catalogue" },
      { href: "/products/price-lists", label: "Price lists", keywords: "pricing tiers" },
      { href: "/inventory", label: "Stock on hand", keywords: "warehouses quantities reorder" },
      { href: "/inventory/bins", label: "Bins", keywords: "shelves locations" },
      { href: "/inventory/count", label: "Stock count", keywords: "stocktake physical count" },
      { href: "/inventory/batches", label: "Batches and expiry", keywords: "lots serial expiry" },
      { href: "/inventory/bin-card", label: "Bin card", keywords: "stock card movements" },
    ],
  },
  {
    id: "projects", label: "Projects", icon: "projects", hint: "Jobs, grants and time",
    items: [
      { href: "/projects", label: "Projects", keywords: "jobs grants donors" },
      { href: "/time", label: "Timesheets", keywords: "hours billable time" },
    ],
  },
  {
    id: "books", label: "Accounting", icon: "books", hint: "Ledger, assets, close",
    items: [
      { href: "/accounts", label: "Chart of accounts", keywords: "coa gl codes" },
      { href: "/journal", label: "Journal entries", keywords: "manual journals gl" },
      { href: "/journal/recurring", label: "Recurring journals", keywords: "accruals prepayments schedule" },
      { href: "/journal/reclassify", label: "Reclassify lines", keywords: "move lines wrong account correct recode bulk" },
      { href: "/journal/review", label: "Review queue", keywords: "approval check review" },
      { href: "/fixed-assets", label: "Fixed assets", keywords: "depreciation register ppe" },
      { href: "/leases", label: "Leases", keywords: "right of use ifrs" },
      { href: "/revaluation", label: "Revaluation", keywords: "fx foreign exchange currency" },
      { href: "/opening-balances", label: "Opening balances", keywords: "conversion start" },
      { href: "/close", label: "Close the books", keywords: "period end year end lock checklist" },
      { href: "/tags", label: "Tags", keywords: "labels analysis" },
      { href: "/budgets", label: "Budgets", keywords: "budgeting plan forecast targets" },
    ],
  },
  {
    id: "tax", label: "Tax", icon: "tax", hint: "VAT, withholding, filing",
    items: [
      { href: "/tax", label: "Tax centre", keywords: "vat return calendar erca mor" },
      { href: "/tax?kind=withholding", label: "Withholding", keywords: "wht withholding tax register" },
      { href: "/tax/rates", label: "Tax rates", keywords: "vat tot turnover withholding percentage add rate" },
      { href: "/fixed-assets/tax", label: "Tax depreciation", keywords: "capital allowances" },
      // Posting an invoice queues it for the tax authority today; the page says what works and what waits on the authority.
      { href: "/einvoicing", label: "E-invoicing", keywords: "einvoice mor irn queued registration" },
    ],
  },
  {
    id: "reports", label: "Reports", icon: "reports", hint: "Statements and analysis",
    items: [
      { href: "/reports", label: "Profit and loss", keywords: "income statement p&l pnl" },
      { href: "/reports/balance-sheet", label: "Balance sheet", keywords: "financial position" },
      { href: "/reports/cash-flow", label: "Cash flow", keywords: "cash flow statement" },
      { href: "/reports/trial-balance", label: "Trial balance", keywords: "tb" },
      { href: "/reports/general-ledger", label: "General ledger", keywords: "gl detail" },
      { href: "/reports/ar-ageing", label: "AR ageing summary", keywords: "receivables aged debtors" },
      { href: "/reports/ar-ageing?view=detail", label: "AR ageing detail", keywords: "receivables aged debtors by invoice", tabHidden: true },
      { href: "/reports/ap-ageing", label: "AP ageing summary", keywords: "payables aged creditors" },
      { href: "/reports/ap-ageing?view=detail", label: "AP ageing detail", keywords: "payables aged creditors by bill", tabHidden: true },
      { href: "/reports/payables-receivables-check", label: "Payables and receivables check", keywords: "control account reconcile open items difference", tabHidden: true },
      { href: "/reports/cash-forecast", label: "Cash forecast", keywords: "13 week cash outlook" },
      { href: "/reports/financial-health", label: "Financial health", keywords: "ratios kpi" },
      { href: "/reports/changes", label: "Changes", keywords: "edits who changed what history corrections audit" },
      { href: "/reports/sales", label: "Sales analysis", keywords: "by customer by product", tabHidden: true },
      { href: "/reports/purchases", label: "Purchases analysis", keywords: "by supplier", tabHidden: true },
      { href: "/reports/changes-in-equity", label: "Changes in equity", keywords: "equity statement", tabHidden: true },
      { href: "/reports/notes-pack", label: "Statements and notes", keywords: "notes financial statements print", tabHidden: true },
      { href: "/reports/inventory-valuation", label: "Inventory valuation", keywords: "stock value", tabHidden: true },
      { href: "/reports/stock-movement", label: "Stock movement", keywords: "stock in out", tabHidden: true },
      { href: "/reports/stock-ageing", label: "Stock ageing", keywords: "slow moving", tabHidden: true },
      { href: "/reports/profit-by-dimension", label: "Profit by location, class or project", keywords: "class branch dimension", tabHidden: true },
      { href: "/reports/by-tag", label: "Profit by tag", keywords: "tags", tabHidden: true },
      { href: "/reports/custom", label: "Custom report", keywords: "build own", tabHidden: true },
      { href: "/reports/budget-vs-actuals", label: "Budget vs actuals", keywords: "budget variance plan" },
      { href: "/reports/journal", label: "Journal report", keywords: "journal entries debits credits", tabHidden: true },
      { href: "/reports/transaction-list", label: "Transaction list by date", keywords: "all transactions", tabHidden: true },
      { href: "/reports/invoice-list", label: "Invoice list", keywords: "invoices sales", tabHidden: true },
      { href: "/reports/open-invoices", label: "Open invoices", keywords: "unpaid invoices owed", tabHidden: true },
      { href: "/reports/bill-list", label: "Bill list", keywords: "bills purchases", tabHidden: true },
      { href: "/reports/unpaid-bills", label: "Unpaid bills", keywords: "open bills owe", tabHidden: true },
      { href: "/reports/payments-received", label: "Payments received", keywords: "receipts collections", tabHidden: true },
      { href: "/reports/payments-made", label: "Payments made", keywords: "supplier payments", tabHidden: true },
      { href: "/reports/exchange-gains", label: "Realized gains and losses", keywords: "fx exchange realised", tabHidden: true },
      { href: "/reports/exchange-gains/unrealized", label: "Unrealized gains and losses", keywords: "fx exchange unrealised", tabHidden: true },
      { href: "/reports/saved", label: "Saved reports", keywords: "scheduled email" },
    ],
  },
  {
    id: "payroll", label: "Payroll", icon: "payroll", hint: "Coming later",
    items: [{ href: "/payroll", label: "Payroll", keywords: "salaries pension", soon: true }],
  },
];

/** Company administration, at the foot of the sidebar. */
export const ADMIN: NavSection = {
  id: "admin", label: "Settings", icon: "settings", hint: "Company and team",
  items: [
    { href: "/settings", label: "Company", keywords: "company settings profile name address tin logo contact export data" },
    { href: "/settings/accounting", label: "Accounting", keywords: "books currency calendar fiscal year conversion date time zone date format vat tax approval period lock close exchange rates" },
    { href: "/settings/sales", label: "Sales", keywords: "invoice template pdf payment reminders late interest terms net 30 payment methods" },
    { href: "/settings/forms", label: "Forms", keywords: "customize form content custom fields numbering prefix track classes locations" },
    { href: "/settings/tracking", label: "Tracking", keywords: "locations branches classes departments projects dimensions" },
    { href: "/settings/billing", label: "Plan and billing", keywords: "subscription plan pay trial" },
    { href: "/settings/team", label: "Team", keywords: "users roles invite permissions" },
    { href: "/security", label: "Sign-in security", keywords: "authenticator 2fa mfa sessions password" },
    { href: "/import", label: "Import", keywords: "csv excel migrate move books" },
    { href: "/audit", label: "Audit log", keywords: "history who changed" },
  ],
};

export type CreateAction = { href: string; label: string; group: string; keywords?: string };

/** The quick-create menu and the "Create" results in the search. Each is a form page that exists. */
export const CREATE: CreateAction[] = [
  { group: "Sales", href: "/invoices/new", label: "Invoice", keywords: "bill customer" },
  { group: "Sales", href: "/quotes/new", label: "Quote", keywords: "estimate" },
  { group: "Sales", href: "/sales-orders/new", label: "Sales order" },
  { group: "Sales", href: "/sales-receipts/new", label: "Cash sale", keywords: "sales receipt" },
  { group: "Sales", href: "/payments/new", label: "Payment received", keywords: "receive money" },
  { group: "Sales", href: "/customers/new", label: "Customer", keywords: "client" },
  { group: "Purchases", href: "/bills/new", label: "Bill", keywords: "supplier invoice" },
  { group: "Purchases", href: "/expenses/new", label: "Expense", keywords: "spend receipt" },
  { group: "Purchases", href: "/payments-made/new", label: "Payment made", keywords: "pay supplier" },
  { group: "Purchases", href: "/purchase-orders/new", label: "Purchase order", keywords: "po" },
  { group: "Purchases", href: "/expense-claims/new", label: "Expense claim", keywords: "reimbursement" },
  { group: "Purchases", href: "/suppliers/new", label: "Supplier", keywords: "vendor" },
  { group: "Accounting", href: "/journal/new", label: "Journal entry", keywords: "manual journal" },
  { group: "Accounting", href: "/banking/transfers/new", label: "Transfer", keywords: "move money between accounts bank cash wallet" },
  { group: "Accounting", href: "/banking/deposits/new", label: "Bank deposit", keywords: "deposit slip banked cash cheques payments received undeposited" },
  { group: "Accounting", href: "/products/new", label: "Product or service", keywords: "item" },
  { group: "Accounting", href: "/fixed-assets/new", label: "Fixed asset" },
  { group: "Accounting", href: "/projects/new", label: "Project" },
];

const ALL: { section: NavSection; item: NavItem }[] = [...SECTIONS, ADMIN].flatMap((section) => section.items.map((item) => ({ section, item })));

/** Where a section's name in the menu leads: its first page that exists yet. */
export const firstPage = (section: NavSection): NavItem => section.items.find((i) => !i.soon) ?? section.items[0];

/** The path part of an href, without its query. */
export const pathOf = (href: string): string => href.split("?")[0];

/**
 * The section and page a path belongs to: the longest menu entry that the path starts with, so /invoices/123 is
 * under Invoices and /invoices/recurring is Recurring invoices. Entries with a query (Withholding) never claim a
 * path on their own. Pages outside the menu (/no-access) have no section.
 */
export function locate(pathname: string): { section: NavSection; item: NavItem } | null {
  let best: { section: NavSection; item: NavItem } | null = null;
  for (const entry of ALL) {
    const { href } = entry.item;
    if (href.includes("?") || entry.item.soon) continue;
    const match = href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
    if (match && (!best || href.length > best.item.href.length)) best = entry;
  }
  return best;
}

/**
 * The entry that is open among `items`: one whose query matches the address exactly wins (Withholding on
 * /tax?kind=withholding); otherwise the page's place in the menu (locate).
 */
export function activeHref(items: NavItem[], pathname: string, search: string): string | null {
  const params = new URLSearchParams(search);
  const exact = items.find((i) => i.href.includes("?") && pathOf(i.href) === pathname
    && [...new URLSearchParams(i.href.split("?")[1])].every(([k, v]) => params.get(k) === v));
  return exact?.href ?? locate(pathname)?.item.href ?? null;
}

/** Everything the Ctrl+K search can open: every page, and every quick-create form. */
export type SearchEntry = { href: string; label: string; context: string; terms: string; kind: "page" | "create"; setting?: NavSetting };

export const SEARCH_INDEX: SearchEntry[] = [
  ...ALL.filter(({ item }) => !item.soon).map(({ section, item }) => ({
    href: item.href, label: item.label, context: section.label, kind: "page" as const, setting: item.setting,
    terms: `${item.label} ${section.label} ${item.keywords ?? ""}`.toLowerCase(),
  })),
  ...CREATE.map((c) => ({
    href: c.href, label: `New ${c.label.toLowerCase()}`, context: c.group, kind: "create" as const,
    terms: `new create add ${c.label} ${c.group} ${c.keywords ?? ""}`.toLowerCase(),
  })),
  // 127: Report an issue's own list, from the user menu (not a settings tab).
  { href: "/issues", label: "My reports", context: "Report an issue", kind: "page" as const,
    terms: "my reports report an issue bug problem feedback testing screenshot voice message fixed support" },
  // The company chooser (app/companies), from the company menu and the account menu (not a settings tab).
  { href: "/companies", label: "Switch company", context: "Company", kind: "page" as const,
    terms: "switch company change company choose company open another company your companies all companies clients practice accountant bookkeeper health attention" },
];

/**
 * The entries that match what was typed, best first: every word has to appear; a label that starts with the
 * query ranks above one that only mentions it. Given the company's settings, a page they leave out of the menu is
 * left out here too (153).
 */
export function searchEntries(query: string, limit = 12, settings?: NavSettings): SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const words = q.split(/\s+/);
  return SEARCH_INDEX
    .filter((e) => !settings || settingAllows(e, settings))
    .filter((e) => words.every((w) => e.terms.includes(w)))
    .map((e) => {
      const label = e.label.toLowerCase();
      const score = (label.startsWith(q) ? 0 : label.includes(q) ? 1 : 2) + (e.kind === "create" && !words.some((w) => ["new", "create", "add"].includes(w)) ? 0.5 : 0);
      return { e, score };
    })
    .sort((a, b) => a.score - b.score || a.e.label.length - b.e.label.length)
    .slice(0, limit)
    .map(({ e }) => e);
}
