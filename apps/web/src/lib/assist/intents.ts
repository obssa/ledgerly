import type { Period, PeriodMode } from "./when";

/**
 * What a person can ask the assistant to do, as data: the forms it can open (and how much of each it can fill in),
 * the reports it can open for a period, and the lists it can search. Each entry names the page, the permission the
 * task needs (the offer is left out for a role without it; the page and the API check for themselves all the same)
 * and the words people use for it. lib/assist/parse.ts reads what was typed against these; the tests hold every
 * entry to the app (the page exists, takes its period the way this says, and the permission is a real one).
 *
 * The assistant only ever opens a page. It never saves, approves, posts, pays, sends or deletes.
 */

export type FormId =
  | "invoice" | "quote" | "sales_order" | "cash_sale" | "payment_in" | "customer"
  | "bill" | "expense" | "payment_out" | "purchase_order" | "expense_claim" | "supplier"
  | "journal" | "transfer" | "bank_deposit" | "product" | "fixed_asset" | "project";

/**
 * How much of a form the assistant fills in: a document's party, date and lines; a journal's lines; a contact's or
 * a product's plain fields; only who a payment is from or to; or nothing (it opens the form and the person fills it).
 */
export type Fill = "document" | "journal" | "contact" | "product" | "party" | "open";

export interface FormSpec {
  id: FormId;
  /** The form's page. */
  href: string;
  /** What it is called, after "New": "invoice", "journal entry". */
  label: string;
  /** The permission creating one needs. */
  may: string;
  /** Who it is made out to, if anyone: looked up by name among the company's customers or suppliers. */
  party?: "customer" | "supplier";
  fill: Fill;
  /** The words for it, one thing each ("sales invoice" before "invoice" is not needed: the longest said wins). */
  names: string[];
}

export const FORMS: FormSpec[] = [
  { id: "invoice", href: "/invoices/new", label: "invoice", may: "invoices.create", party: "customer", fill: "document", names: ["invoice", "sales invoice", "customer invoice", "tax invoice"] },
  { id: "quote", href: "/quotes/new", label: "quote", may: "invoices.create", party: "customer", fill: "document", names: ["quote", "quotation", "estimate", "proforma", "proforma invoice", "pro forma", "pro forma invoice"] },
  { id: "sales_order", href: "/sales-orders/new", label: "sales order", may: "invoices.create", party: "customer", fill: "document", names: ["sales order", "customer order"] },
  { id: "cash_sale", href: "/sales-receipts/new", label: "cash sale", may: "payments.receive", party: "customer", fill: "open", names: ["cash sale", "sales receipt", "cash receipt"] },
  { id: "payment_in", href: "/payments/new", label: "payment received", may: "payments.receive", party: "customer", fill: "party", names: ["payment received", "customer payment", "payment in", "money received"] },
  { id: "customer", href: "/customers/new", label: "customer", may: "contacts.create", fill: "contact", names: ["customer", "client", "debtor"] },
  { id: "bill", href: "/bills/new", label: "bill", may: "bills.create", party: "supplier", fill: "document", names: ["bill", "supplier invoice", "vendor invoice", "purchase invoice", "supplier bill", "vendor bill"] },
  { id: "expense", href: "/expenses/new", label: "expense", may: "expenses.create", party: "supplier", fill: "document", names: ["expense"] },
  { id: "payment_out", href: "/payments-made/new", label: "payment made", may: "payments.pay", party: "supplier", fill: "party", names: ["payment made", "supplier payment", "vendor payment", "bill payment", "payment out"] },
  { id: "purchase_order", href: "/purchase-orders/new", label: "purchase order", may: "bills.create", party: "supplier", fill: "open", names: ["purchase order", "lpo", "po"] },
  { id: "expense_claim", href: "/expense-claims/new", label: "expense claim", may: "expenses.claim", fill: "open", names: ["expense claim", "reimbursement", "reimbursement claim", "claim"] },
  { id: "supplier", href: "/suppliers/new", label: "supplier", may: "contacts.create", fill: "contact", names: ["supplier", "vendor", "creditor"] },
  { id: "journal", href: "/journal/new", label: "journal entry", may: "journals.create", fill: "journal", names: ["journal entry", "journal", "manual journal", "general journal", "je"] },
  { id: "transfer", href: "/banking/transfers/new", label: "transfer", may: "banking.transfer", fill: "open", names: ["transfer", "bank transfer", "money transfer"] },
  { id: "bank_deposit", href: "/banking/deposits/new", label: "bank deposit", may: "banking.deposit", fill: "open", names: ["bank deposit"] },
  { id: "product", href: "/products/new", label: "product or service", may: "inventory.items", fill: "product", names: ["product", "service", "item", "stock item", "inventory item"] },
  { id: "fixed_asset", href: "/fixed-assets/new", label: "fixed asset", may: "assets.manage", fill: "open", names: ["fixed asset", "asset"] },
  { id: "project", href: "/projects/new", label: "project", may: "projects.manage", fill: "open", names: ["project"] },
];

export const formOf = (id: FormId): FormSpec => FORMS.find((f) => f.id === id)!;

export interface ReportSpec {
  /** The report's page. */
  href: string;
  /** Its name in the menu. */
  label: string;
  may: string;
  /** How its page takes a period; left out for a report with none (the cash forecast, a budget's own periods). */
  period?: PeriodMode;
  names: string[];
}

export const REPORTS: ReportSpec[] = [
  { href: "/reports", label: "Profit and loss", may: "reports.view", period: "range", names: ["profit and loss", "profit loss", "pnl", "income statement", "statement of profit or loss", "profit report", "profit", "net profit", "net income"] },
  { href: "/reports/balance-sheet", label: "Balance sheet", may: "reports.view", period: "asOf", names: ["balance sheet", "statement of financial position", "financial position"] },
  { href: "/reports/cash-flow", label: "Cash flow", may: "reports.view", period: "range", names: ["cash flow", "cashflow", "cash flow statement", "statement of cash flows"] },
  { href: "/reports/trial-balance", label: "Trial balance", may: "reports.view", period: "asOf", names: ["trial balance", "tb"] },
  { href: "/reports/general-ledger", label: "General ledger", may: "reports.view", period: "range", names: ["general ledger", "ledger", "gl"] },
  { href: "/reports/ar-ageing", label: "AR ageing summary", may: "reports.view", period: "asOf", names: ["ar ageing", "ar aging", "receivables ageing", "receivables aging", "aged receivables", "debtors ageing", "debtors aging", "aged debtors", "accounts receivable ageing", "accounts receivable aging", "receivables", "accounts receivable", "who owes me", "who owes us", "owes me", "owes us", "customers owe", "owed by customers", "owed to me", "owed to us", "customer balances", "customer balance"] },
  { href: "/reports/ap-ageing", label: "AP ageing summary", may: "reports.view", period: "asOf", names: ["ap ageing", "ap aging", "payables ageing", "payables aging", "aged payables", "creditors ageing", "creditors aging", "aged creditors", "accounts payable ageing", "accounts payable aging", "payables", "accounts payable", "i owe", "we owe", "owe suppliers", "owe my suppliers", "owe our suppliers", "owed to suppliers", "supplier balances", "supplier balance"] },
  { href: "/reports/payables-receivables-check", label: "Payables and receivables check", may: "reports.view", period: "asOf", names: ["payables and receivables check", "control account check"] },
  { href: "/reports/cash-forecast", label: "Cash forecast", may: "reports.view", names: ["cash forecast", "cash outlook", "cash flow forecast"] },
  { href: "/reports/financial-health", label: "Financial health", may: "reports.view", period: "closed", names: ["financial health", "financial ratios", "key ratios", "ratios"] },
  { href: "/reports/changes", label: "Changes", may: "reports.view", period: "range", names: ["changes report", "who changed what", "edit history"] },
  { href: "/reports/sales", label: "Sales analysis", may: "reports.view", period: "range", names: ["sales analysis", "sales report", "sales by customer", "sales by product", "sales"] },
  { href: "/reports/purchases", label: "Purchases analysis", may: "reports.view", period: "range", names: ["purchases analysis", "purchase analysis", "purchases report", "purchases by supplier", "purchases"] },
  { href: "/reports/changes-in-equity", label: "Changes in equity", may: "reports.view", period: "range", names: ["changes in equity", "statement of changes in equity", "equity statement"] },
  { href: "/reports/notes-pack", label: "Statements and notes", may: "reports.view", period: "range", names: ["statements and notes", "financial statements", "notes to the financial statements", "notes pack"] },
  { href: "/reports/inventory-valuation", label: "Inventory valuation", may: "reports.view", period: "asOf", names: ["inventory valuation", "stock valuation", "stock value", "inventory value", "value of stock", "value of my stock"] },
  { href: "/reports/stock-movement", label: "Stock movement", may: "reports.view", period: "range", names: ["stock movement", "stock movements", "inventory movement"] },
  { href: "/reports/stock-ageing", label: "Stock ageing", may: "reports.view", period: "asOf", names: ["stock ageing", "stock aging", "inventory ageing", "inventory aging", "slow moving stock"] },
  { href: "/reports/profit-by-dimension", label: "Profit by location, class or project", may: "reports.view", period: "range", names: ["profit by location", "profit by class", "profit by project", "profit by branch", "profit by department"] },
  { href: "/reports/by-tag", label: "Profit by tag", may: "reports.view", period: "range", names: ["profit by tag", "profit by tags"] },
  { href: "/reports/custom", label: "Custom report", may: "reports.view", period: "range", names: ["custom report"] },
  { href: "/reports/budget-vs-actuals", label: "Budget vs actuals", may: "reports.view", names: ["budget vs actuals", "budget vs actual", "budget versus actuals", "budget versus actual", "actual vs budget", "actuals vs budget", "budget variance", "budget report", "budget against actual"] },
  { href: "/reports/journal", label: "Journal report", may: "reports.view", period: "range", names: ["journal report"] },
  { href: "/reports/transaction-list", label: "Transaction list by date", may: "reports.view", period: "range", names: ["transaction list", "transactions list", "all transactions", "transactions by date", "list of transactions"] },
  { href: "/reports/invoice-list", label: "Invoice list", may: "reports.view", period: "range", names: ["invoice list", "list of invoices", "invoices report"] },
  { href: "/reports/open-invoices", label: "Open invoices", may: "reports.view", period: "range", names: ["open invoices", "unpaid invoices", "outstanding invoices", "overdue invoices", "invoices not paid"] },
  { href: "/reports/bill-list", label: "Bill list", may: "reports.view", period: "range", names: ["bill list", "list of bills", "bills report"] },
  { href: "/reports/unpaid-bills", label: "Unpaid bills", may: "reports.view", period: "range", names: ["unpaid bills", "open bills", "outstanding bills", "overdue bills", "bills to pay", "bills not paid"] },
  { href: "/reports/exchange-gains", label: "Realized gains and losses", may: "reports.view", period: "range", names: ["realized gains and losses", "realised gains and losses", "realized gains", "realised gains", "exchange gains", "exchange gains and losses", "fx gains"] },
  { href: "/reports/exchange-gains/unrealized", label: "Unrealized gains and losses", may: "reports.view", period: "asOf", names: ["unrealized gains and losses", "unrealised gains and losses", "unrealized gains", "unrealised gains"] },
  { href: "/tax", label: "Tax centre", may: "tax.view", period: "closed", names: ["vat return", "vat report", "vat", "tax return", "tax report", "tax centre", "tax center", "vat worksheet"] },
  { href: "/tax?kind=withholding", label: "Withholding", may: "tax.view", period: "closed", names: ["withholding", "withholding tax", "withholding report", "withholding register", "wht"] },
];

export type ListId =
  | "customers" | "suppliers" | "products" | "invoices" | "quotes" | "sales_orders" | "cash_sales" | "payments" | "credit_notes"
  | "bills" | "purchase_orders" | "expenses" | "payments_made" | "journal";

export interface ListSpec {
  id: ListId;
  href: string;
  /** Its name in the menu. */
  label: string;
  may: string;
  /**
   * The field of its own search box, for a list that has one: customers, suppliers and products are searched by name
   * (?q=); the lists of documents and payments by number, the customer's or supplier's reference, the name and, for a
   * payment, its reference (?search=, step 13); journal entries by their words or number (?search=). A list without one
   * is opened as it is, and the assistant never pretends it has one.
   */
  search?: "q" | "search";
  /**
   * The report that lists them for one customer or supplier (its ?contact_id=), for the lists that have such a
   * report: "invoices for Abebe" is the Invoice list report, of that customer.
   */
  by?: { report: string; party: "customer" | "supplier" };
  /** Whether the list takes a period (documents do; customers, suppliers and products do not). */
  period: boolean;
  /** One of them, in the words people use. */
  names: string[];
}

export const LISTS: ListSpec[] = [
  { id: "customers", href: "/customers", label: "Customers", may: "contacts.view", search: "q", period: false, names: ["customer", "client", "debtor"] },
  { id: "suppliers", href: "/suppliers", label: "Suppliers", may: "contacts.view", search: "q", period: false, names: ["supplier", "vendor", "creditor"] },
  { id: "products", href: "/products", label: "Products and services", may: "inventory.view", search: "q", period: false, names: ["product", "service", "item", "product and service"] },
  { id: "invoices", href: "/invoices", label: "Invoices", may: "invoices.view", search: "search", by: { report: "/reports/invoice-list", party: "customer" }, period: true, names: ["invoice", "sales invoice"] },
  { id: "quotes", href: "/quotes", label: "Quotes", may: "invoices.view", search: "search", period: true, names: ["quote", "quotation", "estimate"] },
  { id: "sales_orders", href: "/sales-orders", label: "Sales orders", may: "invoices.view", search: "search", period: true, names: ["sales order", "customer order"] },
  { id: "cash_sales", href: "/sales-receipts", label: "Cash sales", may: "invoices.view", search: "search", period: true, names: ["cash sale", "sales receipt"] },
  { id: "payments", href: "/payments", label: "Payments received", may: "payments.view", search: "search", by: { report: "/reports/payments-received", party: "customer" }, period: true, names: ["payment received", "customer payment"] },
  { id: "credit_notes", href: "/credit-notes", label: "Credit notes", may: "invoices.view", search: "search", period: true, names: ["credit note", "credit memo"] },
  { id: "bills", href: "/bills", label: "Bills", may: "bills.view", search: "search", by: { report: "/reports/bill-list", party: "supplier" }, period: true, names: ["bill", "supplier invoice", "vendor invoice", "purchase invoice"] },
  { id: "purchase_orders", href: "/purchase-orders", label: "Purchase orders", may: "bills.view", search: "search", period: true, names: ["purchase order", "lpo", "po"] },
  { id: "expenses", href: "/expenses", label: "Expenses", may: "expenses.view", search: "search", period: true, names: ["expense"] },
  { id: "payments_made", href: "/payments-made", label: "Payments made", may: "payments.view", search: "search", by: { report: "/reports/payments-made", party: "supplier" }, period: true, names: ["payment made", "supplier payment", "vendor payment"] },
  { id: "journal", href: "/journal", label: "Journal entries", may: "accounting.view", search: "search", period: true, names: ["journal entry", "journal", "manual journal"] },
];

export const listOf = (id: ListId): ListSpec => LISTS.find((l) => l.id === id)!;

// ---- What was said -------------------------------------------------------------------------------------------------

/** One line of a document as said. Only what was said is set; a total is never set. */
export interface SaidLine {
  /** The product, the service, or on a purchase what the money went on: looked up by name. */
  item?: string;
  /** "5", "2.5". */
  quantity?: string;
  /** The unit as said ("bags"): kept only if the product is sold in it. */
  unit?: string;
  /** The price of one, to 2 decimals ("1200.00"). */
  price?: string;
}

/** One line of a journal entry as said: the account by its name or code, and the amount on its side. */
export interface SaidEntry { account: string; side: "debit" | "credit"; amount: string }

/** What was said about a new record. Every field is left out unless it was said. */
export interface Said {
  /** Who it is for, as typed: looked up among the company's customers or suppliers, never taken on trust. */
  party?: string;
  /** Its date, as stored ("2026-12-21"). */
  date?: string;
  /** When it is due. */
  due?: string;
  /** A currency named with an amount ("USD"). */
  currency?: string;
  lines?: SaidLine[];
  /** A journal entry's lines and what it is for. */
  entries?: SaidEntry[];
  memo?: string;
  /** An amount said for a payment or a transfer: shown back, since those forms take it from the person. */
  amount?: string;
  /** A new customer, supplier or product: its name and plain details. */
  name?: string;
  email?: string;
  phone?: string;
  taxNumber?: string;
  /** A product's selling price and what it costs to buy, and the unit it is sold in. */
  price?: string;
  cost?: string;
  unit?: string;
  sku?: string;
  /** A product said as a service. */
  service?: boolean;
}

/**
 * What the assistant understood. `guide` is everything that is a question for the guide (how, why, what is) or
 * that it did not fully understand: the guide's answers are shown and nothing is offered. For the others an action
 * is offered and the person chooses whether to take it.
 */
export type Understood =
  | { kind: "guide" }
  /** Start a form, filled in with what was said. `or`: said in a way that fits two forms ("a payment"): both are offered. */
  | { kind: "create"; form: FormId; or?: FormId; said: Said; /** Words it could not use, said back so nothing is dropped unseen. */ unused: string[] }
  | { kind: "report"; href: string; period: Period | null; /** A period it could not read ("FY 2025"), said back. */ unread: string | null }
  /**
   * A list, for a period if one was said, and what was said to look for in it. How that is shown is the list's own
   * way (lib/assist/offer.ts): its search box, the report of one customer's or supplier's, or said back when it has neither.
   */
  | { kind: "find"; list: ListId; text: string; period: Period | null }
  /** One document by its number; `list` when its kind was said ("invoice 12"). */
  | { kind: "document"; number: string; list: ListId | null }
  | { kind: "page"; href: string }
  /** A guided tour was asked for ("walk me through …"): the guide's answer, with its Show me first. */
  | { kind: "tour"; about: string };
