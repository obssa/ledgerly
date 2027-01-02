/**
 * Typed client for the Evenbooks API (apps/api/routes/api.php). Amounts are decimal strings, never numbers.
 * Without LEDGERLY_API_URL the app runs in demo mode on sample data (src/lib/demo.ts).
 */
import type { OnHand } from "./onHand";
/** A report's Filter, as the API takes it (lib/reportFilters.ts apiQuery). */
type ReportQuery = Record<string, string | undefined>;
import type { EntrySource, OpenItem } from "./journal";
import type { Application, PartyOpenItems } from "./applications";
import type { AckKind, EditWarning } from "./editWarnings";

export interface Company {
  id: string;
  /** The paying organisation; several companies can share one (multi-company). */
  organisation_id: string;
  legal_name: string;
  trading_name: string | null;
  country_code: string;
  base_currency: string;
  /** setting_up, live, or archived (read-only, kept out of the switcher). */
  status?: string;
  /** The person's own role in it (owner, accountant, viewer…), for the company chooser. */
  role?: string | null;
}

/** GET /company: the profile and fiscal settings of the company being worked in (Module 1). */
export interface CompanySettings {
  id: string;
  /** Send back on save: the API refuses the save (409) if someone else changed the settings first. */
  version: string;
  country_code: string;
  framework: string;
  status: string;
  legal_name: string;
  trading_name: string | null;
  legal_form: string | null;
  industry: string | null;
  tin: string | null;
  vat_registered: boolean;
  vat_number: string | null;
  /** 120: the day the VAT registration takes effect; empty, from the start of the books. */
  vat_registered_on?: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  region: string | null;
  postal_code: string | null;
  timezone: string;
  accounting_basis: "accrual" | "cash";
  base_currency: string;
  calendar: "gregorian" | "ethiopian";
  /** How dates are written (Settings, Date format); absent means DD/MM/YYYY. */
  date_format?: "DD/MM/YYYY" | "MM/DD/YYYY" | "YYYY-MM-DD";
  fiscal_year_start_month: number;
  conversion_date: string | null;
  /** Nothing may post on or before this date. */
  books_closed_until: string | null;
  /** True once anything is posted: the fields in locked_fields can no longer change. */
  books_started: boolean;
  /** 168: when the opening balances were finished and locked (the conversion date is then locked with them); null while open. */
  opening_locked_at?: string | null;
  /** 100: whether the company has a logo (served at /company-logo). */
  has_logo?: boolean;
  locked_fields: string[];
  fiscal_years: { starts_on: string; ends_on: string; status: string }[];
  /** Above these amounts someone other than the creator approves (invoices, bills, manual journals). */
  approval?: Partial<Record<"invoice_above" | "bill_above" | "journal_above", string>>;
  /** Payment reminders: emailed to the customer so many days after an invoice falls due (048). */
  reminders?: { enabled: boolean; days: number[] };
  /** Email reminders of tax returns due (054): on unless turned off. */
  tax_reminders?: boolean;
  /** 127: Report an issue shown to everyone in the company (on unless turned off). */
  issue_reports?: boolean;
  /** 153: sales orders delivered in parts on delivery notes that take the goods out of stock; off unless switched on. */
  delivery_notes?: boolean;
  /** The assistant (Help in the top bar, answers from the guide) for everyone in the company: on unless turned off. */
  assistant?: { enabled: boolean;
    /** Getting started on the Overview: shown to a new company until an owner or admin hides it (or brings it back). */
    getting_started?: boolean;
    /** The steps of Getting started this company marked as not needed ("opening", "team"). */
    skipped?: string[];
    /** Checks before saving that the company switched off. */
    checks_off?: string[];
    /** 166: questions the assistant could not answer are kept 90 days for the guide (on unless switched off). */
    questions?: boolean };
  /** 160: the roles that see an account's balance when choosing it (owners and admins always do). */
  balance_roles?: string[];
  /** Who must use an authenticator app to work here (SECURITY.md S2): owners and admins (default), everyone, or nobody. */
  authenticator?: AuthenticatorPolicy;
  /** 110: the default Amounts are of new documents. */
  amounts_are?: TaxMode;
  /** 146: official exchange rates offered on forms or not, and which figure where the source publishes several. */
  rates?: { source: "official" | "off"; figure: RateFigure | null };
  /** 111: Customize. */
  form_content?: FormContent;
  /** Interest on late payment (079): an annual rate and the income account it goes to. */
  late_interest?: { rate: string | null; account_id: string | null };
  /** 163: the rates expense claims pay mileage (a km) and daily allowance (a day) at, each with its expense account; null rate = not offered. */
  claims?: Record<ClaimKind, { rate: string | null; account_id: string | null }>;
  /** How invoices look on paper and as PDF files. */
  invoice_template?: { accent: string | null; payment_details: string | null; footer: string | null;
    /** The terms and conditions printed on each kind of document. */
    terms_invoice?: string | null; terms_quote?: string | null; terms_sales_order?: string | null;
    terms_purchase_order?: string | null };
  /** 104: real books its owners may empty and fill with the sample (can.test_books). */
  test_company?: boolean;
  can: { manage: boolean; close_periods: boolean; reopen_periods: boolean; enter_rates: boolean; manage_dimensions: boolean; approve_invoices?: boolean; approve_bills?: boolean; adjust_stock?: boolean; test_books?: boolean; see_balances?: boolean;
    /** The assistant is on for this deployment and this company, and the person's role has it. */
    assistant?: boolean;
    /** What the person's role lets them do (permission names): the assistant offers a guided tour only for those. */
    assistant_may?: string[];
    /** The panel may offer the AI built into the person's browser (the deployment's switch; used once they say yes). */
    assistant_on_device?: boolean;
    /** 166: a question the assistant could not answer is kept 90 days for the guide (the panel says so). */
    assistant_questions?: boolean };
  options: { tax_id_label: string; calendars: string[]; legal_forms: string[]; income_accounts?: ListedAccount[]; income_accounts_above?: ListedAccount[]; issue_reports?: boolean; assistant?: boolean; assistant_checks?: Record<string, string>;
    expense_accounts?: ListedAccount[]; expense_accounts_above?: ListedAccount[] };
}

/** GET /currencies: the base currency and the foreign currencies a company works in, with each one's latest rate. */
export interface Currencies {
  base_currency: string;
  data: { currency: string; is_enabled: boolean; latest_rate: string | null; latest_rate_date: string | null;
    /** The accounts kept in this currency. */
    accounts?: { id: string; code: string; name: string }[] }[];
  /** A rate older than this many days is not used for a new document. */
  rate_max_age_days?: number;
  /** 146: where this company's official rates come from, its choice, and today's official rate of each currency in use. */
  official?: OfficialRates;
}

/** What the National Bank of Ethiopia publishes for each currency. */
export type RateFigure = "weighted_average" | "buying" | "selling";

/** 146: the official exchange rates of a company (read only; the company's own rate of a day always comes first). */
export interface OfficialRates {
  source: "nbe" | "frankfurter";
  /** The central bank the rates are from, when there is one for the country. */
  name: string | null;
  /** How the source is credited on screen: "Source: National Bank of Ethiopia", "Rates via Frankfurter". */
  credit: string;
  /** The figures to choose between; empty where the source publishes one rate. */
  figures: RateFigure[];
  setting: { source: "official" | "off"; figure: RateFigure | null };
  /** By currency: the newest official rate of the last week, with its day and source in words. */
  rates: Record<string, { rate: string; rate_date: string; source_label: string; reference: boolean }>;
}

export interface Account {
  id: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense";
  subtype?: string | null;
  system_key: string | null;
  /** Set for a bank or wallet account kept in a foreign currency. */
  currency: string | null;
  is_active: boolean;
  /** 152: an owner or admin marked it as one that can pay bills, beside the bank, wallet and cash accounts. */
  pays_bills?: boolean;
  /** The account it sits under, if any (a savings account under its current account). */
  parent_id?: string | null;
  /**
   * Step 9, only for a role that may see the books or the bank: the balance in the account's own currency with its
   * natural sign (positive for money in the bank, a debt owed, income earned), that currency, and debits less credits
   * in the company's currency.
   */
  balance?: string;
  balance_currency?: string;
  balance_base?: string;
}

/** GET /opening-balances: the trial balance entered as at the conversion date. */
/** An old balance on a sub-account under accounts receivable or payable, before it is moved onto a name's account. */
export interface MoveOffer {
  account: { id: string; code: string; name: string };
  side: "receivable" | "payable";
  /** "Accounts receivable" or "Accounts payable". */
  label: string;
  control: { id: string; code: string; name: string };
  /** Debits less credits; amount is the same without its sign. */
  balance: string;
  amount: string;
  /** What the amount becomes on the name's account: owed, or a credit not applied. */
  direction: "owed" | "credit";
  /** The customer or supplier to suggest: the one name on its lines, or the one called what the account is. */
  contact: { id: string; name: string } | null;
  approval_limit: string | null;
}

/** What a move did, or asked for when it waits for approval. */
export interface Moved {
  account: { id: string; code: string; name: string };
  amount: string;
  balance_left: string;
  side: "receivable" | "payable";
  direction: "owed" | "credit";
  control: { id: string; code: string; name: string };
  contact: { id: string; name: string };
  entry_id: string | null;
  item: { id: string; direction: string; amount: string; amount_open: string } | null;
  /** The journal waiting for approval, when the move is above the approval limit. */
  request_id?: string | null;
  status: "posted" | "waiting for approval";
}

export interface OpeningBalances {
  conversion_date: string | null;
  base_currency: string;
  journal_entry: { id: string; number: number; entry_date: string } | null;
  /**
   * Debit and credit in the company's currency; for an account kept in another currency also its balance in that
   * currency and the rate it was entered at.
   */
  lines: { account_id: string; debit: string; credit: string; currency?: string; foreign_debit?: string; foreign_credit?: string; fx_rate?: string | null }[];
  /** Debits minus credits of the lines; booked to Opening balance equity as the balancing line. */
  difference: string;
  /**
   * Receivables, payables and stock on the conversion date, from the open invoices, bills, credits and opening stock
   * behind them: the trial balance's own figures. Accounts with no balance are left out.
   */
  detail_balances?: OpeningDetailBalance[];
  /** What neither the lines nor the open items explain: zero when the opening position balances. */
  unexplained?: string;
  /** System keys of control accounts whose opening balance comes from their detail, not one figure. */
  from_detail: string[];
  /** The company's rate on the conversion date (or the week before) for each currency an account is kept in; null when none. */
  rates?: Record<string, { rate: string; rate_date: string } | null>;
  /** Open invoices and bills brought in from the old books at conversion (057), not voided. */
  documents?: OpeningDocument[];
  /** Customers' credits and advances to suppliers brought in at conversion (140): open items of journals, not documents. */
  credits?: { id: string; journal_entry_id: string; number: string | null; side: "receivable" | "payable"; contact: { id: string; name: string }; currency: string; amount: string; amount_open: string }[];
  /** 168: when and by whom they were finished and locked; null while they are open. Once locked nothing on the page changes. */
  locked?: { at: string; by: { id: string; name: string | null } } | null;
  /** What was brought in, for the check before locking. */
  summary?: OpeningSummary;
  /** Opening balance equity as at the conversion date, credit less debit: offered to be moved to zero as they are locked. */
  equity_left?: string;
  /** Where it may be moved: active equity accounts in the company's currency, Retained earnings first. Empty once locked. */
  equity_accounts?: { id: string; code: string; name: string; system_key: string | null }[];
  /** enter and lock: allowed now; take_part: the role enters or locks them at all, locked or not. */
  can: { enter: boolean; lock?: boolean; take_part?: boolean };
}

/** 168: what the opening balances brought in from the old books, by kind. */
export interface OpeningSummary {
  lines: number;
  invoices: { count: number; open: { currency: string; amount: string }[] };
  bills: { count: number; open: { currency: string; amount: string }[] };
  credits: { count: number; open: { currency: string; amount: string }[] };
  stock: { items: number; value: string };
  fixed_assets: { count: number; cost: string };
  /** Nothing at all: a new business whose books start on the conversion date. */
  nothing: boolean;
}

/** A control account's balance on the conversion date, from the detail behind it (open invoices, bills, stock). */
export interface OpeningDetailBalance {
  account_id: string;
  code: string;
  name: string;
  system_key: "accounts_receivable" | "accounts_payable" | "inventory" | string;
  debit: string;
  credit: string;
}

export interface OpeningDocument {
  id: string;
  type: "invoice" | "bill";
  number: string;
  /** A bill's supplier invoice number. */
  reference: string | null;
  contact: { id: string; name: string } | null;
  issue_date: string;
  due_date: string | null;
  currency: string;
  total: string;
  amount_due: string;
  status: string;
}

/** Create statements: the kind, the period and who. */
export type StatementType = "balance_forward" | "open_item" | "transaction";
export interface StatementsQuery { type?: StatementType; from?: string; to?: string; contact_id?: string; who?: "balance" | "overdue" | "all" }
export interface ContactStatementLine {
  date: string; type: string; reference: string | null; document_id: string | null; payment_id?: string | null; journal_entry_id?: string | null;
  /** What the line opens (sourceHref): the record that made its entry, and the entry. */
  source?: EntrySource | null; entry_id?: string | null;
  memo?: string | null; due_date: string | null;
  days_overdue?: number; charge?: string; payment?: string; amount: string; total?: string; balance: string | null;
}
export interface ContactStatements {
  type: StatementType; from: string; to: string; currency: string; buckets: string[]; more: boolean;
  statements: { contact: { id: string; name: string; tax_id: string | null; email: string | null }; opening: string | null; closing: string;
    ageing: Record<string, string>; lines: ContactStatementLine[] }[];
}

/** Customize (111): what the sales and purchase forms show, how classes and locations are tracked, custom fields. */
export interface FormContent {
  sales: Record<FormField, boolean>;
  purchases: Record<FormField, boolean>;
  track_classes: "off" | "transaction" | "line";
  track_locations: "off" | "transaction" | "line";
  custom_fields: { name: string; sales: boolean; purchases: boolean; print: boolean }[];
  /** The columns the bank deposit and the journal entry forms show on their lines (2 Jan 2027). Left out: all shown. */
  bank_deposit?: Record<TrackedColumn, boolean>;
  journal?: Record<TrackedColumn, boolean>;
}
/** A tracking column of a line: its class, location or project. */
export type TrackedColumn = "class" | "location" | "project";
export type FormField = "service_date" | "sku" | "shipping" | "email_cc_bcc" | "message_on_statement" | "discount" | "deposit" | "tags" | "attachments" | "line_account";

/** Amounts are (110): exclusive of tax, inclusive of tax, or out of scope of tax. */
export type TaxMode = "exclusive" | "inclusive" | "out_of_scope";

/**
 * A payment method of the company's (173): one of the six built in, named as its kind ("Bank transfer"), or one of its
 * own ("Telebirr business") working like one of them for good. Switched off, never deleted.
 */
export interface PaymentMethod {
  id: string;
  name: string;
  works_like: "cash" | "bank_transfer" | "cheque" | "card" | "mobile_money" | "other";
  active: boolean;
  built_in: boolean;
}

/** GET /payment-methods: the methods, and whether this member adds one (payment_methods.create) or renames and switches off (company.manage). */
export interface PaymentMethodList {
  data: PaymentMethod[];
  can: { add: boolean; manage: boolean };
}

/** The Terms (109): days ("Net 30"), or a day of the month ("Due end of month" is day 31, the last). */
export interface PaymentTerm {
  id: string;
  name: string;
  kind: "days" | "day_of_month";
  days: number | null;
  day_of_month: number | null;
  /** A document dated within this many days of the day falls due the next month. */
  next_month_within: number;
  is_active: boolean;
}

/** GET /numbering: how each type of document is numbered, and the number the next posted one would get. */
export interface Numbering {
  doc_type: string;
  mode: "automatic" | "manual";
  prefix: string;
  /** The date in the number (116): month and year of the document (default), its fiscal year, or none. */
  date_part?: "month_year" | "fiscal_year" | "none";
  /** Mirrors date_part: whether the counter restarts each fiscal year. */
  include_year: boolean;
  padding: number;
  /** Custom transaction numbers: a person may type their own number instead of the next one. */
  allow_custom?: boolean;
  next_number: string;
}

/** A location (branch, site), class (department) or project that transactions are tagged with. */
export interface Dimension {
  id: string;
  kind: "location" | "class" | "project";
  code: string;
  name: string;
  is_active: boolean;
}

export interface Address {
  line1?: string;
  line2?: string;
  city?: string;
  region?: string;
  postal_code?: string;
  country?: string;
}

/** A customer (Module 2). Amounts are decimal strings; open_balance is in the base currency. */
export interface Customer {
  id: string;
  name: string;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  website?: string | null;
  currency: string | null;
  payment_terms_days: number;
  /** 109: their usual term (Terms); the days follow it. */
  payment_terms_id?: string | null;
  credit_limit: string | null;
  /** 080: the price list (customer group) they buy at. */
  price_list_id?: string | null;
  tax_exempt?: boolean;
  tax_exempt_reason?: string | null;
  address?: Address;
  delivery_address?: Address;
  notes?: string | null;
  is_active: boolean;
  /** The one balance, net: owes less not_applied, in the company's currency (below zero when more waits than is owed). */
  open_balance: string;
  /** What is owed and open: invoices or bills, and amounts owed by journal. */
  owes?: string;
  /** What waits to be used: credits, payments not applied, credits by journal. */
  not_applied?: string;
  /** Of what is owed, what is past its due date. */
  overdue?: string;
  /**
   * The net in other currencies, in them (the open balance above is all of it, in the company's currency), with how
   * many items are owed in each (invoices or bills, and amounts owed by journal).
   */
  open_foreign?: { currency: string; amount: string; count?: number }[];
  /** What is open in each currency, the company's own first, each in it (customers and suppliers, one at a time). */
  open_by_currency?: OpenInCurrency[];
  recent_invoices?: { id: string; number: string | null; issue_date: string; due_date: string | null; currency: string; total: string; amount_due: string; status: string }[];
  /** receive: may record a payment from them (payments.receive); invoice: may write them an invoice (invoices.create). */
  can?: { create: boolean; edit: boolean; receive?: boolean; invoice?: boolean };
}

/** A count of open documents and what they come to, a decimal string in the row's currency. */
export interface OpenCount {
  count: number;
  amount: string;
}

/**
 * GET customers/{id} and suppliers/{id}: what is open in one currency, in it. owed: invoices or bills still open, and
 * amounts owed by journal (by_journal of them); credits: what is not applied (credit notes or supplier credits,
 * payments not applied, credits by journal); net: owed less credits; quotes (customers only): sent and still valid, or
 * accepted; orders: sales orders sent or confirmed, or purchase orders issued, and not yet closed (each at its total).
 */
export interface OpenInCurrency {
  currency: string;
  owed: OpenCount & { by_journal: number };
  credits: OpenCount & { by_journal: number };
  net: string;
  quotes?: OpenCount;
  orders: OpenCount;
}

export interface Contact {
  id: string;
  name: string;
  tax_id: string | null;
}

/** Module 5: a place the company keeps money, a ledger account of its own. */
export interface BankAccount {
  id: string;
  code: string;
  name: string;
  kind: "bank" | "mobile_money" | "cash" | "undeposited_funds";
  currency: string;
  is_active: boolean;
  bank_details: { bank_name?: string; account_number?: string; branch?: string; provider?: string; wallet_number?: string };
  balance: string;
  balance_base: string;
  /** A petty cash float, and what it takes to bring the box back up to it. */
  float_amount?: string | null;
  top_up?: string | null;
  /** A sub-account's parent (a savings account under its current account). */
  parent_id?: string | null;
  /** The code a new sub-account under it takes (1100: 11001), in the list. */
  next_sub_code?: string | null;
  /** In the list: where the latest finished reconciliation ended, and that reconciliation (its report). */
  reconciled_through?: string | null;
  last_reconciliation_id?: string | null;
  can?: { manage: boolean; transfer: boolean; deposit: boolean; revalue?: boolean };
}

/** An account named on a transfer, with the currency it is kept in. */
export type TransferAccount = { id: string; code: string | null; name: string | null; kind?: string | null; currency?: string };

/** A transfer between accounts in the list (148): as it stands; an edited one shows its latest version. number: "TRF-12". */
export interface TransferRow {
  id: string;
  number: string;
  version: number;
  date: string;
  status: "posted" | "voided";
  memo: string | null;
  from_account: TransferAccount;
  to_account: TransferAccount;
  amount: string;
  currency: string;
  amount_received: string;
  received_currency: string;
  fee: string;
}

/**
 * One transfer (148), a version of it: the two accounts, what was sent and what arrived, each in its account's
 * currency, the rates, the fee, its entry (two between two different foreign currencies: out_entry, then journal_entry)
 * and every version under its number. correct_blocked: why it cannot be edited or voided now, in words.
 */
export interface TransferDetail extends Omit<TransferRow, "status"> {
  lock_version: number;
  status: "posted" | "voided" | "replaced";
  fx_rate: string | null;
  fx_rate_to: string | null;
  base_currency: string;
  journal_entry: { id: string; number: number } | null;
  out_entry: { id: string; number: number } | null;
  entries: { id: string; number: number }[];
  reversal_entries: { id: string; number: number }[];
  created_by: string | null;
  created_at: string | null;
  voided: { at: string | null; by: string | null; reason: string | null } | null;
  edit_reason: string | null;
  replaced_by: { id: string; version: number } | null;
  /** The version that stands today, when this is an earlier one. */
  standing: { id: string; version: number } | null;
  versions: { id: string; version: number; status: string; at: string | null; by: string | null; reason: string | null }[];
  correct_blocked: string | null;
  /** What an edit, a void or a reversal asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  can: { correct: boolean; void: boolean };
}

/** A bank deposit in the list (131): as it stands; an edited one shows its latest version. */
export interface BankDepositRow {
  id: string;
  number: number;
  version: number;
  date: string;
  status: "posted" | "voided";
  slip_number: string | null;
  memo: string | null;
  total: string;
  currency: string;
  account: { id: string; code: string; name: string };
  entry_number: number | null;
  lines: number;
}

/**
 * A payment received into undeposited funds, waiting to be banked. amount: what it put there (less the bank's fee), in
 * its own currency; booked: what that was worth in the company's currency when it was received.
 */
export interface WaitingPayment {
  id: string;
  date: string;
  contact_id: string | null;
  received_from: string | null;
  method: string;
  /** 173: which of the company's methods (null: a payment from before, its kind's built-in). */
  payment_method_id?: string | null;
  reference: string | null;
  currency: string;
  amount: string;
  booked: string;
}

/** An account named on a deposit; kind when it is a bank, wallet or cash account (money from another of the company's own). */
export type DepositAccount = { id: string; code: string | null; name: string | null; kind?: "bank" | "mobile_money" | "cash" | null };

export interface BankDepositLine {
  line_no: number;
  kind: "payment" | "other";
  payment_id: string | null;
  payment_date: string | null;
  /** A payment in another currency than the deposit's: what it was in its own (less the fee). amount is what the bank gave. */
  payment?: { currency: string; amount: string } | null;
  contact_id: string | null;
  received_from: string | null;
  account: DepositAccount | null;
  description: string | null;
  method: string | null;
  payment_method_id?: string | null;   // 173
  reference: string | null;
  /** Before tax when the line has a tax code (171); its tax beside it, of its sign ("0.00" without a code). */
  amount: string;
  tax_rate_id?: string | null;
  tax_code?: string | null;
  /** 0.15 = 15% */
  tax_rate?: string | null;
  tax_amount?: string;
  location_id: string | null;
  class_id: string | null;
  project_id: string | null;
  location: string | null;
  class: string | null;
  project: string | null;
}

/** A deposit's tax at one rate (171): what its lines at it are before tax, and their tax. */
export interface BankDepositTax { tax_rate_id: string; code: string; name: string; rate: string; taxable: string; tax: string }

export interface BankDepositDetail {
  id: string;
  number: number;
  version: number;
  status: "posted" | "voided" | "replaced";
  date: string;
  /** The account's currency; with its rate to the company's (1 in the company's own). */
  currency: string;
  fx_rate?: string;
  base_currency?: string;
  /** In another currency: what the account took, in the company's currency. */
  total_base?: string | null;
  bank_account: DepositAccount;
  memo: string | null;
  slip_number: string | null;
  cash_back: { account: DepositAccount | null; amount: string; memo: string | null } | null;
  total: string;
  /** 171: whether its other money was typed before tax or including it (182: or is out of scope of tax); its lines before tax; the tax by rate and in all. */
  amounts_are?: TaxMode;
  subtotal?: string;
  tax_total?: string;
  taxes?: BankDepositTax[];
  lines: BankDepositLine[];
  journal_entry: { id: string; number: number } | null;
  created_by: string | null;
  created_at: string;
  voided: { at: string; by: string | null; reason: string } | null;
  edit_reason: string | null;
  replaced_by: { id: string; version: number } | null;
  versions: { id: string; version: number; status: string; at: string; by: string | null; reason: string | null }[];
  blocked: string | null;
  /** What an edit, a void or a reversal asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  can: { edit: boolean; void: boolean };
}

/** What the deposit form offers. */
export interface BankDepositOptions {
  base_currency: string;
  next_number: number;
  /** Each in its currency; balance in that currency, only for whoever may see balances (160). */
  bank_accounts: { id: string; code: string; name: string; kind: "bank" | "mobile_money" | "cash"; parent_id: string | null; currency: string; balance?: string }[];
  /** In the company's currency; only for whoever may see balances (160). */
  undeposited_balance?: string;
  /** Every payment waiting, in any currency. */
  waiting: WaitingPayment[];
  /** Every account a line may use, with the currency it is kept in: a deposit takes those in its currency or the company's. */
  accounts: { id: string; code: string; name: string; type: string; subtype: string | null; system_key: string | null; parent_id: string | null; currency: string }[];
  /** The main accounts above those of accounts that a deposit may not use (archived, kept by documents): headings. */
  accounts_above?: ListedAccount[];
  names: { id: string; name: string; kind: "customer" | "supplier" | "other" }[];
  dimensions: { id: string; kind: "location" | "class" | "project"; name: string }[];
  /** 171: the VAT and turnover tax rates other money may take (the form offers those in force on the deposit's date). */
  tax_rates?: { id: string; code: string; name: string; kind: string; rate: string; effective_from: string; effective_to: string | null }[];
  /** How a new deposit's other money is typed, as the company's documents are (182: out of scope of tax too); an edit's own. */
  amounts_are?: TaxMode;
  /**
   * For a customer or supplier added from Received from (2 Jan 2027): the terms in use, the company's currencies (its
   * own first) and its country, as the small form asks them.
   */
  payment_terms?: PaymentTerm[];
  currencies?: string[];
  country?: string;
  /** `add_contact`: this person may add a customer or supplier, so Received from offers to. */
  can: { create: boolean; add_contact?: boolean };
}

/** Module 5: one count of a cash box, by a named person; a difference was posted to cash over and short. */
export interface CashCount {
  id: string;
  counted_on: string;
  counted_by: string;
  denominations: Record<string, number>;
  counted: string;
  book_balance: string;
  difference: string;
  entry: number | null;
  note: string | null;
  recorded_at: string;
}

export interface BankRegister {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  account: BankAccount;
  currency: string;
  from: string;
  to: string;
  opening: string;
  closing: string;
  lines: { date: string; entry: number; entry_id?: string | null; source?: EntrySource | null; source_type: string; type?: string; number?: string | null; memo: string | null; description: string | null; contact: string | null; in: string; out: string; balance: string;
    /** A foreign account's line in the company's currency, and the rate it was booked at (none for a revaluation). */
    amount_base?: string; rate?: string | null }[];
  /** A foreign account: the company's currency and the balance brought forward in it. */
  base_currency?: string;
  opening_base?: string;
  /** A foreign account: its balance in the company's currency at the end of the period, beside the closing in its own. */
  closing_base?: string;
  /** What the user may do here: clear the value left over at a nil foreign balance (revalue). */
  can?: { manage: boolean; transfer: boolean; deposit: boolean; revalue?: boolean };
}

/** Module 5: one line of a bank, wallet or cash statement, and how it is explained in the books. */
export interface StatementLine {
  id: string;
  account_id: string;
  date: string;
  description: string;
  reference: string | null;
  amount: string;
  balance_after: string | null;
  status: "imported" | "matched" | "categorised" | "excluded" | "reconciled";
  note: string | null;
  source: string;
  entry: { id: string; number: number; date: string; memo: string | null; source_type: string; status: string; type?: string; reference?: string | null; source?: EntrySource | null } | null;
  suggestions?: { journal_line_id: string; entry: number; date: string; memo: string | null; description: string | null; contact: string | null; source_type: string; type?: string; number?: string | null; days_apart: number }[];
  /** 076: the bank rule that fits a line to review: where it would categorise it. */
  rule?: { rule_id: string; name: string; account: { id: string; code: string; name: string }; contact: { id: string; name: string } | null; memo: string | null; class_id?: string | null } | null;
  /** The assistant: for a line no rule fits, the account most lines like it went to before (`words`: what they have in common, for a rule). */
  learned?: { account: { id: string; code: string; name: string }; uses: number; of: number; words: string | null } | null;
}

/** GET /reports/cash-forecast: from the cash held today, what is due in and out week by week. */
export interface CashForecast {
  as_of: string; weeks: number; opening: string; closing: string; goes_below_zero: boolean;
  overdue: { receivables: string; payables: string };
  lowest: { week: number; from: string; closing: string } | null;
  data: { week: number; from: string; to: string; receivables: string; payables: string; cheques_in: string; cheques_out: string; recurring_in?: string; recurring_out?: string; orders_in?: string; orders_out?: string; scheduled_out?: string; in: string; out: string; net: string; closing: string }[];
}

/** GET /reports/kpis: the home page's key figures, from the books as they stand. */
export interface Kpis {
  as_of: string; currency: string;
  cash: { now: string; month_ago: string; change: string };
  receivable: { balance: string; overdue: string; overdue_count: number };
  payable: { balance: string; due_this_week: string; due_this_week_count: number };
  month: { from: string; to: string; last_from: string; last_to: string; sales: string; sales_last: string | null; net_profit: string; net_profit_last: string | null };
}

/** A recurring invoice (077): an invoice repeated on a schedule. */
export interface RecurringInvoice {
  id: string; name: string; contact_id: string; customer: string; currency: string; frequency: "weekly" | "monthly" | "quarterly" | "yearly";
  next_on: string; ends_on: string | null; post: boolean; is_active: boolean; made_count: number; last_made_on: string | null; last_error: string | null;
  posts_as_name?: string | null; lines: number;
}

/** A bank rule (076): how a kind of statement line is categorised. */
export interface BankRule {
  id: string; name: string; bank_account_id: string | null; bank_account: string | null; direction: "in" | "out" | "any"; contains: string;
  amount_min: string | null; amount_max: string | null; target_account_id: string; target_code: string; target_name: string;
  contact_id: string | null; contact_name: string | null; memo: string | null; priority: number; is_active: boolean;
  /** 114: the class the lines it categorises go to. */
  class_id?: string | null; class_name?: string | null;
}

export interface StatementLines {
  account: { id: string; code: string; name: string; currency: string; kind?: string };
  status: StatementLine["status"] | "all";
  counts: Record<StatementLine["status"], number>;
  data: StatementLine[];
  can: { review: boolean };
}

/** Module 5: a bank statement agreed with the books. A draft carries its entries; a finished one its saved report. */
export interface ReconciliationSummary {
  id: string;
  account_id: string;
  status: "draft" | "completed" | "undone";
  statement_date: string;
  opening_balance: string;
  ending_balance: string;
  completed_at: string | null;
  undone_at: string | null;
  undo_reason: string | null;
  /** 150: changed after it was completed (confirmed edits, voids, reversals); null when it was not. */
  changed?: ReconciliationChangedMark | null;
}

/** How many changes, how many took a tick off, and the net difference (new less old) in the account's currency. */
export interface ReconciliationChangedMark { count: number; released: number; difference: string }

/**
 * 150: one confirmed change to a transaction a completed reconciliation had ticked. 'carried': edited with its bank
 * side as it was, the tick moved to the corrected line. 'released': the bank side changed, or it was voided or
 * reversed, and the tick came off. The transaction is linked as it stands now.
 */
export interface ReconciliationChange {
  id: string;
  kind: "carried" | "released";
  reconciliation: { id: string; statement_date: string; status: ReconciliationSummary["status"] };
  account: { id: string; code: string; name: string; currency: string };
  entry_id: string;
  number: string | null;
  source: EntrySource | null;
  memo: string | null;
  old: { journal_line_id: string; date: string; amount: string };
  new: { journal_line_id: string; date: string; amount: string } | null;
  difference: string;
  reason: string;
  by: string | null;
  at: string;
}

export interface ReconciliationChangeList {
  data: ReconciliationChange[];
  /** The net difference of every change the filters give, not only this page; null when their accounts are in different currencies. */
  difference: string | null;
  page: number;
  more: boolean;
}

export interface ReconciliationLine {
  journal_line_id?: string;
  date: string;
  entry: number;
  /** What the line opens (sourceHref). A report saved before lines carried links finds them again by the entry number. */
  entry_id?: string | null;
  source?: EntrySource | null;
  source_type: string;
  /** The transaction's type and its own number (invoice no., payment reference). */
  type?: string;
  number?: string | null;
  memo: string | null;
  contact: string | null;
  amount: string;
  on_statement: boolean;
  cleared?: boolean;
  /** 150 (a draft's line): it came off an earlier reconciliation after a confirmed change; tick it if the statement shows it. */
  came_off?: boolean;
}

export interface Reconciliation extends ReconciliationSummary {
  account: { id: string; code: string; name: string; currency: string };
  can: { reconcile: boolean };
  /** A draft's entries up to the statement date; null once finished (see cleared and outstanding). */
  lines: ReconciliationLine[] | null;
  cleared_in?: string;
  cleared_out?: string;
  cleared_balance?: string;
  difference?: string;
  outstanding_total?: string;
  book_balance?: string;
  /** The saved report of a finished reconciliation. */
  opening?: string;
  ending?: string;
  cleared?: ReconciliationLine[];
  outstanding?: ReconciliationLine[];
  /** Who finished it (a finished one only). */
  completed_by?: string | null;
  /** 150, a finished one: what confirmed changes did to it since, oldest first. The saved figures above stay as they were. */
  changes?: ReconciliationChange[];
  /** 150, a draft: changes that took lines off earlier reconciliations of the account, not ticked again since. */
  came_off?: ReconciliationChange[];
}

/** A reconciliation in the list across accounts: its account, and the totals of its saved report once finished. */
export interface ReconciliationRow extends ReconciliationSummary {
  account: { id: string; code: string; name: string; currency: string } | null;
  cleared_in: string | null;
  cleared_out: string | null;
  outstanding_total: string | null;
  book_balance: string | null;
  completed_by: string | null;
}

export interface ReconciliationList {
  data: ReconciliationRow[];
  page: number;
  more: boolean;
  can: { reconcile: boolean };
}

export interface Reconciliations {
  account: { id: string; code: string; name: string; currency: string; kind?: string };
  data: ReconciliationSummary[];
  draft_id: string | null;
  reconciled_through: string | null;
  /** 150: changes that took lines off its completed reconciliations, not ticked again since. */
  came_off?: ReconciliationChange[];
  next_opening: string;
  can: { reconcile: boolean };
}

/** Module 5: a bank account's cheque register (cheques written or received), read from payments and the statement. */
export interface ChequeRegister {
  account: { id: string; code: string; name: string; currency: string };
  direction: "out" | "in";
  data: { id: string; kind: string; number: string | null; date: string; contact: string | null; currency: string; amount: string; reference: string | null;
    status: "issued" | "cleared" | "cancelled" | "received" | "bounced" | "reversed"; bounced_on: string | null }[];
  counts: Record<string, number>;
  next_number: string | null;
  can: { bounce: boolean };
}

/** Module 6: an account of the chart with its balance (debit minus credit) and where it sits. */
/** Module 1: the industry templates, each account as one the chart has, one whose code is taken, or one to add. */
/** The standard chart for a company that began with its own: each account marked as in the chart, its code taken, or to add. */
export interface StandardChart {
  chart_start: "own" | "standard";
  accounts: { code: string; name: string; type: string; subtype?: string; status: "have" | "taken" | "add" }[];
  to_add: number;
  can: { manage: boolean };
}

export interface IndustryTemplates {
  industry: string | null;
  data: { key: string; name: string; to_add: number;
    accounts: { code: string; name: string; type: string; subtype?: string; status: "have" | "taken" | "add" }[] }[];
  can: { manage: boolean };
}

/**
 * An account in a form's list as the API sends it: with the account it sits under, so the list shows it there. A list
 * comes with its `…_above`: the main accounts over listed ones that the list does not offer, shown as headings.
 */
export type ListedAccount = { id: string; code: string; name: string; parent_id: string | null };

export interface ChartAccount {
  id: string;
  code: string;
  name: string;
  type: "asset" | "liability" | "equity" | "income" | "expense";
  kind: string | null;
  system_key: string | null;
  parent_id: string | null;
  currency: string | null;
  is_active: boolean;
  balance: string;
  has_entries: boolean;
  is_system: boolean;
  is_money: boolean;
  /** 152: marked as one that can pay bills, beside the bank, wallet and cash accounts. */
  pays_bills?: boolean;
  depth?: number;
  /** An account kept in another currency: its balance in that currency (sum of its own amounts). */
  foreign_balance?: string;
}

/**
 * The chart's rules for sub-accounts (135), sent with it so the forms keep no list of their own: what each kind does,
 * the main accounts no sub-account goes under (with why), and the accounts the user should look at.
 */
export type ChartRules = {
  /** The country's banks and wallets: a top-level General asset so named is offered to Banking. */
  bank_names?: string[];
  kind_notes?: Record<string, string>;
  no_sub_accounts?: { id: string; reason: string }[];
  /** 152: the kinds of account that can be marked as ones that can pay bills; a General one can too. */
  pays_bills_kinds?: string[];
  /** move_to: the control account side a balance on it is moved to ("Move to Accounts payable"), for a sub-account under one. */
  needs_attention?: { id: string; code: string; name: string; problem: string; fix: string; move_to?: "receivable" | "payable" | null }[];
};

/** Module 6: an entry of the books, as listed. */
export interface JournalRow {
  id: string;
  /** The books' own number: internal, for order and links only; never shown (entryLabel shows display_number). */
  number: number;
  /** The journal number people see (a manual journal's own, the document's, DEP- and a deposit's); null: none of its own. */
  display_number?: string | null;
  /** The journal number the accountant gave it (manual journals), beside the books' own number. */
  reference?: string | null;
  date: string;
  memo: string | null;
  source_type: string;
  source_label?: string;
  source_id: string | null;
  /** The record that made the entry (a document, payment, refund or bank deposit), when it has one. */
  source?: EntrySource | null;
  /** replaced: an earlier version of an edited entry, or the entry that cancels one (142); listed only with versions=1. */
  status: "posted" | "reversed" | "replaced";
  currency: string;
  total: string;
  posted_by: string | null;
}

/** Module 6: one entry with its lines, where it came from and what reversed it. */
export interface JournalDetail {
  id: string;
  number: number;
  display_number?: string | null;
  reference?: string | null;
  date: string;
  memo: string | null;
  source_type: string;
  source_label: string;
  source?: EntrySource | null;
  /** replaced: an earlier version of an edited entry, or the entry that cancels one (142). */
  status: "posted" | "reversed" | "replaced";
  currency: string;
  base_currency?: string;
  fx_rate: string;
  posted_by: string | null;
  posted_at: string;
  lines: { line_no: number; account_id: string; code: string; account: string; type: string; description: string | null; debit: string; credit: string;
    amount_txn: string; contact_id?: string | null; contact: string | null; location_id?: string | null; location: string | null;
    class_id?: string | null; class: string | null; project_id?: string | null; project: string | null;
    /** Step 12: the line's tax code; tax_line marks the line that is that tax (added from the line before it). */
    tax_rate_id?: string | null; tax?: string | null; tax_name?: string | null; tax_line?: boolean;
    /** A line on Accounts receivable or payable: which, and the open item it made on the customer's or supplier's account. */
    control?: "receivable" | "payable" | null; open_item?: OpenItem | null }[];
  total: string;
  document: { id: string; type: string; number: string | null } | null;
  payment: { id: string; direction: "in" | "out"; kind: string } | null;
  reversed_by: { id: string; number: number; display_number?: string | null; date: string } | null;
  reverses: { id: string; number: number; display_number?: string | null; date: string } | null;
  /** An edited journal: the entry that replaced this one, and which version this one was. */
  replaced_by?: { id: string; number: number; display_number?: string | null; version: number } | null;
  /** How many versions the journal has had (0 for one never edited). */
  versions?: number;
  /** On an earlier version of an edited entry (or the entry that cancels one): the entry that stands in its place today. */
  standing?: { id: string; number: number; display_number?: string | null } | null;
  /** Why a standing manual journal cannot be edited now (an edit waiting for approval), else null. */
  edit_blocked?: string | null;
  /** What an edit or a reversal asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** 168: the conversion date, when the opening balances are locked and this entry is dated on or before it: it stands as it is. */
  opening_locked?: string | null;
  /** apply: who may use this journal's open items against invoices, bills and payments, by side (141). */
  can: { reverse: boolean; edit?: boolean; apply?: { receivable: boolean; payable: boolean } };
}

/** Module 6: a manual journal above the approval limit, waiting for (or decided by) someone other than the asker. */
export interface JournalRequest {
  id: string;
  date: string;
  memo: string;
  total: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  requested_by: string | null;
  requested_at: string;
  decided_by: string | null;
  decided_at: string | null;
  note: string | null;
  journal_entry: { id: string; number: number; display_number?: string | null } | null;
  reverse_on: string | null;
  reference?: string | null;
  currency?: string;
  base_currency?: string;
  fx_rate?: string;
  /** An edit of a posted journal waiting for approval: the entry it replaces and why. */
  replaces?: { id: string; number: number; display_number?: string | null; reason: string | null } | null;
  lines: { account_id: string; code: string | null; account: string | null; debit: string | null; credit: string | null; description: string | null }[] | null;
  /** A waiting edit: what approving it asks the approver to confirm first, as things stand now. */
  edit_warnings?: EditWarning[];
  can: { approve: boolean; withdraw: boolean };
}

/** Module 9c: a fixed asset on the register. */
export interface FixedAsset {
  id: string;
  code: string;
  name: string;
  category: string | null;
  status: "active" | "disposed";
  location: { id: string; name: string } | null;
  custodian: string | null;
  asset_account: { id: string; code: string; name: string };
  depreciation_account_id: string;
  expense_account_id: string;
  acquired_on: string;
  cost: string;
  residual_value: string;
  method: "straight_line" | "reducing_balance";
  useful_life_months: number | null;
  annual_rate: string | null;
  depreciation_starts_on: string;
  opening_depreciation: string;
  /** How tax depreciates it, when the tax law differs from the books (061); method null: as the books. */
  tax?: { method: "straight_line" | "reducing_balance" | null; useful_life_months: number | null; annual_rate: string | null; opening_depreciation: string };
  disposal: { date: string; proceeds: string; entry_id: string } | null;
  depreciated?: string;
  book_value?: string;
}

/** GET fixed-assets/tax-depreciation (061): a fiscal year's tax schedule beside the books. */
export interface TaxDepreciationYear {
  from: string;
  to: string;
  rows: {
    id: string; code: string; name: string; category: string | null; acquired_on: string; cost: string; disposed_on: string | null;
    tax_rule: { own: boolean; method: string; useful_life_months: number | null; annual_rate: string | null };
    tax_opening: string; tax_additions: string; tax_depreciation: string; tax_closing: string;
    book_opening: string; book_depreciation: string; book_closing: string; difference: string;
  }[];
  totals: Record<"tax_opening" | "tax_additions" | "tax_depreciation" | "tax_closing" | "book_opening" | "book_depreciation" | "book_closing" | "difference", string>;
}

export interface FixedAssetDetail extends FixedAsset {
  posted: { period_end: string; amount: string; entry_id: string }[];
  ahead: { period_end: string; amount: string }[];
  depreciated: string;
  book_value: string;
  depreciated_by_runs: boolean;
  /** 091: write-downs when it was worth less than its carrying amount. */
  impairments?: { id: string; impaired_on: string; amount: string; reason: string; entry_id: string }[];
  impaired?: string;
  /** 092: revaluations to fair value, what they moved the asset by in all, and the surplus they keep. */
  revaluations?: { id: string; revalued_on: string; fair_value: string; carrying_before: string; to_surplus: string; to_profit: string; surplus_account_id: string; reason: string; entry_id: string }[];
  revalued?: string;
  surplus?: string;
  surplus_accounts?: ListedAccount[];
  /** The main accounts above the surplus accounts that are not themselves offered: headings in the list. */
  surplus_accounts_above?: ListedAccount[];
  can: { manage: boolean };
}

export interface FixedAssetRegister {
  data: (FixedAsset & { depreciated: string; book_value: string })[];
  runs: { id: string; period_end: string; total: string; entry: { id: string; number: number } }[];
  next_period_end: string;
  can: { manage: boolean; depreciate: boolean };
}

/** Module 9a: a project, with its income, costs and profit from the ledger. */
export interface Project {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  customer: { id: string; name: string } | null;
  status: "active" | "on_hold" | "completed" | "cancelled";
  billing: "fixed_fee" | "time_and_materials" | "non_billable";
  starts_on: string | null;
  ends_on: string | null;
  contract_value: string | null;
  budget_income: string | null;
  budget_cost: string | null;
  hourly_rate: string | null;
  notes: string | null;
  income: string;
  costs: string;
  profit: string;
}

/** Module 9a (093): a project funded by a donor, with its budget per expense account. */
export interface ProjectGrant {
  donor: { id: string; name: string } | null;
  award: string;
  reference: string | null;
  restricted: boolean;
  lines: { account_id: string; code: string; name: string; amount: string }[];
  budget: string;
}

/** Module 9a (093): the donor report for a period. */
export interface DonorReport {
  project: { id: string; code: string; name: string; starts_on: string | null; ends_on: string | null };
  grant: ProjectGrant;
  from: string | null;
  to: string;
  lines: { account_id: string; code: string; name: string; budget: string; period: string; to_date: string; remaining: string; over: boolean }[];
  totals: { budget: string; period: string; to_date: string; remaining: string };
  outside_budget: { account_id: string; code: string; name: string; period: string; to_date: string }[];
  spent: { period: string; to_date: string };
  income: { period: string; to_date: string };
  fund_balance: string;
  award_to_come: string;
}

export interface ProjectDetail extends Project {
  from: string | null;
  to: string | null;
  time: { logged_hours: string; unbilled_hours: string; unbilled_value: string; unpriced: boolean };
  accounts: { account_id: string; code: string; name: string; type: string; amount: string }[];
  documents: { id: string; type: string; number: string | null; date: string; contact: string; currency: string; amount: string }[];
  /** Milestones of a fixed-fee project, billed one by one (049). */
  milestones?: ProjectMilestone[];
  /** 093: set when the project is a donor's grant. */
  grant?: ProjectGrant | null;
  can: { manage: boolean };
}

export interface ProjectMilestone {
  id: string;
  name: string;
  amount: string;
  due_on: string | null;
  position: number;
  /** planned (not billed, or its invoice voided), drafted (on a draft invoice), invoiced (posted, owed) or paid. */
  status: "planned" | "drafted" | "invoiced" | "paid";
  invoice: { id: string; number: string | null; status: string } | null;
}

/** Module 9a: hours logged against a project. */
export interface TimeEntry {
  id: string;
  project: { id: string; code: string; name: string };
  user: { id: string; name: string };
  work_date: string;
  hours: string;
  billable: boolean;
  rate: string | null;
  note: string | null;
  invoice: { id: string; number: string | null; status: string } | null;
}

/** Module 7: a tax worksheet, built from the ledger (VAT: output and input; withholding: what was withheld). */
/** tot: turnover tax, where the company has TOT rates (052). */
export type TaxKind = "vat" | "withholding" | "tot";

export interface TaxRateRow { code: string; name: string; rate: string | null; kind: string | null; taxable: string; tax: string;
  /** 164: VAT on imported services the company accounts for itself. */
  reverse_charge?: boolean }
export interface TaxDocumentRow { id: string; type: string; number: string | null; date: string; contact: string; tax_id: string | null; taxable: string; tax: string;
  /** The supplier's (or customer's) own reference, due date, currency and rate; absent on returns filed before they were kept. */
  reference?: string | null; due_date?: string | null; currency?: string; exchange_rate?: string;
  /** Its taxable amount and tax at each rate (by the rate's code; NONE for lines with no rate); absent on returns filed before it was kept. */
  by_rate?: Record<string, { taxable: string; tax: string }> }

/** A finding of the assistant's look over a tax period: what, why, whether it rests on a rule the tax adviser is to confirm. */
export interface TaxPreFinding { key: string; message: string; reason: string; adviser: boolean; items: { label: string; note: string; link: string }[] }
export interface TaxWorksheet {
  kind: TaxKind;
  from: string;
  to: string;
  currency: string;
  output_tax: string;
  input_tax: string;
  net: string;
  /** VAT: the credit of an earlier return set against this one, and that return. Missing on returns filed before credits carried forward. */
  credit_brought_forward?: string;
  brought_forward_from?: { id: string; period_start: string; period_end: string } | null;
  /** What is owed: the net less any credit brought forward, never below nothing. */
  due?: string;
  /** VAT: what is left of the credit for the next return. */
  credit_carried_forward?: string;
  sales?: { rates: TaxRateRow[]; documents: TaxDocumentRow[]; taxable: string; tax: string };
  purchases?: { rates: TaxRateRow[]; documents: TaxDocumentRow[]; taxable: string; tax: string };
  withheld?: TaxWithholdingRegister & {
    /** 172: bill and expense lines that paid withholding payable to the authority: outside the period's withholding. */
    paid_to_authority?: TaxWithholdingLines };
  withheld_by_customers?: TaxWithholdingRegister & {
    /** 172: tax paid in advance on a bill or an expense line (at customs, say), and what was cleared. */
    paid_in_advance?: TaxWithholdingLines; cleared?: TaxWithholdingCleared };
  /** 172: what each withholding account holds at the end of the period (withholding worksheets only). */
  balances?: { payable: string; receivable: string };
  /** 172: the accounts the clearing of tax customers withheld offers (for whoever may file). */
  clearing_accounts?: { use: { id: string; code: string; name: string }[]; write_off: { id: string; code: string; name: string }[];
    default_use: string | null; default_write_off: string | null } | null;
  other: { output: string; input: string; entries: { id: string; number: number; display_number?: string | null; date: string; memo: string | null; source_type: string; output: string; input: string }[] };
  filed?: { id: string; period_start: string; period_end: string; filed_on: string }[];
  /** The assistant's look over the period before filing (step 8); null while the assistant is not offered. */
  pre_check?: { findings: TaxPreFinding[]; adviser: string } | null;
  can?: { file: boolean; clear?: boolean };
}

/** 172: bill and expense lines on a withholding account, in the company's currency. */
export interface TaxWithholdingLines {
  lines: { id: string; type: string; number: string | null; date: string; contact: string | null; reference: string | null; amount: string }[];
  total: string;
}

/** 172: tax customers withheld that was cleared (used against profit tax or written off), and clearings undone. */
export interface TaxWithholdingCleared {
  rows: { id: string; number: number; display_number?: string | null; date: string; memo: string | null; amount: string; undoing: boolean; undone: boolean }[];
  total: string;
}

export type FilingStatus = "paid" | "filed" | "overdue" | "due_soon" | "due" | "open";

export interface TaxCalendar {
  today: string;
  overdue: number;
  due_soon: number;
  kinds: Partial<Record<TaxKind, { note: string | null; periods: { period_start: string; period_end: string; due_on: string; status: FilingStatus;
    return: { id: string; filed_on: string; settled_on: string | null } | null }[] }>>;
}

export interface TaxWithholdingRegister {
  /** base: the price before VAT the tax was withheld on (missing on returns filed before it was kept). */
  payments: { id: string; date: string; contact: string | null; tax_id: string | null; reference: string | null; certificate: string | null; gross: string; base?: string; withheld: string;
    /** 172: payment, expense or sales_receipt (missing on returns filed before expenses and cash sales were in it: a payment), and the document's number. */
    type?: string; number?: string | null;
    /** A document's tax withheld line by line, adding up to `withheld` (a credit's below zero). None on a payment, which names no tax, nor on returns filed before it was kept. */
    taxes?: { tax_rate_id: string | null; name: string; rate: string | null; base: string | null; withheld: string }[] }[];
  gross: string;
  base?: string;
  tax: string;
}

export interface TaxReturn {
  id: string;
  kind: TaxKind;
  period_start: string;
  period_end: string;
  filed_on: string;
  reference: string | null;
  output_tax: string;
  input_tax: string;
  net: string;
  /** What was owed after any VAT credit brought forward. */
  due: string;
  filed_by: string | null;
  settled_on: string | null;
  figures?: TaxWorksheet;
  settlement?: { id: string; number: number; date: string } | null;
  can?: { settle: boolean };
  /** 172: what settling it today would pay (GET tax-returns/{id}/settle-preview for another day); null once settled. */
  settle_preview?: TaxSettlePreview | null;
}

/**
 * 172: what settling a return on a day pays. A withholding return pays only what is still owed: withholding payable at
 * the end of its period less what was paid to the authority after it (`payments`: bill and expense lines, voids,
 * earlier returns' settlements), at most its due; `covered` says why nothing is left, when nothing is. VAT and
 * turnover tax pay their due.
 */
export interface TaxSettlePreview {
  date: string;
  due: string;
  held_at_end: string | null;
  paid_after: string;
  still_owed: string;
  paid: string;
  payments: { id: string; number: number; display_number: string | null; source: { type: string; id: string | null; number?: string | null } | null; date: string; memo: string | null; amount: string }[];
  covered: string | null;
}

/** Module 6, accountant tools: an entry the review queue flags, and its review once marked. */
export type ReviewFlag = "manual_cash" | "round_amount" | "large" | "backdated" | "out_of_hours" | "opening_equity";

export interface ReviewQueue {
  from: string;
  to: string;
  data: { id: string; number: number; display_number?: string | null; date: string; memo: string | null; source_type: string; status: string; total: string; posted_by: string | null;
    posted_at: string; flags: ReviewFlag[]; review: { by: string | null; at: string; note: string | null } | null }[];
  counts: Record<ReviewFlag, number>;
  flags: Record<ReviewFlag, string>;
  truncated: boolean;
  can: { review: boolean };
}

/** Module 6: a manual journal posted on a schedule. Paused, it says why in last_error. */
export interface RecurringJournal {
  id: string;
  name: string;
  memo: string;
  total: string;
  frequency: "monthly" | "quarterly" | "yearly";
  next_on: string;
  ends_on: string | null;
  is_active: boolean;
  posted_count: number;
  last_posted_on: string | null;
  last_error: string | null;
  posts_as: string | null;
  lines: { account_id: string; code: string | null; account: string | null; debit: string | null; credit: string | null; description: string | null;
    location_id: string | null; class_id: string | null; project_id: string | null }[] | null;
  entries: { id: string; number: number; display_number?: string | null; date: string; status: string }[] | null;
  can: { edit: boolean };
}

/** Module 4: something the company sells or buys. Stock items have a bin card per warehouse. */
export interface Item {
  id: string;
  sku: string | null;
  name: string;
  type: "inventory" | "non_inventory" | "service" | "bundle";
  unit: string;
  sale_price: string | null;
  purchase_price: string | null;
  income_account_id: string | null;
  expense_account_id: string | null;
  reorder_point: string | null;
  /** Weighted average (default) or FIFO, chosen before the item's first stock move (064). */
  costing?: "average" | "fifo";
  /** 074: tracked by batch (with expiry), chosen before the first stock move. */
  tracking?: "none" | "batch" | "serial";
  /** 075: what a suggested order brings it back up to, and who it goes to. */
  max_level?: string | null;
  preferred_supplier_id?: string | null;
  /** 074: its batches with what is on hand in each warehouse, the first to expire first. */
  batches?: { id: string; number: string; expires_on: string | null; warehouse: string | null; quantity: string | null }[] | null;
  is_active: boolean;
  on_hand?: string;
  /** What the confirmed sales orders still want of a stock item, and on hand less that (067; below zero when short). */
  reserved?: string;
  available?: string | null;
  /** Still to come on issued purchase orders (068). */
  on_order?: string;
  value?: string;
  balances?: { warehouse: { id: string; name: string }; quantity: string; value: string; bin?: string | null }[];
  /** 090: where it is kept in each warehouse. */
  locations?: { warehouse_id: string; warehouse: string; bin: string }[];
  /** 072: other units it is bought or sold in, each a fixed number of its own (archived ones on the item's own page only). */
  units?: { id: string; name: string; factor: string; is_active?: boolean; barcode?: string | null }[];
  /** 085: the barcode printed on it. */
  barcode?: string | null;
  /** 089: its variants, or the item it is a variant of. */
  variants?: { id: string; name: string; sku: string | null; barcode: string | null; variant_label: string; sale_price: string | null; is_active: boolean }[];
  parent?: { id: string; name: string } | null;
  variant_label?: string | null;
  /** 073: a bundle's parts, each with its quantity per bundle in its own unit. */
  components?: { item_id: string; name: string; type: string; unit: string; quantity: string }[] | null;
  can?: { edit: boolean; adjust: boolean; components?: boolean; variants?: boolean };
}

/** `is_default` marks the company's main warehouse (151): the one a document with stock lines takes when none is named. */
export interface Warehouse { id: string; name: string; is_active: boolean; is_default?: boolean }

/** Module 4/10: per stock item, on hand at the start, in, out and on hand at the end of a period. */
export interface StockMovement {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string;
  to: string;
  warehouse: { id: string; name: string } | null;
  currency: string;
  rows: {
    item: { id: string; sku: string | null; name: string; unit: string };
    opening_qty: string; opening_value: string; in_qty: string; in_value: string; out_qty: string; out_value: string; sold_qty: string;
    closing_qty: string; closing_value: string;
  }[];
  totals: { opening_value: string; in_value: string; out_value: string; closing_value: string };
}

export type StockBand = "0-30" | "31-90" | "91-180" | "over-180" | "never";

/** Module 4/10: what is on hand at a date, by days since it last sold. */
export interface StockAgeing {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  as_of: string;
  warehouse: { id: string; name: string } | null;
  currency: string;
  rows: {
    item: { id: string; sku: string | null; name: string; unit: string };
    quantity: string; value: string; last_sold_on: string | null; last_received_on: string | null; days_since_sale: number | null; band: StockBand;
  }[];
  bands: { band: StockBand; items: number; value: string }[];
  total_value: string;
}

/** GET /stock: what is on hand per item and warehouse, valued at weighted average. */
export interface StockOnHand {
  data: { item: { id: string; sku: string | null; name: string; unit: string; reorder_point: string | null }; warehouse: { id: string; name: string }; quantity: string; value: string; average_cost: string }[];
  total_value: string;
}

/**
 * GET /reports/bin-card. An edited invoice or bill is listed once, as edited; a move of kind "edit" carries no
 * quantity, only the value an edit of a bill left on the stock (its goods left at the day's average cost).
 */
export interface BinCard {
  opening: { quantity: string; value: string };
  moves: { moved_on: string; kind: string; reference: string | null; qty_in: string; qty_out: string; unit_cost: string; value: string; balance_qty: string; balance_value: string;
    document_id?: string | null; document_type?: string | null; document_number?: string | null; name?: string | null; created_by?: string | null; created_at?: string;
    /** The document the move came from (sourceHref); none for a count or an adjustment. */
    source?: EntrySource | null; entry_id?: string | null }[];
}

/** Where a supplier is paid: a bank account, a mobile-money wallet, or both. */
export interface Payout {
  bank_name?: string;
  account_name?: string;
  account_number?: string;
  mobile_money_provider?: string;
  mobile_money_number?: string;
}

/** Module 3: a contact the company buys from (contacts.is_vendor). */
export interface Supplier {
  id: string;
  name: string;
  tax_id: string | null;
  email: string | null;
  phone: string | null;
  website?: string | null;
  currency: string | null;
  payment_terms_days: number;
  /** 109: their usual term. */
  payment_terms_id?: string | null;
  address?: Address;
  payout?: Payout;
  default_expense_account_id: string | null;
  withholding_exempt?: boolean;
  withholding_exempt_reason?: string | null;
  notes?: string | null;
  is_active: boolean;
  is_customer?: boolean;
  /** The one balance, net: owes less not_applied, in the company's currency (below zero when more waits than is owed). */
  open_balance: string;
  /** What is owed and open: invoices or bills, and amounts owed by journal. */
  owes?: string;
  /** What waits to be used: credits, payments not applied, credits by journal. */
  not_applied?: string;
  /** Of what is owed, what is past its due date. */
  overdue?: string;
  /**
   * The net in other currencies, in them (the open balance above is all of it, in the company's currency), with how
   * many items are owed in each (invoices or bills, and amounts owed by journal).
   */
  open_foreign?: { currency: string; amount: string; count?: number }[];
  /** What is open in each currency, the company's own first, each in it (customers and suppliers, one at a time). */
  open_by_currency?: OpenInCurrency[];
  recent_bills?: { id: string; number: string | null; reference: string | null; issue_date: string; due_date: string | null; currency: string; total: string; amount_due: string; status: string }[];
  /** pay: may pay their bills (payments.pay). */
  can?: { create: boolean; edit: boolean; bill?: boolean; pay?: boolean };
}

export interface InvoiceLine {
  id?: string;
  line_no: number;
  description: string;
  quantity: string;
  unit_price: string;
  discount_rate: string;
  tax_rate_id: string | null;
  account_id: string;
  /** The item sold on the line, if any. */
  item_id?: string | null;
  /** The project the line is tagged with (job costing), if any. */
  project_id?: string | null;
  /** 113: its share of the document's discount (line_subtotal is after it). */
  discount_share?: string;
  /** 111: its service date, and its class and location when tracked per line. */
  service_date?: string | null;
  class_id?: string | null;
  location_id?: string | null;
  /** On an invoice made from a sales order: the order line it delivers (067). */
  source_line_id?: string | null;
  /** 072: another unit of the item the line is in (its quantity and price are in it), kept as it was then. */
  unit_id?: string | null;
  unit_name?: string | null;
  unit_factor?: string;
  /** 074: the batch a bill line brings in, or a credit-note line brings back. */
  batch_number?: string | null;
  batch_expires_on?: string | null;
  line_subtotal: string;
  line_tax: string;
}

export interface EInvoiceSubmission {
  authority: string;
  status: "queued" | "submitted" | "cleared" | "rejected" | "failed";
  clearance_number: string | null;
  qr_payload: string | null;
  last_error: string | null;
}

export interface Invoice {
  id: string;
  /** null for a draft while numbering is automatic: the number is given when the invoice is posted. */
  number: string | null;
  /** Invoice state machine: draft → awaiting_approval → posted → part_paid → paid; void. */
  status: "draft" | "awaiting_approval" | "posted" | "part_paid" | "paid" | "void";
  /** Send back on save: the API refuses the save (409) if someone else changed the invoice first. */
  lock_version?: number;
  contact: Contact;
  issue_date: string;
  due_date: string | null;
  /** 109: the term it is on, and its name. */
  payment_terms_id?: string | null;
  payment_terms?: { id: string; name: string } | null;
  /** 110: Amounts are; out of scope of tax carries no tax at all. */
  tax_mode?: TaxMode;
  /** 111: its class and location when tracked per transaction, and its custom fields. */
  class_id?: string | null;
  location_id?: string | null;
  custom_fields?: Record<string, string>;
  /** 112: addresses as printed, who it is emailed to, how it ships, the statement's message. */
  billing_address?: string | null;
  shipping_address?: string | null;
  email_to?: string | null;
  email_cc?: string | null;
  email_bcc?: string | null;
  ship_via?: string | null;
  ship_date?: string | null;
  tracking_number?: string | null;
  message_on_statement?: string | null;
  /** 113: the discount before tax as asked for and as given (subtotal is after it), and the deposit taken with it. */
  discount_type?: "percent" | "amount" | null;
  discount_value?: string | null;
  discount_total?: string;
  deposit_amount?: string;
  deposit_account_id?: string | null;
  currency: string;
  /** The company's currency for 1 of the document's, as it was booked (1 in the company's own). */
  fx_rate?: string;
  subtotal: string;
  tax_total: string;
  total: string;
  amount_due: string;
  /** 172: on the open list Receive payment reads, the goods part of the subtotal (for the withholding thresholds). */
  goods_subtotal?: string;
  /** 180: the tax withheld on the document itself (what is due is the total less it), its certificate, and line by line. */
  withholding?: string;
  withholding_certificate?: string | null;
  withholdings?: DocumentWithholdingLine[];
  /** 180: on one that carries withholding, what its posted credits already credited of it and gave back of the tax withheld (`without`: credited giving none back). */
  withholding_credited?: { withholding: string; total: string; without?: string | null } | null;
  /** On a bill that carries withholding: what the tax is worked out on (before VAT), for its certificate. */
  withholding_base?: { base: string; goods: string; services: string } | null;
  /** The entry it posted (null while a draft). */
  journal_entry_id?: string | null;
  lines?: InvoiceLine[];
  einvoice_submissions?: EInvoiceSubmission[];
}

export interface TaxRate {
  id: string;
  code: string;
  name: string;
  kind: "vat" | "sales_tax" | "tot" | "withholding" | "excise" | "other";
  /** 0.15 = 15% */
  rate: string;
  effective_from: string;
  effective_to: string | null;
  /** 164: VAT on services bought from abroad, accounted for by the company: no tax on the bill, the VAT posted for it. */
  reverse_charge?: boolean;
}

import type { DocumentHistory } from "./history";

/** GET /invoices/{id}: the invoice, warnings that do not block, and what the signed-in member may do with it. */
/** A supplier's bill (Module 3): posted to accounts payable; `reference` is the supplier's own invoice number. */
export interface Bill extends Invoice {
  reference: string | null;
  /** In the list: the goods part of the subtotal (withholding has one threshold for goods, another for services). */
  goods_subtotal?: string;
  /** In the list: the subtotal less the lines that buy nothing (a loan repaid, drawings), for withholding. */
  purchase_subtotal?: string;
}

export interface BillDetail extends Bill {
  /** 168: brought in from the old books, and the opening balances are locked: never voided; a supplier credit corrects it. */
  opening_locked?: boolean;
  /** 141: the settlements standing on it (payments, credits, journals' open items), each un-applied on its own. */
  applications?: Application[];
  /** A supplier credit (vendor_credit) is read and approved through the bill routes, like a credit note through invoices. */
  type: "bill" | "vendor_credit";
  fx_rate: string;
  notes: string | null;
  contact: Contact & { email?: string | null; payout?: Payout };
  lines: InvoiceLine[];
  original?: { id: string; number: string | null; reference: string | null } | null;
  /** A supplier credit: the bill it credits (its date is the earliest the credit can have). */
  original_document_id?: string | null;
  /** A supplier credit: the goods went back to the supplier (059). */
  restock?: boolean;
  warnings: { type: string; message: string; bill_id?: string }[];
  /** 069: against its purchase order and the goods received, when it was made from an order. */
  match?: ThreeWayMatch | null;
  can: { edit: boolean; approve: boolean; void: boolean; credit?: boolean; apply?: boolean; refund?: boolean; correct?: boolean; renumber?: boolean;
    /** 181: the receipt number of its tax withheld may be entered or corrected: in the books, with tax withheld. */
    certificate?: boolean };
  /** Why a posted bill cannot be corrected in place (a payment, goods received…); null when it can. */
  correct_blocked?: string | null;
  /** 124: why a posted supplier credit cannot be voided now (the supplier refunded part of it); null when it can. */
  void_blocked?: string | null;
  /** What an edit or a void asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** 103: a payment scheduled for it and not confirmed yet. */
  scheduled_payment?: { id: string; pay_on: string; amount: string } | null;
}

/** An expense paid on the spot (Module 3): posted at once against the account it was paid from, or kept as a draft (E1). */
/** 179: a withholding line of an expense or a cash sale (document_withholdings). The rate is a fraction: 0.03 is 3%. */
export interface DocumentWithholdingLine { id?: string; line_no: number; tax_rate_id: string | null; name: string; rate: string | null; base: string | null; amount: string }

export interface Expense extends Bill {
  type: "expense";
  payment_method: string;
  payment_method_id?: string | null;   // 173: which of the company's methods
  paid_from_account_id?: string;
  paid_from?: { id: string; code: string; name: string };
  fx_rate: string;
  notes: string | null;
  lines?: InvoiceLine[];
  /** 172: the tax withheld from the supplier (owed to the authority) and the withholding certificate's number; what it was worked out on. */
  withholding?: string;
  withholding_certificate?: string | null;
  /** 179: line by line: the tax, what it is worked out on and the amount. None on one saved before lines were kept. */
  withholdings?: DocumentWithholdingLine[];
  withholding_base?: { base: string; goods: string; services: string } | null;
  /** Why a posted expense cannot be edited in place (it came in with the opening balances…); null when it can. */
  correct_blocked?: string | null;
  /** What an edit or a void asks the person to confirm first (reconciled, matched to a bank statement line, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** edit and post: a draft, by whoever may record expenses (E1). correct: a posted expense edited in place, with a reason. renumber: it may take another number (177). */
  can?: { void: boolean; edit?: boolean; post?: boolean; correct?: boolean; renumber?: boolean; certificate?: boolean };
}

/** A cash sale (070): a sale paid at once, posted at once into the money account it went into; nothing is owed. */
export interface SalesReceipt extends Invoice {
  /** What an edit or a void asks the person to confirm first (reconciled, matched to a bank statement line, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** 155: why a posted cash sale cannot be edited in place (registered with the tax authority, credited…); null when it can. */
  correct_blocked?: string | null;
  type: "sales_receipt";
  /** A draft wanting more than its warehouse holds. */
  warnings?: { type: string; message: string }[];
  journal_entry_id: string | null;
  reference: string | null;
  payment_method: string;
  payment_method_id?: string | null;   // 173
  paid_from_account_id?: string;
  paid_from?: { id: string; code: string; name: string };
  fx_rate: string;
  notes: string | null;
  lines?: InvoiceLine[];
  /** 172: the tax the customer withheld (claimed back against profit tax) and their certificate's number; the total stays whole. */
  withholding?: string;
  withholding_certificate?: string | null;
  /** 179: line by line, as on an expense. */
  withholdings?: DocumentWithholdingLine[];
  /** 082: registered with the tax authority like an invoice; once registered it is corrected with a credit note. */
  einvoice_submissions?: EInvoiceSubmission[];
  /** A draft (E1) is changed and posted by whoever may record cash sales. correct: a posted one edited in place, with a reason (155). renumber: it may take another number (177). */
  can?: { void: boolean; credit?: boolean; edit?: boolean; post?: boolean; correct?: boolean; renumber?: boolean; certificate?: boolean };
}

export interface InvoiceDetail extends Invoice {
  /** 168: brought in from the old books, and the opening balances are locked: never voided or renumbered; a credit note corrects it. */
  opening_locked?: boolean;
  /** 141: the settlements standing on it (payments, credits, journals' open items), each un-applied on its own. */
  applications?: Application[];
  type: "invoice" | "credit_note";
  /** 120: what it is called on paper, as on its PDF: "Tax invoice" while the company is registered for VAT, "Credit note". */
  title?: string;
  prices_include_tax?: boolean;
  /** The customer's PO number on an invoice, quote or sales order (their own order number, printed). */
  reference?: string | null;
  /** Where stock lines leave from (025). */
  warehouse_id?: string | null;
  /** A credit note names the invoice it corrects. */
  original_document_id: string | null;
  original?: { id: string; number: string | null } | null;
  /** The member who made the sale; a credit note keeps its invoice's. */
  salesperson_id?: string | null;
  salesperson?: { id: string; name: string } | null;
  /** The quote or sales order it was made from (056). */
  source?: { id: string; type: string; number: string | null } | null;
  /** 161: a draft made from a sales order: what of the order's deposits it uses when approved. */
  order_deposit?: { order_id: string; order: string | null; amount: string } | null;
  /** A credit note whose goods came back into stock (058). */
  restock?: boolean;
  fx_rate: string;
  notes: string | null;
  contact: Contact & { email?: string | null; phone?: string | null };
  lines: InvoiceLine[];
  warnings: { type: string; message: string }[];
  can: { edit: boolean; approve: boolean; void: boolean; credit: boolean; apply: boolean; refund?: boolean; remind?: boolean; email?: boolean; retain?: boolean; correct?: boolean; renumber?: boolean;
    /** 181: the certificate number of its tax withheld may be entered or corrected: in the books (paid too), with tax withheld. */
    certificate?: boolean };
  /** Why a posted invoice cannot be corrected in place (a payment, the tax authority…); null when it can. */
  correct_blocked?: string | null;
  /** What an edit or a void asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** Retention the customer holds back until the work is complete (050). */
  retentions?: InvoiceRetention[];
  /** Payment reminders sent to the customer, newest first (048). */
  reminders?: InvoiceReminderSent[];
}

/** A supplier payment planned for a later day (103): not in the books until someone confirms the money went out. */
export interface ScheduledPayment {
  id: string;
  contact: { id: string; name: string };
  account: { id: string; code: string; name: string; currency?: string | null };
  pay_on: string;
  method: string;
  payment_method_id?: string | null;   // 173
  reference: string | null;
  note: string | null;
  currency: string;
  amount: string;
  bill_count: number;
  status: "scheduled" | "paid" | "cancelled";
  payment_id: string | null;
  closed_on: string | null;
  /** Scheduled for today or a day gone by, and not confirmed yet. */
  due: boolean;
  created_by: string | null;
  created_at: string;
}

export interface ScheduledPaymentDetail extends ScheduledPayment {
  bills: { id: string; number: string | null; reference: string | null; issue_date: string; due_date: string | null; subtotal: string; goods_subtotal?: string; purchase_subtotal?: string;
    total: string; amount_due: string; withholding?: string; status: string; amount: string }[];
  today: string;
  can: { pay: boolean };
}

export interface ScheduledPayments {
  data: ScheduledPayment[];
  totals: { currency: string; scheduled: string; due: string; count: number; due_count: number }[];
  today: string;
  can: { pay: boolean };
}

/**
 * GET post-dated-cheques (062): the register, what is held by side and currency, and what the member may do. Without
 * banking, a member who records cheques received or written sees only that side.
 */
export interface PostDatedCheques {
  data: {
    id: string; direction: "in" | "out"; contact: { id: string; name: string }; account: { id: string; code: string; name: string };
    cheque_number: string; drawn_on: string | null; cheque_date: string; handed_on: string; currency: string; amount: string; note: string | null;
    status: "held" | "presented" | "cancelled"; payment_id: string | null; closed_on: string | null; due: boolean;
    /** The company's currency, when the cheque is in another and goes through an account kept in the company's: presenting it needs the rate. */
    through_currency?: string | null;
    /** A due cheque: the customer's open invoices (received) or the supplier's open bills (written) it can be applied to. */
    open_documents: { id: string; number: string | null; reference: string | null; issue_date: string; due_date: string | null; amount_due: string }[];
  }[];
  held: { direction: "in" | "out"; currency: string; cheques: number; amount: string }[];
  can: { receive: boolean; pay: boolean };
}

/** GET bills/{bill}/landed-costs (060): what a cost bill was spread onto, what a goods bill received, and where it can go. */
export interface LandedCosts {
  spread: LandedCostRow[];
  received: LandedCostRow[];
  /** What is left of the cost bill to spread, in the base currency. */
  left: string;
  candidates: { id: string; number: string; reference: string | null; issue_date: string; total: string; currency: string; supplier: string | null }[];
  can: { apply: boolean };
}

export interface LandedCostRow {
  id: string;
  amount: string;
  method: "value" | "quantity";
  applied_on: string;
  journal_entry_id: string;
  cost_bill_id: string;
  cost_bill_number: string;
  goods_bill_id: string;
  goods_bill_number: string;
}

/** Quotes and sales orders (056): sales documents that post nothing, converted into a sales order or an invoice. */
export type QuoteKind = "quote" | "sales_order";
export type QuoteStatus = "draft" | "sent" | "accepted" | "declined" | "expired" | "converted" | "void";

export interface QuoteSummary extends Omit<Invoice, "status"> {
  type: QuoteKind;
  status: QuoteStatus;
}

export interface QuoteDetail extends Omit<InvoiceDetail, "type" | "status" | "can" | "warnings" | "original" | "original_document_id" | "retentions" | "reminders"> {
  type: QuoteKind;
  status: QuoteStatus;
  /** The quote a sales order was made from. */
  source?: { id: string; type: string; number: string | null } | null;
  /** The sales order or invoice made from it. */
  made?: { id: string; type: string; number: string | null; status: string } | null;
  /** Earlier versions kept when it was revised after it went to the customer (or was confirmed). */
  versions: number;
  /** A sales order's lines (by line id): ordered, delivered by its live invoices, and left to deliver (067). */
  /** 071: with what left on delivery notes (shipped), and what can be invoiced now (billable). */
  delivery?: Record<string, { ordered: string; delivered: string; remaining: string; shipped?: string; billable?: string }> | null;
  /** The invoices made from a sales order, the earliest first. */
  invoices?: { id: string; number: string | null; issue_date: string; status: string; total: string }[] | null;
  /** 071: the order's delivery notes, and its stock lines that can still leave (by line id). */
  /** Wanting more than its warehouse holds: said, never refused. */
  warnings?: { type: string; message: string }[];
  /** 151: where its stock lines leave from, by name (none without stock lines). */
  warehouse?: { id: string; name: string; is_active: boolean } | null;
  delivery_notes?: { id: string; number: string; delivered_on: string; reference: string | null; status: "posted" | "void"; warehouse: string; received_by?: string | null; received_at?: string | null }[] | null;
  leaving?: Record<string, string> | null;
  /** 161: a sales order's deposits (none on a quote). */
  deposits?: OrderDeposits | null;
  can: { edit: boolean; send: boolean; accept: boolean; decline: boolean; extend: boolean; cancel: boolean; convert: boolean; email: boolean; close?: boolean; deliver?: boolean; take_deposit?: boolean };
}

/**
 * 161: money received on a sales order before it is invoiced: each deposit is a payment received, held as the customer's
 * credit; used: what the order's approved invoices took of it. still_to_pay: the order's total less what was received.
 */
export interface OrderDeposits {
  deposits: { id: string; payment_date: string; method: string; payment_method_id?: string | null; reference: string | null; account: string; amount: string; status: "posted" | "reversed"; used: string }[];
  received: string; used: string; still_to_pay: string;
}

/** A delivery note (071): what of a confirmed sales order left, out of stock at its cost, the cost of goods sold recorded then. */
export interface DeliveryNote {
  id: string; number: string; delivered_on: string; reference: string | null; note: string | null; status: "posted" | "void";
  /** 156: what the paper copy carries, kept on the note as recorded. */
  delivery_address?: string | null; packages?: number | null; weight_kg?: string | null; driver?: string | null; vehicle?: string | null;
  journal_entry_id: string | null; void_reason: string | null; voided_at: string | null; created_at: string;
  sales_order_id: string; order_number: string | null; contact_id: string; customer: string; warehouse_id: string; warehouse: string; cost: string;
  /** 162: proof of delivery: who received the goods, when, a note, and who recorded it (by name). */
  received_by?: string | null; received_at?: string | null; received_note?: string | null; received_recorded_by?: string | null;
  /** 162: files kept with it (the signed copy). */
  attachments?: number;
  lines: { id: string; order_line_id: string; line_no: number; description: string; item_id: string; item_name: string; unit: string | null; quantity: string }[];
  /** Where its email goes unless another address is typed, and the address saved on the customer. */
  email?: { to: string | null; saved: string | null };
  can: { void: boolean; email?: boolean; receive?: boolean };  /** 150: what voiding would ask to confirm first (closed books, a reconciled account). */
  edit_warnings?: EditWarning[];
}
export interface DeliveryNoteSummary {
  id: string; number: string; delivered_on: string; reference: string | null; status: "posted" | "void";
  sales_order_id: string; order_number: string | null; customer: string; warehouse: string;
  received_by?: string | null; received_at?: string | null;   // 162
}
/** GET /delivery-notes/uninvoiced: goods that left and are not yet on an invoice, line by line. */
export interface UninvoicedGoods {
  data: { order_id: string; number: string | null; contact_id: string; customer: string; line_id: string; line_no: number; description: string;
    item_id: string | null; item_name: string | null; unit: string | null; last_delivered: string; unit_price: string; delivered: string; invoiced: string; open: string }[];
}

/** GET /sales-orders/back-orders: what confirmed orders still owe, and the stock their items have (067). */
export interface BackOrderLine {
  order_id: string;
  number: string | null;
  issue_date: string;
  due_date: string | null;
  contact_id: string;
  customer: string;
  line_id: string;
  line_no: number;
  description: string;
  item_id: string | null;
  sku: string | null;
  item_name: string | null;
  item_type: string | null;
  ordered: string;
  delivered: string;
  remaining: string;
}
export interface BackOrders {
  data: BackOrderLine[];
  stock: Record<string, { on_hand: string; reserved: string; available: string }>;
}

/** A purchase order (068): issued to a supplier, billed in parts as their invoices come in; it posts nothing. */
export type PurchaseOrderStatus = "draft" | "accepted" | "converted" | "void";
export interface PurchaseOrderSummary extends Omit<Invoice, "status"> {
  type: "purchase_order";
  status: PurchaseOrderStatus;
}
export interface PurchaseOrderDetail extends Omit<InvoiceDetail, "type" | "status" | "can" | "warnings" | "original" | "original_document_id" | "retentions" | "reminders"> {
  type: "purchase_order";
  status: PurchaseOrderStatus;
  /** 151: where its stock lines arrive, by name (none without stock lines). */
  warehouse?: { id: string; name: string; is_active: boolean } | null;
  /** Each order line (by line id): ordered, billed by its live bills, still to come; received on goods received notes and what can be billed now (069). */
  delivery: Record<string, { ordered: string; delivered: string; remaining: string; received: string; billable: string }>;
  bills: { id: string; number: string | null; reference: string | null; issue_date: string; status: string; total: string }[];
  /** 069: the goods received notes of the order, and the stock lines that can still arrive (by line id). */
  receipts: { id: string; number: string; received_on: string; reference: string | null; status: "posted" | "void"; warehouse: string; value: string | null }[];
  arriving: Record<string, string>;
  versions: number;
  can: { edit: boolean; issue: boolean; email?: boolean; bill: boolean; receive: boolean; close: boolean; cancel: boolean };
}

/** A goods received note (069): what of an issued purchase order arrived, into stock at the order's cost against goods received not invoiced. */
export interface GoodsReceiptLine {
  id: string; order_line_id: string; line_no: number; description: string; item_id: string; item_name: string; unit: string | null; quantity: string; amount: string;
}
export interface GoodsReceipt {
  id: string; number: string; received_on: string; reference: string | null; note: string | null; status: "posted" | "void";
  journal_entry_id: string | null; void_reason: string | null; voided_at: string | null; created_at: string;
  purchase_order_id: string; order_number: string | null; contact_id: string; supplier: string; warehouse_id: string; warehouse: string;
  lines: GoodsReceiptLine[];
  can: { void: boolean };  /** 150: what voiding would ask to confirm first (closed books, a reconciled account). */
  edit_warnings?: EditWarning[];
}
export interface GoodsReceiptSummary {
  id: string; number: string; received_on: string; reference: string | null; status: "posted" | "void";
  purchase_order_id: string; order_number: string | null; supplier: string; warehouse: string; value: string | null;
}
/** GET /goods-receipts/unbilled: goods received not invoiced, line by line; the values add up to the GRNI account. */
export interface UnbilledGoods {
  data: { order_id: string; number: string | null; contact_id: string; supplier: string; line_id: string; line_no: number; description: string;
    item_id: string | null; item_name: string | null; unit: string | null; last_received: string; received: string; billed: string; open: string; value: string }[];
  total: string;
}
/** A bill made from a purchase order, line by line against the order and the goods received (069): warnings, never a block. */
export interface ThreeWayMatch {
  order_id: string;
  order_number: string | null;
  lines: { line_id: string; line_no: number; description: string; ordered: string; received: string | null; billed_elsewhere: string; quantity: string;
    order_price: string; bill_price: string; price_change: string | null; by_receipt: boolean; price_differs: boolean; over: boolean }[];
  warnings: string[];
}

export const quotePath = (kind: QuoteKind) => (kind === "quote" ? "quotes" : "sales-orders");

/** GET /payments-made/withholding/{supplier}: what the country pack says about withholding on a payment to them. */
export interface WithholdingAdvice {
  applies: boolean;
  rate: string | null;
  code: string | null;
  goods_above: string | null;
  services_above: string | null;
  note: string;
  /** Only on a payment to a supplier: the country's limit on one cash payment. */
  cash_limit?: string | null;
}

/** A payment received (Module 2). Recorded once; reversed, never changed. */
export interface PaymentReceived {
  id: string;
  contact_id: string;
  contact?: { id: string; name: string };
  account_id: string;
  payment_date: string;
  method: string;
  /** 173: which of the company's methods (null: a payment from before, read as its kind's built-in). */
  payment_method_id?: string | null;
  reference: string | null;
  currency: string;
  fx_rate: string;
  amount: string;
  fee: string;
  withholding: string;
  status: "posted" | "reversed";
  /** A cheque's number (029); the day it bounced, for a cheque received that did. */
  cheque_number?: string | null;
  bounced_on?: string | null;
  /** Through an account in the company's currency: what it moved there (107). The supplier's or customer's withholding certificate. */
  account_amount?: string | null;
  withholding_certificate?: string | null;
  /** In another currency: what it came to in the company's, what the account moved there, and the exchange gain (above zero) or loss its entry booked. */
  in_base?: { base_currency: string; base_amount: string; account_amount: string | null; exchange_difference: string } | null;
  /** 147: why a posted one cannot be edited in place as it is (null when it can), and what it is as read: sent back with an edit. */
  correct_blocked?: string | null;
  lock_version?: string;
  /** What an edit, a void or a reversal asks the person to confirm first (reconciled, matched, closed books); not refusals. */
  edit_warnings?: EditWarning[];
  /** 141: what it is applied to (invoices or bills, amounts owed by journal), each un-applied on its own. */
  applications?: Application[];
  allocations_count?: number;
  allocations?: { id: string; amount: string; document_id: string; document?: { id: string; number: string | null; reference?: string | null; issue_date?: string; total: string; amount_due: string; status: string } }[];
}

/** 147: a posted payment or refund edited in place: the payment's fields as the form sends them, with the reason and what was read. */
export type PaymentEdit = Record<string, unknown> & { reason: string; lock_version?: string };

/** GET /reports/ar-ageing: open invoices by days overdue; each total is the customer's receivable balance. */
/** A list's period and page (lib/lists.ts), and where the pages around it start (the API's cursor pagination). */
export type ListQuery = { from?: string; to?: string; cursor?: string; search?: string;
  /** Expenses and cash sales: drafts only (E1). */
  status?: string;
  /** Invoices, bills, quotes and orders: one customer's or supplier's, in one currency, open only ("1"). */
  contact_id?: string; currency?: string; open?: string };
export type ListCursor = { next_cursor?: string | null; prev_cursor?: string | null };

/** The ageing periods as query fields (only when not the standard 30 days, four periods). */
const ageingQuery = (p: { interval?: number; periods?: number }) =>
  ({ ...(p.interval && p.interval !== 30 ? { interval: String(p.interval) } : {}), ...(p.periods && p.periods !== 4 ? { periods: String(p.periods) } : {}) });

export interface ArAgeing {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  as_of: string;
  /** The company's currency, which every amount is in. */
  currency?: string;
  /** 169: the control account in the trial balance at the date, every line counted; null filtered by class or location. */
  ledger?: string | null;
  /** The ageing periods (days per period, how many) and their keys in order: current, days_1_30, … over_90. */
  interval?: number;
  periods?: number;
  buckets?: string[];
  /**
   * Per party: each period, `not_applied` (credits not applied: negative), `unrealised` (a revaluation on the date, 169),
   * `other` (what else the ledger holds for the party), `credits` (the three together, kept for older readers) and
   * `total` (the ledger balance).
   */
  rows: ({ contact_id: string; name: string; not_applied?: string; unrealised?: string; other?: string; credits: string; total: string } & Record<string, string>)[];
  totals: Record<string, string>;
  /** The detail: every open invoice (or bill) at the date, oldest due first; `amount` is what was still due in the company's currency. */
  documents?: { id: string; contact_id: string; number: string | null; reference: string | null; issue_date: string; due_date: string | null;
    days_late: number; bucket: string; currency: string; total: string; amount_due: string; amount: string;
    type?: string; memo?: string | null; base_total?: string; exchange_rate?: string; created_by?: string | null; posted_by?: string | null; location?: string | null;
    /** Type `journal` only: the journal whose line on the account this open item is. */
    journal_entry_id?: string | null;
    /** What the row opens (sourceHref): the document, or a journal's entry. */
    source?: EntrySource | null; entry_id?: string | null }[];
  /** Each credit not applied at the date: a credit note, a supplier credit, a payment's part not applied. `amount` is negative, in the company's currency. */
  not_applied?: AgeingCredit[];
}

/** A credit not applied at the ageing's date; `open` in its own currency, `amount` (negative) in the company's. */
export type AgeingCredit = { id: string; contact_id: string; type: "credit_note" | "vendor_credit" | "payment_received" | "payment_made" | string;
  number: string | null; reference: string | null; memo: string | null; date: string; currency: string; total: string; open: string; amount: string;
  base_total: string; exchange_rate: string; created_by?: string | null; posted_by?: string | null; location?: string | null; journal_entry_id?: string | null;
  source?: EntrySource | null; entry_id?: string | null };

/** GET /reports/payables-receivables-check: each control account against its open items at a date. */
export interface PayablesReceivablesCheck {
  as_of: string;
  currency: string;
  /** How many things to look at: parties that differ, accounts with lines with no party, sub-accounts with a balance, credits with no exchange difference. */
  problems: number;
  /** 169: whether this person may post a missing exchange difference (accounting.revalue). */
  can?: { post_difference: boolean };
  accounts: {
    side: "receivable" | "payable"; account_id: string; code: string; name: string; ledger: string; open_items: string;
    /** A revaluation on the date: in the ledger, in no open item, so not a difference (169). */
    unrealised?: string;
    difference: string;
    contacts: { contact_id: string; name: string; ledger: string; open_items: string; unrealised?: string; difference: string }[];
    /** 169: credits applied across two rates before the exchange difference was booked with them. */
    credits_without_difference?: CreditWithoutDifference[];
    no_contact: { count: number; total: string; lines: { date: string; entry_id: string; journal_no: string; source_type: string; memo: string | null; debit: string; credit: string }[] };
    sub_accounts: { account_id: string; code: string; name: string; balance: string }[];
  }[];
}

/**
 * A credit note or supplier credit applied to an invoice or bill at another rate with no exchange difference booked
 * (before 169). `effect` is what posting it moves on the account (natural sign); `size` the gain or loss.
 */
export type CreditWithoutDifference = { id: string; contact_id: string; name: string; credit_id: string; credit_number: string; target_id: string; target_number: string;
  currency: string; amount: string; credit_rate: string; owed_rate: string; applied_on: string; posts_on: string; effect: string; exchange: "gain" | "loss"; size: string };

/** 169: a customer or supplier list against the control account at today (null when searched). */
export type ListAgreement = { as_of: string; ledger: string; balances: string; difference: string };

/** GET /customers/{id}/statement: the receivable account's lines for the customer, with a running balance. */
/** A statement line: the ledger line with its transaction (type, number, due date, open balance, foreign amount, who made it). */
export type PartyStatementLine = { date: string; entry_id?: string; entry: number; journal_no?: string | null; source?: EntrySource | null; source_type: string; memo: string | null; reference: string | null; their_reference?: string | null; document_id: string | null;
  payment_id?: string | null; debit: string; credit: string; balance: string; type?: string; due_date?: string | null; open_balance?: string | null;
  foreign_amount?: string | null; currency?: string | null; exchange_rate?: string | null; created_by?: string | null; posted_by?: string | null };

export interface CustomerStatement {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  customer: { id: string; name: string; tax_id: string | null; address?: Address };
  currency: string;
  from: string;
  to: string;
  opening: string;
  closing: string;
  lines: PartyStatementLine[];
}

/** Module 6: the general ledger for a period, account by account (amounts are debit minus credit, base currency). */
/** A general ledger line, with its transaction and the other side of the entry (`split`). */
export type LedgerLine = { line_id: string; date: string; entry_id: string; entry: number;
  /** The journal number people see (entryLabel); `entry` is the books' own, internal. */
  journal_no?: string | null; source_type: string; status: string; memo: string | null; description: string | null;
  /** What the line opens (sourceHref): the record that made its entry; its kind alone, without an id, when it has none. */
  source?: EntrySource | null;
  contact: string | null; debit: string; credit: string; balance: string; amount?: string; type?: string; number?: string | null; document_id?: string | null;
  /** Their number on the line's document: the supplier's invoice number, a receipt's, the customer's order number. */
  their_reference?: string | null;
  payment_id?: string | null; due_date?: string | null; split?: string | null; foreign_amount?: string | null; currency?: string | null; exchange_rate?: string | null;
  location?: string | null; class?: string | null; project?: string | null; created_by?: string | null; posted_by?: string | null;
  /** When the transaction was made, and who changed it last and when (ISO moments, UTC). */
  created_at?: string | null; modified_by?: string | null; modified_at?: string | null;
  /** An account kept in another currency: its running balance in that currency. */
  foreign_balance?: string };

/** GET /reports/journal: every entry of a period with its lines (Journal), each line on its account. */
export interface JournalReport {
  from: string | null;
  to: string | null;
  currency: string;
  truncated: boolean;
  lines: (LedgerLine & { account_id: string; account_code: string; account_name: string })[];
}

/** The choices of the reports' Filter bar (step 11). */
export interface FilterChoices {
  names: { id: string; name: string; customer: boolean; supplier: boolean; active: boolean }[];
  names_truncated: boolean;
  tags: { id: string; name: string; active: boolean }[];
  people: { id: string; name: string }[];
  currencies: string[];
  /** The six kinds, as older screens read them. */
  methods: string[];
  /** 173: the company's payment methods, built-in first, switched off too (older answers have none). */
  payment_methods?: { id: string; name: string; works_like: string; active: boolean }[];
  /** Step 12: the Item and Warehouse of the stock reports and the sales and purchases (older answers have none). */
  items?: { id: string; name: string; sku: string | null; active: boolean }[];
  warehouses?: { id: string; name: string; active: boolean }[];
}

export interface GeneralLedger {
  from: string;
  to: string;
  currency: string;
  truncated: boolean;
  /** Every account shown, added up by the database: whole even when the list is cut short. `change` is debits less credits. */
  totals?: { opening: string; debits: string; credits: string; change: string; closing: string };
  /** The names behind the filters a drill-down set. */
  filters?: { contact: { id: string; name: string } | null; tag: { id: string; name: string } | null; accounts: number | null };
  accounts: { account_id: string; code: string; name: string; type: string; opening: string; debits: string; credits: string; closing: string;
    lines: LedgerLine[];
    /** An account kept in another currency: that currency and its balances in it. */
    currency?: string; foreign_opening?: string; foreign_closing?: string }[];
}

export interface TrialBalanceRow {
  account_id: string;
  code: string;
  name: string;
  type: string;
  /** The account it is a sub-account of (listed too), or null. */
  parent_id?: string | null;
  debit: string;
  credit: string;
  /** Any posting up to the date (a balance of nil included). */
  has_activity?: boolean;
  /** An account kept in another currency: that currency and its balance in it at the date. */
  currency?: string | null;
  foreign_balance?: string | null;
  /** For a period only: the balance brought forward (as a debit or a credit), and everything posted in the period. */
  opening_debit?: string;
  opening_credit?: string;
  period_debit?: string;
  period_credit?: string;
}

/** Module 6: what to check before closing the books through a date. */
export interface CloseChecklist {
  period_end: string;
  warnings: number;
  books_closed_until: string | null;
  items: { key: string; label: string; status: "ok" | "warn"; detail: string; link?: string; items: { id: string | null; label: string; note: string; link: string }[] }[];
  can: { reopen: boolean };
}

/** Module 6: a month-end revaluation of foreign balances, previewed or posted. */
export interface RevaluationLine {
  kind: "account" | "invoice" | "credit_note" | "bill" | "vendor_credit";
  label: string;
  currency: string;
  amount: string;
  booked: string;
  rate: string;
  restated: string;
  difference: string;
  document_id: string | null;
  account_id: string;
}

export interface RevaluationPreview {
  as_of: string;
  rates: Record<string, string>;
  /** 146: where each rate not entered for the run came from (the company's own or the official one); null when entered. */
  rate_sources?: Record<string, { rate_date: string; origin: "company" | "official"; source_label: string | null; reference: boolean } | null>;
  lines: RevaluationLine[];
  net: string;
}

export interface RevaluationRun extends RevaluationPreview {
  id: string;
  by: string | null;
  entry: { id: string; number: number };
  reversal: { id: string; number: number; date: string };
}

/** Module 6: a fiscal year and what can be done with it now. */
export interface FiscalYear {
  id: string;
  starts_on: string;
  ends_on: string;
  status: "open" | "closing" | "closed" | "reopened";
  closed_by: string | null;
  closed_at: string | null;
  can_close: boolean;
  can_reopen: boolean;
  /** The adjustments period for the auditor: adjustments posted into the closed year, and when its audit was signed off. */
  adjustments: number;
  adjustments_closed_at: string | null;
  signed_off_by: string | null;
  can_adjust: boolean;
}

/** The auditor's worksheet for a fiscal year: balances before the close, the audit adjustments, and after (debit positive). */
export interface AdjustedTrialBalance {
  year: { id: string; starts_on: string; ends_on: string; status: FiscalYear["status"]; adjustments_closed_at: string | null };
  lines: { account_id: string; code: string; name: string; type: string; unadjusted: string; adjustments: string; adjusted: string }[];
  totals: { unadjusted: string; adjustments: string; adjusted: string };
  adjustments: { id: string; number: number; memo: string | null; posted_by: string | null; posted_at: string }[];
  can: { adjust: boolean };
}

export interface ProfitAndLossRow {
  code: string;
  name: string;
  current: string;
  previous: string | null;
}

/** GET /reports/profit-and-loss/columns: the profit and loss with the "Display columns by". */
export type PnlColumnsBy = "period" | "contact" | "location" | "class" | "project";
export interface ProfitAndLossColumns {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string; to: string; by: PnlColumnsBy; currency: string;
  /** In order; a period column's key is its position ("1", "2" ...) and its label its first day (the page names it). */
  columns: { key: string; label: string }[];
  sections: Record<"income" | "cost_of_sales" | "expenses", { account_id: string; code: string; name: string; values: string[]; total: string }[]>;
  totals: Record<"income" | "cost_of_sales" | "gross_profit" | "expenses" | "net_profit", { values: string[]; total: string }>;
}

export interface ProfitAndLoss {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  /** Accrual (when invoiced or billed) or cash (when the money moved). */
  basis?: "accrual" | "cash";
  sections: { income: ProfitAndLossRow[]; cost_of_sales: ProfitAndLossRow[]; expenses: ProfitAndLossRow[] };
  totals: Record<"income" | "cost_of_sales" | "gross_profit" | "expenses" | "net_profit", { current: string; previous: string | null }>
    /** 092: what revaluations put in the surplus, and the profit with it. */
    & Partial<Record<"other_comprehensive_income" | "total_comprehensive_income", { current: string; previous: string | null }>>;
}

/** Module 10: the balance sheet at a date, with the accounting equation checked. */
export interface BalanceSheet {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  sections: Record<"assets" | "liabilities" | "equity", { code: string; name: string; amount: string; currency?: string; foreign_balance?: string }[]>;
  /** The accounts asked for (`rows`), each in its group and under its parent. */
  accounts?: BalanceSheetAccount[];
  /** The groups in order: Assets (Current assets …), Liabilities, Equity. */
  layout?: BalanceSheetGroup[];
  equation: { assets: string; liabilities: string; equity: string; profit_to_date: string; liabilities_and_equity: string; difference: string; balanced: boolean };
}

export interface BalanceSheetAccount {
  account_id: string; code: string; name: string; type: string; parent_id: string | null;
  /** Its group's key (its top parent's group). */
  group: string;
  amount: string; has_activity: boolean; currency?: string; foreign_balance?: string;
}

export interface BalanceSheetGroup { key: string; label: string; children: BalanceSheetGroup[] }

export interface CashFlowStatement {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string;
  to: string;
  currency: string;
  net_profit: string;
  sections: Record<"operating" | "investing" | "financing", { code: string; name: string; amount: string }[]>;
  totals: Record<"operating" | "investing" | "financing", string>;
  net_change: string;
  opening_cash: string;
  closing_cash: string;
  cash_change: string;
  balanced: boolean;
}

/** GET /reports/cash-flow?method=direct: the cash received and paid by what it was for (Module 10). */
export interface DirectCashFlow {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string; to: string; currency: string; method: "direct";
  lines: { key: string; label: string; amount: string; accounts: { code: string; name: string; amount: string }[] }[];
  totals: Record<"operating" | "investing" | "financing", string>;
  net_change: string; opening_cash: string; closing_cash: string; cash_change: string; balanced: boolean;
}

/** GET /reports/notes: the notes to the financial statements (Module 10). */
export interface NotesLines { lines: { code: string; name: string; amount: string }[]; total: string }
export interface FinancialNotes {
  from: string; to: string; company: string; currency: string;
  policies: { framework: string; basis: string; fiscal_year_start_month: number; inventory: string; depreciation_methods: string[]; revaluation?: boolean };
  ppe: { cost: { opening: string; additions: string; revaluations?: string; disposals: string; closing: string };
    depreciation: { opening: string; charged: string; revaluations?: string; released: string; closing: string };
    carrying_opening: string; carrying_closing: string };
  receivables: NotesLines; inventory: NotesLines; payables: NotesLines; taxes: NotesLines; loans: NotesLines & { movement: string };
}

export interface ChangesInEquity {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string;
  to: string;
  currency: string;
  lines: { code: string | null; name: string; opening: string; movement: string; closing: string }[];
  net_profit: string;
  opening: string;
  movement: string;
  closing: string;
}

export interface FinancialHealth {
  from: string;
  to: string;
  days: number;
  currency: string;
  figures: Record<"current_assets" | "current_liabilities" | "inventory" | "cash" | "receivables" | "payables" | "revenue" | "gross_profit" | "net_profit" | "credit_sales" | "purchases", string>
    & { monthly_cash_outflow: string | null };
  ratios: Record<"current_ratio" | "quick_ratio" | "cash_runway_months" | "dso_days" | "dpo_days" | "gross_margin" | "net_margin", string | null>;
}

/** Module 10: profit by location, class or project. */
export interface ProfitByDimension {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  kind: "location" | "class" | "project";
  from: string;
  to: string;
  currency: string;
  rows: { id: string | null; code: string | null; name: string; income: string; cost_of_sales: string; expenses: string; profit: string; margin: string | null }[];
  totals: Record<"income" | "cost_of_sales" | "expenses" | "profit", string>;
}

/** Module 10: sales or purchases by customer or supplier, item, or month. */
export interface DocumentAnalysis {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  side: "sales" | "purchases";
  group: "contact" | "item" | "month";
  from: string;
  to: string;
  currency: string;
  rows: { key: string | null; label: string; amount: string; tax: string; documents: number; quantity: string | null; share: string | null }[];
  totals: Record<"amount" | "tax", string>;
  /** The documents behind one row, when `row` was asked for: their total is the row's amount (and tax); the list holds up to 2,000. */
  detail?: { row: string; documents: { id: string; type: string; number: string | null; date: string; contact: string | null; amount: string; tax: string }[]; amount: string; tax: string; count: number };
}

/** Module 10/11: the audit log, newest first. */
export interface AuditEntry {
  id: number;
  at: string;
  user: { id: string; name: string } | null;
  actor_type: string;
  action: string;
  subject_type: string;
  subject_id: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  ip: string | null;
  device: string | null;
  /** The invoice, bill or credit the entry is about, when it is one. */
  document?: { id: string; type: string; number: string | null } | null;
}

export interface AuditLog {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  data: AuditEntry[];
  more: boolean;
  next_before_id: number | null;
  actions: string[];
  subject_types: string[];
  people: { id: string; name: string }[];
}

/** Module 10: a transaction report (Invoice list, Open invoices, Transaction list by date …): every row has every field. */
export interface TransactionReportData {
  report: string; from: string; to: string; currency: string; truncated: boolean;
  rows: import("./transactionColumns").TxLine[];
}

/** Module 10: a report saved by the person signed in, with the dates its period covers today. */
export interface SavedReport {
  id: string;
  name: string;
  report: string;
  period: string;
  period_label: string;
  from_date: string | null;
  to_date: string | null;
  options: Record<string, string>;
  schedule: "none" | "weekly" | "monthly";
  next_send_on: string | null;
  last_sent_at: string | null;
  covers: { from?: string | null; to?: string | null; as_of?: string | null };
}

/** 138 (E2): the forms whose drafts are kept in transaction_drafts. */
export type DraftKind = "journal" | "deposit" | "receive_payment" | "pay_bills" | "refund" | "transfer";

/**
 * A journal, deposit, payment, payment of bills, refund or transfer kept as a draft (138, E2): what a list shows of it.
 * Seen by its author and by whoever may post its kind.
 */
export interface TransactionDraft {
  id: string;
  kind: DraftKind;
  label: string | null;
  amount: string | null;
  currency: string | null;
  date: string | null;
  /** A refund's: to a customer (money out) or from a supplier (money in). */
  side: "customer" | "supplier" | null;
  created_by: { id: string; name: string | null };
  mine: boolean;
  created_at: string;
  updated_at: string;
  lock_version: number;
  can: { post: boolean; discard: boolean };
}

/** A draft opened again: with the form's values as they were saved (the body its post action sends). */
export interface TransactionDraftDetail extends TransactionDraft {
  payload: Record<string, unknown>;
}

/** A draft posted through its form's endpoint: that endpoint's answer (a journal over the approval limit: its request). */
export interface PostedDraft {
  kind: DraftKind;
  document: { id?: string; request?: { id: string } } & Record<string, unknown>;
}

/** Module 11: a person in the company, invited, active or deactivated. */
export interface Member {
  id: string;
  user: { id: string; name: string; email: string };
  role: string;
  /** A custom role's own permissions (with company.view); empty for every other role. */
  permissions: string[];
  status: "invited" | "active" | "deactivated";
  invited_at: string | null;
  joined_at: string;
  me?: boolean;
  /** May correct posted invoices and bills (transactions.edit), by role or a custom role's own choice. */
  can_correct?: boolean;
  /** Signs in with an authenticator app. */
  authenticator?: boolean;
  /** 160: ticked by name to see an account's balance when choosing it. */
  sees_balances?: boolean;
  /** Why they see balances or not: always (owner, admin), their role is ticked, ticked by name, or not at all. */
  balances?: "always" | "role" | "person" | "none";
}

export type AuthenticatorPolicy = "owners_admins" | "everyone" | "optional";

/** Module 10: the custom report (rows by one grouping, columns by period). */
export interface CustomReport {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string; to: string; currency: string;
  columns: string[];
  rows: { key: string | null; code: string | null; label: string; values: string[]; total: string }[];
  totals: string[];
  total: string;
}

export interface InvoiceRetention { id: string; amount: string; held_on: string; released_on: string | null }
/** GET /invoices/{id}/write-offs: bad debts written off this invoice, and whether this role may write one off (078). */
export interface InvoiceWriteOff { id: string; amount: string; written_off_on: string; reason: string; reversed_on: string | null; reversal_reason: string | null }
/** GET /price-lists (080): a price list is a group of customers who pay its prices. */
export interface PriceList { id: string; name: string; currency: string; notes: string | null; is_active: boolean; items: number; customers: number }
export interface PriceListDetail extends Omit<PriceList, "items" | "customers"> {
  prices: { item_id: string; name: string; sku: string | null; sale_price: string | null; unit_price: string }[];
  /** Archived customers too: while on the list they keep it in use. */
  customers: { id: string; name: string; is_active?: boolean }[];
  can: { manage: boolean };
}
/** GET /invoices/{id}/interest: what charging interest on late payment would make, and what was charged before (079). */
export interface LateInterestPreview {
  rate: string | null; account_id: string | null; owed: string; currency: string; from: string | null; through: string; days: number; amount: string;
  charged: { id: string; number: string | null; status: string; from: string; through: string; total: string }[];
  can: { charge: boolean };
}
export interface InvoiceWriteOffs { data: InvoiceWriteOff[]; can: { write_off: boolean } }

export interface InvoiceReminderSent { kind: "manual" | "scheduled"; step: number | null; sent_to: string; sent_at: string }

export interface Invitation { company_name: string; role: string; email: string; name: string; new_account: boolean; expires_at: string }

/** A document the assistant's lookup found by its number: enough to tell two apart and to open its page. */
export interface AssistDocument { id: string; type: string; number: string; reference: string | null; issue_date: string | null; status: string; contact: string | null }

/**
 * GET /search/documents (step 13, Ctrl+K): a record that carries the number typed, of a kind the role may open. `number`:
 * the document's number, the payment's or refund's reference, DEP- or TRF- and the number, the journal's number; `reference`:
 * a bill's supplier number; `name`: the customer or supplier, the bank account, "From to To" for a transfer, a journal's memo.
 */
export interface FoundRecord { kind: string; id: string; number: string | null; reference: string | null; date: string | null; status: string; name: string | null }

/** How many of the documents read agreed on a suggestion. */
export interface AssistAgreed { uses: number; of: number }
/** GET /assist/suggestions: what a form is likely to need for one customer or supplier, from their posted documents. */
export interface AssistSuggestions {
  contact: { id: string; name: string };
  documents: number;
  saved: { account: { id: string; code: string; name: string } | null };
  account: (AssistAgreed & { id: string; code: string; name: string }) | null;
  /** `id` null: their documents usually carry no tax. */
  tax: (AssistAgreed & { id: string | null; name: string }) | null;
  terms: (AssistAgreed & { id: string; name: string }) | null;
  class: (AssistAgreed & { id: string; name: string }) | null;
  location: (AssistAgreed & { id: string; name: string }) | null;
  amounts: { currency: string; low: string; typical: string; high: string; of: number } | null;
  last: { id: string; type: string; number: string; date: string | null; currency: string; total: string;
    lines: { item_id: string | null; unit_id: string | null; description: string; quantity: string; unit_price: string; account_id: string; tax_rate_id: string | null }[] } | null;
}
export type SuggestionPart = "account" | "tax" | "terms" | "class" | "location" | "last";

/** POST /assist/check: what a form holds before it is saved, as the checks read it. */
export interface CheckValues {
  contact_id?: string | null; date: string; total?: string | null; currency?: string | null; fx_rate?: string | null; reference?: string | null; document_id?: string | null;
  lines?: { account_id?: string | null; tax_rate_id?: string | null; item_id?: string | null; debit?: string | null; credit?: string | null; contact_id?: string | null }[];
}
/** A notice of what needs attention (GET assist/insights): its key (what it is about), why it is shown, where to act. */
export interface Insight { key: string; tone: "bad" | "warn"; title: string; reason: string; href: string }
/** Why a profit and loss row changed (GET assist/explain): who and which entries are behind its amount. */
export interface ExplainQuery { account_code: string; from: string; to: string; compare_from?: string; compare_to?: string; location_id?: string; class_id?: string; project_id?: string; source?: string }
export interface AssistExplained {
  currency: string; from: string; to: string; compare_from: string | null; compare_to: string | null;
  account: { code: string; name: string; type: string };
  current: string; previous: string | null; change: string | null;
  contacts: { id: string | null; name: string | null; current: string; previous: string | null; change: string | null }[];
  others: { count: number; current: string; previous: string | null; change: string | null } | null;
  entries: { entry_id: string; label: string; date: string; memo: string | null; contact: string | null; amount: string; source: EntrySource | null }[];
}
/** One thing to check: what was found, and why it is said. */
export interface CheckFinding { check: string; message: string; reason: string }

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
  }
}

interface RequestOptions {
  token?: string;
  companyId?: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | undefined>;
}

/**
 * Read at call time, not when the module loads: the production image is built once and pointed at an API by
 * its runtime environment. A module-level constant would freeze the build machine's (empty) value.
 */
export const apiBaseUrl = (): string | undefined => process.env.LEDGERLY_API_URL ?? process.env.NEXT_PUBLIC_LEDGERLY_API_URL;
export const isDemoMode = (): boolean => !apiBaseUrl();

export async function api<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const base = apiBaseUrl();
  if (!base) throw new ApiError(0, "LEDGERLY_API_URL is not set (demo mode)");

  const url = new URL(`/api/v1/${path.replace(/^\//, "")}`, base);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (typeof v === "string") url.searchParams.set(k, v);   // strings only: a page may hand over a richer object

  // Loaded here, not at the top: this module is also imported by tests and for its types.
  const visitor = await import("./visitor").then((m) => m.visitorHeaders()).catch(() => ({}));

  const started = performance.now();
  const res = await fetch(url, {
    method: opts.method ?? "GET",
    headers: {
      Accept: "application/json",
      ...visitor,
      ...(opts.body ? { "Content-Type": "application/json" } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      ...(opts.companyId ? { "X-Company-Id": opts.companyId } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
    cache: "no-store",
  });

  const body = res.status === 204 ? null : await res.json().catch(() => null);
  logSlowCall(opts.method ?? "GET", url.pathname, performance.now() - started, res.headers.get("server-timing"));
  if (!res.ok) throw new ApiError(res.status, (body as { message?: string } | null)?.message ?? res.statusText, body);
  return body as T;
}

/** Calls slower than this are written to the web app's log. */
export const SLOW_CALL_MS = 1000;

/**
 * One line in the web app's log for a slow API call: method, path (no query, no body), the time it took here, and
 * the API's own account of it (Server-Timing: PHP and database time, number of queries). A slow page can then be
 * traced to the call, and the call to the network, PHP or the database.
 */
export function logSlowCall(method: string, path: string, ms: number, serverTiming: string | null, log: (line: string) => void = console.warn): void {
  if (ms < SLOW_CALL_MS) return;
  log(`[api] slow ${method} ${path} ${Math.round(ms)} ms${serverTiming ? `; api: ${serverTiming}` : ""}`);
}

export type { SignedInSession } from "./sessions";
export type { Grantable } from "./team";
export type { Subscription } from "./subscription";
import type { ImportField, ImportResult } from "./imports";
import type { Subscription } from "./subscription";
import type { Grantable } from "./team";
import type { SignedInSession } from "./sessions";

/** A file from the API (not JSON), passed on as it came; an error answer becomes an ApiError as in api(). */
export async function apiFile(path: string, opts: { token: string; companyId: string }): Promise<Response> {
  const base = apiBaseUrl();
  if (!base) throw new ApiError(0, "LEDGERLY_API_URL is not set (demo mode)");
  const visitor = await import("./visitor").then((m) => m.visitorHeaders()).catch(() => ({}));
  const res = await fetch(new URL(`/api/v1/${path.replace(/^\//, "")}`, base), {
    headers: { Accept: "application/json, application/zip", ...visitor, Authorization: `Bearer ${opts.token}`, "X-Company-Id": opts.companyId },
    cache: "no-store",
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new ApiError(res.status, (body as { message?: string } | null)?.message ?? res.statusText, body);
  }
  return res;
}

/**
 * A file sent to the API as multipart (attachments, 063), under the user's own session. The API decides the file's
 * type by its content and checks the permission again.
 */
export async function apiUpload(path: string, form: FormData, opts: { token: string; companyId: string }): Promise<unknown> {
  const base = apiBaseUrl();
  if (!base) throw new ApiError(0, "LEDGERLY_API_URL is not set (demo mode)");
  const visitor = await import("./visitor").then((m) => m.visitorHeaders()).catch(() => ({}));
  const res = await fetch(new URL(`/api/v1/${path.replace(/^\//, "")}`, base), {
    method: "POST", body: form, cache: "no-store",
    headers: { Accept: "application/json", ...visitor, Authorization: `Bearer ${opts.token}`, "X-Company-Id": opts.companyId },
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, (body as { message?: string } | null)?.message ?? res.statusText, body);
  return body;
}

/** A file kept with a document (063). */
export interface Attachment {
  id: string;
  file_name: string;
  content_type: "application/pdf" | "image/png" | "image/jpeg" | "image/webp";
  size_bytes: number;
  created_at: string;
  added_by: string;
}

export type AttachmentKind = "invoice" | "bill" | "expense" | "expense_claim" | "journal" | "quote" | "sales_order" | "purchase_order" | "sales_receipt" | "delivery_note";

/** Module 9 (095): a lease, as the lessee. */
export interface Lease {
  id: string; code: string; name: string; kind: "finance" | "operating"; status: "active" | "ended";
  lessor: { id: string; name: string } | null; starts_on: string; months: number; payment: string; in_advance: boolean;
  annual_rate: string | null; present_value: string | null; fixed_asset_id: string | null; commencement_entry_id: string | null;
}
export type LeaseBands = { within_year: string; one_to_five: string; later: string };
export interface LeaseRegister {
  data: (Lease & { paid: number; owed: string | null; to_pay: LeaseBands })[];
  to_pay: LeaseBands; as_of: string; can: { manage: boolean; pay: boolean };
}
export interface LeaseDetail extends Lease {
  schedule: { number: number; due_on: string; amount: string; interest: string; principal: string; owed: string; paid_on: string | null; entry_id: string | null }[];
  can: { manage: boolean; pay: boolean };
}

/** Module 1 (094): a custom tag, and the transactions it can go on. */
export interface Tag { id: string; name: string; is_active: boolean; used: number }
/** Module 3: the bank payment file of a day's supplier payments by bank transfer or mobile money. */
export interface BankPaymentFile {
  date: string; account_id: string | null; method: "bank_transfer" | "mobile_money";
  rows: { payment_id: string; supplier: string; contact_id: string; amount: string; currency: string; reference: string | null; from: string;
    institution: string; account_name: string; account_number: string; details_changed_on: string | null }[];
  missing: { payment_id: string; supplier: string; contact_id: string; amount: string; currency: string; needs: string }[];
  recently_changed: number; totals: Record<string, string>; filename: string; csv: string;
}
/** 098: a bin inside a warehouse and the stock items kept in it. */
export interface Bin {
  id: string; warehouse_id: string; warehouse: string; code: string; name: string | null; is_active: boolean;
  items: { id: string; name: string; sku: string | null; unit: string }[];
}
export type TagKind = "invoice" | "bill" | "expense" | "journal";
export const tagPath = (kind: TagKind) => ({ invoice: "invoices", bill: "bills", expense: "expenses", journal: "journal-entries" })[kind];
export interface TransactionTags { data: { id: string; name: string }[]; tags: { id: string; name: string }[]; can: { tag: boolean } }
export interface TagReport {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string; to: string;
  data: { id: string; name: string; is_active: boolean; transactions: number; income: string; expenses: string; profit: string;
    accounts: { account_id: string; code: string; name: string; type: "income" | "expense"; amount: string }[] }[];
}
export const attachmentPath = (kind: AttachmentKind) => ({
  invoice: "invoices", bill: "bills", expense: "expenses", expense_claim: "expense-claims", journal: "journal-entries",
  quote: "quotes", sales_order: "sales-orders", purchase_order: "purchase-orders", sales_receipt: "sales-receipts",
  delivery_note: "delivery-notes",   // 162: the signed copy
})[kind];

/** GET /expense-claims (083): what a member paid out of their own pocket, claimed back as a bill payable to them. */
export interface ExpenseClaim {
  id: string; number: string | null; status: Invoice["status"]; issue_date: string; currency: string; total: string; amount_due: string;
  claimed_by: string; notes: string | null; contact: { id: string; name: string };
  /** 163: a mileage or daily allowance line is quantity (km or days) × the company's rate, with no tax; a receipt has none. */
  lines?: (InvoiceLine & { claim_kind?: ClaimKind | null })[];
  can?: { submit: boolean; approve: boolean; attach: boolean; edit?: boolean };
}
/** 163: the kinds of claim line paid at a rate set in Settings. */
export type ClaimKind = "mileage" | "per_diem";
/** A kind the company has set a rate for, as the claim form offers it. */
export interface ClaimKindOption { kind: ClaimKind; label: string; unit: string; rate: string; currency: string }
/** A line of a purchase requisition (132): a purchase line, with what it names. Lines asked for before 132 have no account. */
export interface PurchaseRequisitionLine {
  line_no: number; description: string; quantity: string; unit_price: string; line_subtotal: string; line_tax: string;
  item_id: string | null; item_name?: string | null; account_id: string | null; account_code?: string | null; account_name?: string | null;
  tax_rate_id: string | null; tax_rate_name?: string | null; tax_rate?: string | null;
  project_id: string | null; project_name?: string | null; class_id: string | null; class_name?: string | null; location_id: string | null; location_name?: string | null;
}
/** GET /purchase-requisitions/{id} (084, 132): something a member asked to be bought, a numbered purchase document. */
export interface PurchaseRequisition {
  id: string; number: string; status: "draft" | "requested" | "approved" | "rejected" | "withdrawn" | "ordered"; reason: string; needed_by: string | null;
  created_at: string; updated_at?: string | null;
  requested_by: string; requested_by_name: string; decided_by_name: string | null; decided_at?: string | null; decision_note: string | null;
  purchase_order_id: string | null; purchase_order_number: string | null;
  contact_id: string | null; supplier_name: string | null; currency: string; fx_rate: string; tax_mode: TaxMode;
  class_id: string | null; class_name?: string | null; location_id: string | null; location_name?: string | null; notes: string | null;
  subtotal: string; tax_total: string; total: string;
  lines: PurchaseRequisitionLine[];
  can: { edit: boolean; submit: boolean; withdraw: boolean; decide: boolean; order: boolean };
  options: { suppliers: { id: string; name: string }[]; accounts: ListedAccount[]; accounts_above?: ListedAccount[]; needs_account: boolean } | null;
}
export interface RequisitionList {
  data: { id: string; number: string; status: PurchaseRequisition["status"]; reason: string; needed_by: string | null; created_at: string; purchase_order_id: string | null;
    requested_by: string; requested_by_name: string; contact_id: string | null; supplier_name: string | null; currency: string; total: string; lines: number }[];
  can: { see_all: boolean; approve: boolean; order: boolean };
}
/** GET /purchase-requisitions/options (132): what the requisition form offers anyone who may ask. */
export interface RequisitionOptions {
  suppliers: { id: string; name: string; tax_id: string | null; currency: string | null; payment_terms_days: number; payment_terms_id: string | null;
    default_account_id: string | null; email: string | null }[];
  accounts: ListedAccount[];
  accounts_above?: ListedAccount[];
  tax_rates: { id: string; code: string; name: string; rate: string }[];
  items: { id: string; name: string; type: Item["type"]; unit: string; price: string | null; account_id: string | null; sku: string | null }[];
  currencies: string[];
  base_currency: string;
  projects: { id: string; code: string; name: string }[];
  classes: { id: string; code: string; name: string }[];
  locations: { id: string; code: string; name: string }[];
  numbering: Numbering;
}
/** GET /items/{id}/assembly (087): what one is made of, and the builds. */
export interface ItemAssembly {
  parts: { part_id: string; name: string; unit: string; quantity: string }[];
  builds: { id: string; quantity: string; built_on: string; reference: string | null; value: string | null; warehouse: string; built_by: string }[];
  can: { set_parts: boolean; build: boolean };
}
export interface ExpenseClaimList {
  data: ExpenseClaim[]; can: { see_all: boolean; approve: boolean };
  options: { accounts: ListedAccount[]; accounts_above?: ListedAccount[]; tax_rates: { id: string; code: string; name: string; rate?: string }[];
    /** 163: mileage and daily allowance, once their rate is set. */
    kinds?: ClaimKindOption[] };
}

/** GET public/quote (065): a quote as its customer sees it through the emailed link. */
/** 099: an invoice seen through a shared link, without an account. */
export interface PublicInvoice {
  company: { name: string; tin: string | null; email: string | null; phone: string | null; logo?: string | null; payment_details?: string | null; date_format?: string; calendar?: "gregorian" | "ethiopian" };
  customer: string | null;
  invoice: {
    number: string; issue_date: string; due_date: string | null; terms?: string | null; currency: string; subtotal: string; tax_total: string; total: string; amount_due: string; paid: boolean;
    notes: string | null; lines: { description: string; quantity: string; unit_price: string; amount: string }[];
  };
  expires_at: string;
}
/** An invoice or quote sent by WhatsApp: its link, the message, and the WhatsApp link that opens the chat with it written. */
export interface SharedDocument { url: string; message: string; expires_at: string; to: string | null; whatsapp_url: string; status: string }
export interface PublicQuote {
  company: { name: string; tin: string | null; email: string | null; phone: string | null; logo?: string | null; payment_details?: string | null; date_format?: string; calendar?: "gregorian" | "ethiopian" };
  customer: string | null;
  quote: {
    number: string; issue_date: string; valid_until: string | null; currency: string; subtotal: string; tax_total: string; total: string;
    notes: string | null; status: string; lines: { description: string; quantity: string; unit_price: string; amount: string }[];
  };
  answer: "accepted" | "declined" | null;
  answered_at: string | null;
  expires_at: string;
  can_answer: boolean;
}

export interface User {
  id: string;
  name: string;
  email: string;
  /** True once an authenticator app is set up: sign-in then asks for a code. */
  mfa_enabled: boolean;
  /** True once the emailed link was opened; needed to create a company. */
  email_verified: boolean;
}

export interface AuthResult {
  user: User;
  token: string;
}

/** GET /auth/demo: the demo company and the roles one can sign in as (404 when demo sign-in is off). */
export interface DemoOptions {
  company: string;
  roles: { role: string; label: string; about: string }[];
}

/** The password was right, but an authenticator code is needed before a token is issued. */
export interface MfaChallenge {
  mfa_required: true;
  challenge: string;
}

export const ledgerly = {
  login: (body: { email: string; password: string }) => api<AuthResult | MfaChallenge>("auth/login", { method: "POST", body }),
  loginWithCode: (body: { challenge: string; code?: string; recovery_code?: string }) =>
    api<AuthResult>("auth/login/mfa", { method: "POST", body }),
  /** authenticator_required_by: the companies where this person must keep an authenticator app (it cannot be turned off). */
  me: (token: string) => api<{ user: User; authenticator_required_by?: string[] }>("auth/me", { token }),
  demoOptions: () => api<DemoOptions>("auth/demo"),
  demoLogin: (role: string) => api<AuthResult & { role: string }>("auth/demo", { method: "POST", body: { role } }),
  mfaEnrol: (token: string) => api<{ secret: string; otpauth_uri: string }>("auth/mfa/enrol", { method: "POST", token }),
  mfaConfirm: (code: string, token: string) => api<{ recovery_codes: string[] }>("auth/mfa/confirm", { method: "POST", body: { code }, token }),
  mfaDisable: (body: { password: string; code: string }, token: string) => api<null>("auth/mfa", { method: "DELETE", body, token }),
  /** Ten new recovery codes; the old ones stop working. The password and a current code from the app are needed. */
  mfaRecoveryCodes: (body: { password: string; code: string }, token: string) =>
    api<{ recovery_codes: string[] }>("auth/mfa/recovery-codes", { method: "POST", body, token }),
  register: (body: { name: string; email: string; password: string }) => api<AuthResult>("auth/register", { method: "POST", body }),
  logout: (token: string) => api<null>("auth/logout", { method: "POST", token }),
  logoutEverywhere: (token: string) => api<null>("auth/logout-everywhere", { method: "POST", token }),
  sessions: (token: string) => api<{ data: SignedInSession[] }>("auth/sessions", { token }),
  endDeviceSession: (id: string, token: string) => api<null>(`auth/sessions/${encodeURIComponent(id)}`, { method: "DELETE", token }),
  verifyEmail: (token: string) => api<{ message: string }>("auth/email/verify", { method: "POST", body: { token } }),
  resendVerification: (token: string) => api<{ message: string }>("auth/email/resend", { method: "POST", token }),
  forgotPassword: (email: string) => api<{ message: string }>("auth/password/forgot", { method: "POST", body: { email } }),
  invitation: (token: string) => api<Invitation>("auth/invitation", { query: { token } }),
  publicQuote: (token: string) => api<PublicQuote>("public/quote", { query: { token } }),
  publicInvoice: (token: string) => api<PublicInvoice>("public/invoice", { query: { token } }),
  shareDocument: (kind: "invoice" | "quote", id: string, ctx: RequestOptions) =>
    api<SharedDocument>(`${kind === "quote" ? "quotes" : "invoices"}/${encodeURIComponent(id)}/share`, { ...ctx, method: "POST", body: {} }),
  answerPublicQuote: (body: { token: string; answer: "accepted" | "declined"; name: string; note?: string }) =>
    api<{ answer: string; status: string }>("public/quote/answer", { method: "POST", body }),
  acceptInvitation: (body: { token: string; name?: string; password?: string }) =>
    api<{ accepted: boolean; company: string; email: string }>("auth/invitation/accept", { method: "POST", body }),
  resetPassword: (body: { token: string; password: string }) => api<{ message: string }>("auth/password/reset", { method: "POST", body }),
  changePassword: (body: { current_password: string; password: string }, token: string) =>
    api<{ token: string }>("auth/password", { method: "POST", body, token }),
  companies: (token: string) => api<{ data: Company[] }>("companies", { token }),
  createCompany: (body: Record<string, unknown>, token: string) => api<Company>("companies", { method: "POST", body, token }),
  /** 115: the company set-up form as typed so far, kept until the company is made (each value a string). */
  onboardingDraft: (token: string) => api<{ draft: Record<string, string> }>("auth/onboarding-draft", { token }),
  saveOnboardingDraft: (draft: Record<string, string>, token: string) =>
    api<{ draft: Record<string, string> }>("auth/onboarding-draft", { method: "PUT", body: draft, token }),
  /** Start fresh: archive the company being worked in (owner or admin; its name typed to confirm). */
  archiveCompany: (body: { confirm: string; reason?: string }, ctx: RequestOptions) => api<{ id: string; status: string }>("company/archive", { ...ctx, method: "POST", body }),
  /** The demo's owner only (101): a new, empty demo company, every demo account moved to it. */
  demoStartFresh: (ctx: RequestOptions) => api<{ company_id: string }>("demo/start-fresh", { ...ctx, method: "POST", body: {} }),
  /** The demo's owner only: the sample books put into an empty demo company, in the background. */
  demoFill: (ctx: RequestOptions) => api<{ queued: boolean }>("demo/fill", { ...ctx, method: "POST", body: {} }),
  companySettings: (ctx: RequestOptions) => api<CompanySettings>("company", ctx),
  saveCompanySettings: (body: Record<string, unknown>, ctx: RequestOptions) => api<CompanySettings>("company", { ...ctx, method: "PUT", body }),
  setPeriodLock: (body: { books_closed_until: string | null; reason?: string }, ctx: RequestOptions) =>
    api<{ books_closed_until: string | null }>("company/period-lock", { ...ctx, method: "PUT", body }),
  currencies: (ctx: RequestOptions) => api<Currencies>("currencies", ctx),
  setCurrency: (body: { currency: string; enabled: boolean }, ctx: RequestOptions) =>
    api<{ currency: string; is_enabled: boolean }>("currencies", { ...ctx, method: "PUT", body }),
  addExchangeRate: (body: { currency: string; rate_date: string; rate: string }, ctx: RequestOptions) =>
    api<{ id: string }>("exchange-rates", { ...ctx, method: "POST", body }),
  /** The rate a document in this currency dated this day takes when none is typed; null when there is none. */
  rateFor: (currency: string, date: string, ctx: RequestOptions) =>
    api<{ currency: string; rate: string | null; rate_date: string | null; origin?: "company" | "official" | null; source_label?: string | null; reference?: boolean }>(
      "exchange-rates/for-date", { ...ctx, query: { currency, date } }),
  accounts: (ctx: RequestOptions) => api<{ data: Account[] }>("accounts", ctx),
  journal: (q: { from?: string; to?: string; source?: string; search?: string; page?: string; versions?: string }, ctx: RequestOptions) =>
    api<{ data: JournalRow[]; page: number; more: boolean; can: { create: boolean } }>("journal-entries", { ...ctx, query: q }),
  journalEntry: (id: string, ctx: RequestOptions) => api<JournalDetail>(`journal-entries/${encodeURIComponent(id)}`, ctx),
  postJournal: (body: Record<string, unknown>, ctx: RequestOptions) => api<JournalDetail | { request: JournalRequest }>("journal-entries", { ...ctx, method: "POST", body }),
  editJournal: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<JournalDetail | { request: JournalRequest }>(`journal-entries/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  journalReference: (q: { reference?: string; entry_id?: string }, ctx: RequestOptions) =>
    api<{ free: boolean; next: string; suggestion: string | null; message: string | null }>("journal-entries/reference", { ...ctx, query: q }),
  reclassify: (body: { line_ids: string[]; to_account_id: string; date: string; memo?: string }, ctx: RequestOptions) =>
    api<JournalDetail | { request: JournalRequest }>("journal-entries/reclassify", { ...ctx, method: "POST", body }),
  journalRequests: (status: string, ctx: RequestOptions) =>
    api<{ status: string; data: JournalRequest[]; pending: number }>("journal-requests", { ...ctx, query: { status } }),
  journalRequest: (id: string, ctx: RequestOptions) => api<JournalRequest>(`journal-requests/${encodeURIComponent(id)}`, ctx),
  decideJournalRequest: (id: string, step: "approve" | "reject" | "withdraw", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<JournalRequest | JournalDetail>(`journal-requests/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body }),
  recurringJournals: (ctx: RequestOptions) => api<{ data: RecurringJournal[]; due: number; can: { create: boolean } }>("recurring-journals", ctx),
  recurringJournal: (id: string, ctx: RequestOptions) => api<RecurringJournal>(`recurring-journals/${encodeURIComponent(id)}`, ctx),
  saveRecurringJournal: (id: string | null, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<RecurringJournal>(id ? `recurring-journals/${encodeURIComponent(id)}` : "recurring-journals", { ...ctx, method: id ? "PUT" : "POST", body }),
  recurringJournalStep: (id: string, step: "pause" | "resume", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<RecurringJournal>(`recurring-journals/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body }),
  postDueRecurring: (ctx: RequestOptions) =>
    api<{ data: { id: string; name: string; posted: number[]; error: string | null }[]; posted: number }>("recurring-journals/post-due", { ...ctx, method: "POST", body: {} }),
  fixedAssets: (ctx: RequestOptions) => api<FixedAssetRegister>("fixed-assets", ctx),
  taxDepreciation: (yearEnd: string | undefined, ctx: RequestOptions) =>
    api<TaxDepreciationYear>("fixed-assets/tax-depreciation", { ...ctx, query: yearEnd ? { year_end: yearEnd } : {} }),
  fixedAsset: (id: string, ctx: RequestOptions) => api<FixedAssetDetail>(`fixed-assets/${encodeURIComponent(id)}`, ctx),
  saveFixedAsset: (id: string | null, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<FixedAssetDetail>(id ? `fixed-assets/${encodeURIComponent(id)}` : "fixed-assets", { ...ctx, method: id ? "PUT" : "POST", body }),
  disposeFixedAsset: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<FixedAssetDetail>(`fixed-assets/${encodeURIComponent(id)}/dispose`, { ...ctx, method: "POST", body }),
  revalueFixedAsset: (id: string, body: { date: string; fair_value: string; surplus_account_id: string; reason: string }, ctx: RequestOptions) =>
    api<FixedAssetDetail>(`fixed-assets/${encodeURIComponent(id)}/revalue`, { ...ctx, method: "POST", body }),
  impairFixedAsset: (id: string, body: { date: string; amount: string; reason: string }, ctx: RequestOptions) =>
    api<FixedAssetDetail>(`fixed-assets/${encodeURIComponent(id)}/impair`, { ...ctx, method: "POST", body }),
  depreciationPreview: (periodEnd: string | undefined, ctx: RequestOptions) =>
    api<{ period_end: string; lines: { asset_id: string; code: string; name: string; amount: string }[]; total: string }>("depreciation/preview", { ...ctx, query: { period_end: periodEnd } }),
  runDepreciation: (periodEnd: string, ctx: RequestOptions) =>
    api<{ entry: { id: string; number: number }; total: string; assets: number }>("depreciation-runs", { ...ctx, method: "POST", body: { period_end: periodEnd } }),
  projects: (ctx: RequestOptions) => api<{ data: Project[]; can: { manage: boolean } }>("projects", ctx),
  project: (id: string, q: { from?: string; to?: string }, ctx: RequestOptions) => api<ProjectDetail>(`projects/${encodeURIComponent(id)}`, { ...ctx, query: q }),
  setGrant: (id: string, body: { donor_id: string | null; award: string; reference: string | null; restricted: boolean; lines: { account_id: string; amount: string }[] }, ctx: RequestOptions) =>
    api<ProjectDetail>(`projects/${encodeURIComponent(id)}/grant`, { ...ctx, method: "PUT", body }),
  donorReport: (id: string, q: { from?: string; to?: string }, ctx: RequestOptions) => api<DonorReport>(`projects/${encodeURIComponent(id)}/donor-report`, { ...ctx, query: q }),
  saveProject: (id: string | null, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<ProjectDetail>(id ? `projects/${encodeURIComponent(id)}` : "projects", { ...ctx, method: id ? "PUT" : "POST", body }),
  timeEntries: (q: { project_id?: string; from?: string; to?: string }, ctx: RequestOptions) =>
    api<{ data: TimeEntry[]; can: { manage: boolean } }>("time-entries", { ...ctx, query: q }),
  logTime: (body: Record<string, unknown>, ctx: RequestOptions) => api<TimeEntry>("time-entries", { ...ctx, method: "POST", body }),
  updateTime: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<TimeEntry>(`time-entries/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  removeTime: (id: string, ctx: RequestOptions) => api<null>(`time-entries/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  addMilestone: (projectId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ data: ProjectMilestone[] }>(`projects/${encodeURIComponent(projectId)}/milestones`, { ...ctx, method: "POST", body }),
  removeMilestone: (projectId: string, id: string, ctx: RequestOptions) =>
    api<{ data: ProjectMilestone[] }>(`projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  billMilestone: (projectId: string, id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ invoice: { id: string; total: string } }>(`projects/${encodeURIComponent(projectId)}/milestones/${encodeURIComponent(id)}/bill`, { ...ctx, method: "POST", body }),
  billTime: (projectId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ invoice: { id: string; total: string }; entries: number }>(`projects/${encodeURIComponent(projectId)}/bill-time`, { ...ctx, method: "POST", body }),
  taxWorksheet: (q: { kind?: string; from?: string; to?: string }, ctx: RequestOptions) => api<TaxWorksheet>("tax/worksheet", { ...ctx, query: q }),
  taxCalendar: (ctx: RequestOptions) => api<TaxCalendar>("tax/calendar", ctx),
  taxAuditFile: (q: { part: string; from?: string; to?: string }, ctx: RequestOptions) =>
    api<{ filename: string; csv: string; rows: number; truncated: boolean }>("tax/audit-file", { ...ctx, query: q }),
  taxReturns: (ctx: RequestOptions) => api<{ data: TaxReturn[]; can: { file: boolean } }>("tax-returns", ctx),
  taxReturn: (id: string, ctx: RequestOptions) => api<TaxReturn>(`tax-returns/${encodeURIComponent(id)}`, ctx),
  fileTaxReturn: (body: Record<string, unknown>, ctx: RequestOptions) => api<TaxReturn>("tax-returns", { ...ctx, method: "POST", body }),
  /** 172: clear tax customers withheld (used against profit tax, or written off), and undo a clearing. */
  clearWithholding: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ entry: { id: string; number: number }; balance: string }>("tax/withholding/clear", { ...ctx, method: "POST", body }),
  undoWithholdingClearing: (entryId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ reversal: { id: string; number: number } }>(`tax/withholding/cleared/${encodeURIComponent(entryId)}/reverse`, { ...ctx, method: "POST", body }),
  settleTaxReturn: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<TaxReturn>(`tax-returns/${encodeURIComponent(id)}/settle`, { ...ctx, method: "POST", body }),
  taxSettlePreview: (id: string, date: string, ctx: RequestOptions) =>
    api<TaxSettlePreview>(`tax-returns/${encodeURIComponent(id)}/settle-preview`, { ...ctx, query: { date } }),
  reviewQueue: (q: { from?: string; to?: string; reviewed?: string }, ctx: RequestOptions) => api<ReviewQueue>("journal-entries/review", { ...ctx, query: q }),
  reviewEntry: (id: string, note: string | null, ctx: RequestOptions) =>
    api<{ id: string; number: number; flags: string[] }>(`journal-entries/${encodeURIComponent(id)}/review`, { ...ctx, method: "POST", body: note ? { note } : {} }),
  reverseJournal: (id: string, body: { date: string; reason: string; acknowledge?: string[] }, ctx: RequestOptions) =>
    api<JournalDetail>(`journal-entries/${encodeURIComponent(id)}/reverse`, { ...ctx, method: "POST", body }),
  chart: (archived: boolean, ctx: RequestOptions) =>
    api<{ data: ChartAccount[]; kinds: Record<string, string[]>; chart_start?: "own" | "standard"; can: { manage: boolean; pays_bills?: boolean; banking?: boolean; revalue?: boolean; journals?: boolean } } & ChartRules>("chart", { ...ctx, query: { include_archived: archived ? "1" : undefined } }),
  addAccount: (body: Record<string, unknown>, ctx: RequestOptions) => api<ChartAccount>("accounts", { ...ctx, method: "POST", body }),
  industryTemplates: (ctx: RequestOptions) => api<IndustryTemplates>("chart/industries", ctx),
  standardChart: (ctx: RequestOptions) => api<StandardChart>("chart/standard", ctx),
  addStandardAccounts: (ctx: RequestOptions) => api<{ added: { code: string; name: string }[] }>("chart/standard-accounts", { ...ctx, method: "POST", body: {} }),
  addIndustryAccounts: (industry: string, ctx: RequestOptions) =>
    api<{ industry: string; added: { code: string; name: string }[] }>("chart/industry-accounts", { ...ctx, method: "POST", body: { industry } }),
  changeAccount: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<ChartAccount>(`accounts/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  /** 136: a General asset opened in the chart for money in a bank, wallet or cash box becomes one, with its entries (banking.manage). */
  makeMoneyAccount: (id: string, body: { kind: string; parent_id?: string }, ctx: RequestOptions) =>
    api<BankAccount>(`accounts/${encodeURIComponent(id)}/make-money-account`, { ...ctx, method: "POST", body }),
  /** 137: an account kept in another currency holding none of it: what is left of its value in the company's currency is cleared to exchange gain or loss (accounting.revalue). */
  clearRemainder: (id: string, body: { date?: string }, ctx: RequestOptions) =>
    api<{ entry: { id: string; number: number }; cleared: string; currency: string }>(`accounts/${encodeURIComponent(id)}/clear-remainder`, { ...ctx, method: "POST", body }),
  openingBalances: (ctx: RequestOptions) => api<OpeningBalances>("opening-balances", ctx),
  /** A customer's credit or an advance paid to a supplier at conversion: an open item, not applied (140). */
  enterOpeningCredit: (body: { side: "receivable" | "payable"; contact_id: string; amount: string; currency?: string; fx_rate?: string; memo?: string }, ctx: RequestOptions) =>
    api<{ journal_entry_id: string; number: string | null; amount: string; currency: string; contact: { id: string; name: string } }>("opening-balances/credits", { ...ctx, method: "POST", body }),
  /** What moving a sub-account's balance onto its control account would do; 404 for any other account. */
  moveOffer: (id: string, ctx: RequestOptions) => api<MoveOffer>(`accounts/${encodeURIComponent(id)}/move-to-control`, ctx),
  moveToControl: (id: string, body: { contact_id: string; date?: string; amount?: string; memo?: string }, ctx: RequestOptions) =>
    api<{ moved: Moved }>(`accounts/${encodeURIComponent(id)}/move-to-control`, { ...ctx, method: "POST", body }),
  enterOpeningDocument: (type: "invoice" | "bill", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ id: string; number: string }>(`opening-balances/${type === "bill" ? "bills" : "invoices"}`, { ...ctx, method: "POST", body }),
  /** 168: finished, locked for good; with move_equity_to, Opening balance equity is first moved to zero against that account. */
  lockOpeningBalances: (body: { confirm: true; move_equity_to?: string }, ctx: RequestOptions) =>
    api<OpeningBalances>("opening-balances/lock", { ...ctx, method: "POST", body }),
  /** Entered again, the opening entry is replaced: what that touches (a reconciled bank line, closed books) is confirmed first (150: 409). */
  saveOpeningBalances: (lines: { account_id: string; debit?: string; credit?: string; foreign_debit?: string; foreign_credit?: string; fx_rate?: string }[], ctx: RequestOptions, acknowledge?: AckKind[]) =>
    api<OpeningBalances>("opening-balances", { ...ctx, method: "PUT", body: { lines, ...(acknowledge?.length ? { acknowledge } : {}) } }),
  dimensions: (ctx: RequestOptions) => api<{ data: Dimension[] }>("dimensions", ctx),
  addDimension: (body: { kind: string; code: string; name: string }, ctx: RequestOptions) =>
    api<Dimension>("dimensions", { ...ctx, method: "POST", body }),
  updateDimension: (id: string, body: { name?: string; is_active?: boolean }, ctx: RequestOptions) =>
    api<Dimension>(`dimensions/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  numbering: (ctx: RequestOptions) => api<{ data: Numbering[] }>("numbering", ctx),
  paymentTerms: (ctx: RequestOptions, all = false) => api<{ data: PaymentTerm[] }>(all ? "payment-terms?include_inactive=1" : "payment-terms", ctx),
  createPaymentTerm: (body: Omit<PaymentTerm, "id" | "is_active">, ctx: RequestOptions) => api<PaymentTerm>("payment-terms", { ...ctx, method: "POST", body }),
  updatePaymentTerm: (id: string, body: Omit<PaymentTerm, "id">, ctx: RequestOptions) => api<PaymentTerm>(`payment-terms/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  /** 173: the company's payment methods (every one, switched off too, so old rows read by name). */
  paymentMethods: (ctx: RequestOptions) => api<PaymentMethodList>("payment-methods?include_inactive=1", ctx),
  createPaymentMethod: (body: { name: string; works_like: string }, ctx: RequestOptions) => api<PaymentMethod>("payment-methods", { ...ctx, method: "POST", body }),
  updatePaymentMethod: (id: string, body: { name?: string; active?: boolean }, ctx: RequestOptions) =>
    api<PaymentMethod>(`payment-methods/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  saveNumbering: (body: Omit<Numbering, "next_number" | "include_year">, ctx: RequestOptions) => api<Numbering>("numbering", { ...ctx, method: "PUT", body }),
  /** The assistant: the documents that carry a number, of the kinds the role may open (read only). */
  assistDocuments: (q: { number: string; type?: string }, ctx: RequestOptions) => api<{ data: AssistDocument[]; more: boolean }>("assist/documents", { ...ctx, query: q }),
  /** Ctrl+K: what carries a number, of the kinds the role may open (read only; it does not need the assistant). */
  searchDocuments: (q: { number: string }, ctx: RequestOptions) => api<{ data: FoundRecord[]; more: boolean }>("search/documents", { ...ctx, query: q }),
  /** The assistant: suggestions for a form from the contact's posted documents (read only). */
  assistSuggestions: (q: { form: string; contact_id: string }, ctx: RequestOptions) => api<{ data: AssistSuggestions }>("assist/suggestions", { ...ctx, query: q }),
  /** The assistant: a suggestion used or dismissed, kept for the person (nothing in the books changes). */
  answerSuggestion: (body: { form: string; contact_id: string; part: SuggestionPart; answer: "used" | "dismissed" }, ctx: RequestOptions) =>
    api<{ data: { part: string; answer: string } }>("assist/suggestions/answer", { ...ctx, method: "POST", body }),
  /** The assistant: why a profit and loss row changed (read only). */
  assistExplain: (q: ExplainQuery, ctx: RequestOptions) => api<{ data: AssistExplained }>("assist/explain", { ...ctx, query: { ...q } }),
  /** The assistant: what needs attention, read from the books, each notice only from what the role may view (read only). */
  assistInsights: (ctx: RequestOptions) => api<{ data: Insight[] }>("assist/insights", ctx),
  /** Who to chase first (step 10): overdue customers ranked, each with the next step and its words. */
  assistCollections: (ctx: RequestOptions) => api<Collections>("assist/collections", ctx),
  /** What a saved draft would post if approved now (step 11; read only, nothing is saved). */
  postingPreview: (kind: PreviewedKind, id: string, ctx: RequestOptions) => api<{ data: PostingPreview }>(`${kind}/${encodeURIComponent(id)}/posting-preview`, ctx),
  /** The assistant: a notice put aside for this person for 30 days (nothing in the books changes). */
  dismissInsight: (key: string, ctx: RequestOptions) => api<{ data: { key: string; days: number } }>("assist/insights/dismiss", { ...ctx, method: "POST", body: { key } }),
  /** The assistant: checks before saving (read only; a save is never stopped by them). */
  assistCheck: (form: string, values: CheckValues, ctx: RequestOptions) => api<{ data: CheckFinding[] }>("assist/check", { ...ctx, method: "POST", body: { form, ...values } }),
  /** The assistant: a record just saved from a form it filled in is logged as prepared with it (its kind and id, nothing typed). */
  assistPrepared: (subject_type: string, subject_id: string, ctx: RequestOptions) =>
    api<{ data: { id: string } }>("assist/events", { ...ctx, method: "POST", body: { kind: "prepared", subject_type, subject_id } }),
  /** The assistant: this person switched on the AI built into their browser (counted once; nothing else is sent). */
  assistOnDeviceOn: (ctx: RequestOptions) => api<{ data: { id: string } }>("assist/on-device", { ...ctx, method: "POST" }),
  // 166: a how-to question the guide had no good answer for, with the page it was asked on.
  assistQuestion: (body: { question: string; page: string | null }, ctx: RequestOptions) => api<{ kept: boolean }>("assist/questions", { ...ctx, method: "POST", body }),
  customers: (q: { search?: string; include_archived?: string }, ctx: RequestOptions) =>
    api<{ data: Customer[]; can: { create: boolean; edit: boolean }; agreement?: ListAgreement | null }>("customers", { ...ctx, query: q }),
  customer: (id: string, ctx: RequestOptions) => api<Customer>(`customers/${encodeURIComponent(id)}`, ctx),
  createCustomer: (body: Record<string, unknown>, ctx: RequestOptions) => api<Customer>("customers", { ...ctx, method: "POST", body }),
  updateCustomer: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<Customer>(`customers/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  /** A page of a customer's open invoices; `cursor` (the page before's next_cursor) reads on. */
  openInvoices: (contactId: string, ctx: RequestOptions, cursor?: string) =>
    api<{ data: Invoice[] } & ListCursor>("invoices", { ...ctx, query: { contact_id: contactId, open: "1", ...(cursor ? { cursor } : {}) } }),
  openBills: (contactId: string, ctx: RequestOptions, cursor?: string) =>
    api<{ data: Bill[] } & ListCursor>("bills", { ...ctx, query: { contact_id: contactId, open: "1", ...(cursor ? { cursor } : {}) } }),
  /** 141: what a customer or supplier owes next to the credits they hold, every one of them. */
  customerOpenItems: (id: string, ctx: RequestOptions) => api<PartyOpenItems>(`customers/${encodeURIComponent(id)}/open-items`, ctx),
  supplierOpenItems: (id: string, ctx: RequestOptions) => api<PartyOpenItems>(`suppliers/${encodeURIComponent(id)}/open-items`, ctx),
  /** One credit applied to what the same customer or supplier owes: all of the targets, or none. */
  applyOpenItems: (body: { credit: { type: string; id: string }; targets: { type: string; id: string; amount: string }[]; date?: string }, ctx: RequestOptions) =>
    api<{ applied: { kind: string; id: string | null; target: string; amount: string }[] }>("open-items/apply", { ...ctx, method: "POST", body }),
  /** One settlement undone; both sides are open again. */
  unapplyOpenItem: (body: { kind: string; id: string; date?: string }, ctx: RequestOptions) =>
    api<{ kind: string; id: string; credit: string; target: string; amount: string }>("open-items/unapply", { ...ctx, method: "POST", body }),
  paymentsMade: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: PaymentReceived[] } & ListCursor>("payments-made", { ...ctx, query }),
  /** Module 3: one payment per supplier for the bills given, all or none. */
  requisitions: (ctx: RequestOptions, query: ListQuery = {}) => api<RequisitionList>("purchase-requisitions", { ...ctx, query }),
  requisition: (id: string, ctx: RequestOptions) => api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}`, ctx),
  createRequisition: (body: Record<string, unknown>, ctx: RequestOptions) => api<PurchaseRequisition>("purchase-requisitions", { ...ctx, method: "POST", body }),
  updateRequisition: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  submitRequisition: (id: string, ctx: RequestOptions) => api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}/submit`, { ...ctx, method: "POST", body: {} }),
  requisitionOptions: (ctx: RequestOptions) => api<RequisitionOptions>("purchase-requisitions/options", ctx),
  decideRequisition: (id: string, decision: "approve" | "reject", note: string | null, ctx: RequestOptions) =>
    api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}/${decision}`, { ...ctx, method: "POST", body: { note } }),
  withdrawRequisition: (id: string, ctx: RequestOptions) => api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}/withdraw`, { ...ctx, method: "POST", body: {} }),
  orderRequisition: (id: string, body: { contact_id: string | null; account_id: string | null; prices: (string | null)[] }, ctx: RequestOptions) =>
    api<PurchaseRequisition>(`purchase-requisitions/${encodeURIComponent(id)}/order`, { ...ctx, method: "POST", body }),
  expenseClaims: (ctx: RequestOptions, query: ListQuery = {}) => api<ExpenseClaimList>("expense-claims", { ...ctx, query }),
  expenseClaim: (id: string, ctx: RequestOptions) => api<ExpenseClaim>(`expense-claims/${encodeURIComponent(id)}`, ctx),
  createExpenseClaim: (body: Record<string, unknown>, ctx: RequestOptions) => api<ExpenseClaim>("expense-claims", { ...ctx, method: "POST", body }),
  updateExpenseClaim: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<ExpenseClaim>(`expense-claims/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  submitExpenseClaim: (id: string, ctx: RequestOptions) => api<ExpenseClaim>(`expense-claims/${encodeURIComponent(id)}/submit`, { ...ctx, method: "POST", body: {} }),
  payBatch: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ batch_id: string; payments: { id: string; supplier: string; amount: string; withholding: string; bills: number }[] }>("payments-made/batch", { ...ctx, method: "POST", body }),
  paymentMade: (id: string, ctx: RequestOptions) =>
    api<PaymentReceived & { withholding_certificate: string | null; unallocated: string;
      /** What the tax withheld is on: the price before VAT of what was paid, as goods and services, in the payment's currency. */
      withholding_base?: { base: string; goods: string; services: string } | null; contact?: { id: string; name: string; tax_id?: string | null; payout?: Payout }; can: { reverse: boolean; allocate: boolean; refund: boolean; correct?: boolean } }>(
      `payments-made/${encodeURIComponent(id)}`, ctx),
  /** 147: a posted payment to a supplier edited in place, with a reason; it keeps its entry number. */
  updatePaymentMade: (id: string, body: PaymentEdit, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-made/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  payBills: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<PaymentReceived & { warnings: { type: string; message: string }[] }>("payments-made", { ...ctx, method: "POST", body }),
  reversePaymentMade: (id: string, body: { date: string; reason: string; acknowledge?: string[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-made/${encodeURIComponent(id)}/reverse`, { ...ctx, method: "POST", body }),
  withholdingAdvice: (supplierId: string, ctx: RequestOptions) => api<WithholdingAdvice>(`payments-made/withholding/${encodeURIComponent(supplierId)}`, ctx),
  /** 172: the same for an expense (whoever records expenses may ask), and for what a customer withholds from the company. */
  expenseWithholdingAdvice: (supplierId: string, ctx: RequestOptions) => api<WithholdingAdvice>(`expenses/withholding/${encodeURIComponent(supplierId)}`, ctx),
  receivedWithholdingAdvice: (ctx: RequestOptions) => api<WithholdingAdvice>("payments-received/withholding", ctx),
  /** 180: the same for a bill (whoever records bills may ask) and for an invoice (whoever records invoices). */
  billWithholdingAdvice: (supplierId: string, ctx: RequestOptions) => api<WithholdingAdvice>(`bills/withholding/${encodeURIComponent(supplierId)}`, ctx),
  invoiceWithholdingAdvice: (ctx: RequestOptions) => api<WithholdingAdvice>("invoices/withholding", ctx),
  apAgeing: (asOf: string | undefined, ctx: RequestOptions, periods: { interval?: number; periods?: number } = {}, dims: ReportQuery = {}) =>
    api<ArAgeing>("reports/ap-ageing", { ...ctx, query: { as_of: asOf, ...ageingQuery(periods), ...dims } }),
  supplierStatement: (id: string, q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) =>
    api<Omit<CustomerStatement, "customer"> & { supplier: CustomerStatement["customer"] }>(`suppliers/${encodeURIComponent(id)}/statement`, { ...ctx, query: q }),
  allocatePayment: (id: string, body: { allocations: { invoice_id: string; amount: string }[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-received/${encodeURIComponent(id)}/allocate`, { ...ctx, method: "POST", body }),
  allocatePaymentMade: (id: string, body: { allocations: { bill_id: string; amount: string }[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-made/${encodeURIComponent(id)}/allocate`, { ...ctx, method: "POST", body }),
  refunds: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: (PaymentReceived & { direction: "in" | "out" })[] } & ListCursor>("refunds", { ...ctx, query }),
  refund: (id: string, ctx: RequestOptions) =>
    api<PaymentReceived & { direction: "in" | "out"; refunds_payment_id: string | null; /** 147: the most an edit may make it. */ refundable?: string; can: { reverse: boolean; correct?: boolean } }>(`refunds/${encodeURIComponent(id)}`, ctx),
  /** 147: a posted refund edited in place, with a reason; what it gives back stays. */
  updateRefund: (id: string, body: PaymentEdit, ctx: RequestOptions) =>
    api<PaymentReceived>(`refunds/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  recordRefund: (side: "customer" | "supplier", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<PaymentReceived>(`refunds/${side}`, { ...ctx, method: "POST", body }),
  reverseRefund: (id: string, body: { date: string; reason: string; acknowledge?: string[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`refunds/${encodeURIComponent(id)}/reverse`, { ...ctx, method: "POST", body }),
  paymentsReceived: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: PaymentReceived[] } & ListCursor>("payments-received", { ...ctx, query }),
  paymentReceived: (id: string, ctx: RequestOptions) =>
    api<PaymentReceived & { unallocated: string; can: { allocate: boolean; reverse: boolean; refund: boolean; correct?: boolean } }>(`payments-received/${encodeURIComponent(id)}`, ctx),
  /** 147: a posted payment from a customer edited in place, with a reason; it keeps its entry number. */
  updatePaymentReceived: (id: string, body: PaymentEdit, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-received/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  receivePayment: (body: Record<string, unknown>, ctx: RequestOptions) => api<PaymentReceived>("payments-received", { ...ctx, method: "POST", body }),
  cashCounts: (accountId: string, ctx: RequestOptions) => api<{ data: CashCount[]; can: { count: boolean } }>(`bank-accounts/${encodeURIComponent(accountId)}/cash-counts`, ctx),
  countCash: (accountId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ counted: string; book_balance: string; difference: string; entry: number | null }>(`bank-accounts/${encodeURIComponent(accountId)}/cash-counts`, { ...ctx, method: "POST", body }),
  cheques: (accountId: string, direction: "out" | "in", ctx: RequestOptions) =>
    api<ChequeRegister>(`bank-accounts/${encodeURIComponent(accountId)}/cheques`, { ...ctx, query: { direction } }),
  bounceCheque: (id: string, body: { date: string; fee?: string; reason?: string; acknowledge?: string[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-received/${encodeURIComponent(id)}/bounce`, { ...ctx, method: "POST", body }),
  reversePayment: (id: string, body: { date: string; reason: string; acknowledge?: string[] }, ctx: RequestOptions) =>
    api<PaymentReceived>(`payments-received/${encodeURIComponent(id)}/reverse`, { ...ctx, method: "POST", body }),
  /** A transaction report, narrowed by the Filter bar (lib/reportFilters.ts: every field the report takes). */
  transactionReport: (q: { report: string; from?: string; to?: string; status?: string } & Record<string, string | undefined>, ctx: RequestOptions) =>
    api<TransactionReportData>("reports/transactions", { ...ctx, query: q }),
  arAgeing: (asOf: string | undefined, ctx: RequestOptions, periods: { interval?: number; periods?: number } = {}, dims: ReportQuery = {}) =>
    api<ArAgeing>("reports/ar-ageing", { ...ctx, query: { as_of: asOf, ...ageingQuery(periods), ...dims } }),
  /** Create statements: customers' or suppliers' statements for a period. */
  contactStatements: (side: "customer" | "supplier", q: StatementsQuery, ctx: RequestOptions) =>
    api<ContactStatements>(`${side}-statements`, { ...ctx, query: { ...q } as Record<string, string | undefined> }),
  emailStatements: (body: StatementsQuery & { contact_ids: string[]; note?: string }, ctx: RequestOptions) =>
    api<{ sent: { id: string; name: string; sent_to: string }[]; skipped: { id: string; name: string; reason: "no_email" | "just_sent" }[] }>("customer-statements/email", { ...ctx, method: "POST", body }),
  customerStatement: (id: string, q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) =>
    api<CustomerStatement>(`customers/${encodeURIComponent(id)}/statement`, { ...ctx, query: q }),
  suppliers: (q: { search?: string; include_archived?: string }, ctx: RequestOptions) =>
    api<{ data: Supplier[]; can: { create: boolean; edit: boolean; bill: boolean }; agreement?: ListAgreement | null }>("suppliers", { ...ctx, query: q }),
  supplier: (id: string, ctx: RequestOptions) => api<Supplier>(`suppliers/${encodeURIComponent(id)}`, ctx),
  createSupplier: (body: Record<string, unknown>, ctx: RequestOptions) => api<Supplier>("suppliers", { ...ctx, method: "POST", body }),
  updateSupplier: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<Supplier>(`suppliers/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  bills: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: Bill[] } & ListCursor>("bills", { ...ctx, query }),
  supplierCredits: (ctx: RequestOptions, query: ListQuery = {}) =>
    api<{ data: (Bill & { original?: { id: string; number: string | null } | null })[] } & ListCursor>("supplier-credits", { ...ctx, query }),
  createSupplierCredit: (billId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<BillDetail>(`bills/${encodeURIComponent(billId)}/credits`, { ...ctx, method: "POST", body }),
  /** A draft supplier credit changed (its date, number, reason, lines, goods returned); a posted one is voided instead. */
  updateSupplierCredit: (creditId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<BillDetail>(`supplier-credits/${encodeURIComponent(creditId)}`, { ...ctx, method: "PUT", body }),
  applySupplierCredit: (creditId: string, body: { bill_id: string; amount: string }, ctx: RequestOptions) =>
    api<unknown>(`supplier-credits/${encodeURIComponent(creditId)}/apply`, { ...ctx, method: "POST", body }),
  bill: (id: string, ctx: RequestOptions) => api<BillDetail>(`bills/${encodeURIComponent(id)}`, ctx),
  updateBill: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<BillDetail>(`bills/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  billHistory: (id: string, ctx: RequestOptions) => api<DocumentHistory>(`bills/${encodeURIComponent(id)}/history`, ctx),
  invoiceHistory: (id: string, ctx: RequestOptions) => api<DocumentHistory>(`invoices/${encodeURIComponent(id)}/history`, ctx),
  /** Any transaction's history: `path` is its API collection ("payments-received", "journal-entries"…). */
  recordHistory: (path: string, id: string, ctx: RequestOptions) => api<DocumentHistory>(`${path}/${encodeURIComponent(id)}/history`, ctx),
  createBill: (body: Record<string, unknown>, ctx: RequestOptions) => api<BillDetail>("bills", { ...ctx, method: "POST", body }),
  approveBill: (id: string, ctx: RequestOptions) => api<BillDetail>(`bills/${encodeURIComponent(id)}/approve`, { ...ctx, method: "POST" }),
  submitBill: (id: string, ctx: RequestOptions) => api<BillDetail>(`bills/${encodeURIComponent(id)}/submit`, { ...ctx, method: "POST" }),
  /** Awaiting approval, sent back to draft with the reason (bills.approve). */
  rejectBill: (id: string, reason: string, ctx: RequestOptions) =>
    api<BillDetail>(`bills/${encodeURIComponent(id)}/reject`, { ...ctx, method: "POST", body: { reason } }),
  voidBill: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<BillDetail>(`bills/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  /** 161: a deposit on a confirmed sales order; answers with the order. */
  takeOrderDeposit: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<QuoteDetail>(`sales-orders/${encodeURIComponent(id)}/deposit`, { ...ctx, method: "POST", body }),
  deliverSalesOrder: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<DeliveryNote>(`sales-orders/${encodeURIComponent(id)}/deliver`, { ...ctx, method: "POST", body }),
  deliveryNotes: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: DeliveryNoteSummary[] } & ListCursor>("delivery-notes", { ...ctx, query }),
  deliveryNote: (id: string, ctx: RequestOptions) => api<DeliveryNote>(`delivery-notes/${encodeURIComponent(id)}`, ctx),
  /** The note by email to the customer, attached as printed. to: typed for this email only; else the order's, else the customer's. */
  emailDeliveryNote: (id: string, send: { note?: string; to?: string }, ctx: RequestOptions) =>
    api<{ sent_to: string }>(`delivery-notes/${encodeURIComponent(id)}/email`,
      { ...ctx, method: "POST", body: { ...(send.note ? { note: send.note } : {}), ...(send.to ? { to: send.to } : {}) } }),
  /** 162: who received the goods and when (the company's local date and time, YYYY-MM-DDTHH:MM), and a note. */
  receiveDeliveryNote: (id: string, body: { received_by: string; received_at: string; received_note?: string }, ctx: RequestOptions) =>
    api<DeliveryNote>(`delivery-notes/${encodeURIComponent(id)}/received`, { ...ctx, method: "POST", body }),
  voidDeliveryNote: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<DeliveryNote>(`delivery-notes/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body }),
  uninvoicedGoods: (ctx: RequestOptions) => api<UninvoicedGoods>("delivery-notes/uninvoiced", ctx),
  salesReceipts: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: SalesReceipt[] } & ListCursor>("sales-receipts", { ...ctx, query }),
  salesReceipt: (id: string, ctx: RequestOptions) => api<SalesReceipt>(`sales-receipts/${encodeURIComponent(id)}`, ctx),
  createSalesReceipt: (body: Record<string, unknown>, ctx: RequestOptions) => api<SalesReceipt>("sales-receipts", { ...ctx, method: "POST", body }),
  /** A draft cash sale changed, and posted too with intent=post (E1). */
  updateSalesReceipt: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<SalesReceipt>(`sales-receipts/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  postSalesReceipt: (id: string, ctx: RequestOptions) => api<SalesReceipt>(`sales-receipts/${encodeURIComponent(id)}/post`, { ...ctx, method: "POST" }),
  voidSalesReceipt: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<SalesReceipt>(`sales-receipts/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  expenses: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: Expense[] } & ListCursor>("expenses", { ...ctx, query }),
  expense: (id: string, ctx: RequestOptions) => api<Expense>(`expenses/${encodeURIComponent(id)}`, ctx),
  createExpense: (body: Record<string, unknown>, ctx: RequestOptions) => api<Expense>("expenses", { ...ctx, method: "POST", body }),
  /** A draft expense changed, and posted too with intent=post (E1); a posted one edited in place, with a reason. */
  updateExpense: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<Expense>(`expenses/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  postExpense: (id: string, ctx: RequestOptions) => api<Expense>(`expenses/${encodeURIComponent(id)}/post`, { ...ctx, method: "POST" }),
  /** Whether a supplier's bill number is free for that supplier, and the one to use when it is not ("1234-2"; 118). */
  checkBillReference: (q: { contact_id: string; reference: string; bill_id?: string }, ctx: RequestOptions) =>
    api<BillReferenceCheck>("bills/reference-check", { ...ctx, query: q }),
  /** The number a document of this kind dated so would take, and whether a number typed is free (read only). */
  checkDocumentNumber: (q: { type: string; date?: string; number?: string; except?: string }, ctx: RequestOptions) =>
    api<NumberCheck>("numbering/check", { ...ctx, query: q }),
  /** Whether the other party's own number (a receipt, a slip, a supplier's credit note) is already on another of theirs: a warning only. */
  checkTheirNumber: (q: { type: string; contact_id: string; reference: string; except?: string }, ctx: RequestOptions) =>
    api<TheirNumberCheck>("numbering/reference-check", { ...ctx, query: q }),
  /** Another number for a posted invoice, credit note, bill or supplier credit (117); a bill's is the supplier's number. */
  renumberDocument: (id: string, body: { number: string; reason: string }, ctx: RequestOptions) =>
    api<{ id: string; type: string; number: string; reference: string | null }>(`documents/${encodeURIComponent(id)}/number`, { ...ctx, method: "POST", body }),
  /** 181: the certificate number of the tax withheld on a posted invoice, bill, expense or cash sale, entered once it is known (null takes it away). */
  setWithholdingCertificate: (id: string, body: { certificate: string | null; reason?: string }, ctx: RequestOptions) =>
    api<{ id: string; type: string; withholding_certificate: string | null }>(`documents/${encodeURIComponent(id)}/withholding-certificate`, { ...ctx, method: "POST", body }),
  voidExpense: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<Expense>(`expenses/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  items: (q: { search?: string; include_archived?: string; type?: string }, ctx: RequestOptions) =>
    api<{ data: Item[]; can: { edit: boolean; adjust: boolean } }>("items", { ...ctx, query: q }),
  item: (id: string, ctx: RequestOptions) => api<Item>(`items/${encodeURIComponent(id)}`, ctx),
  createItem: (body: Record<string, unknown>, ctx: RequestOptions) => api<Item>("items", { ...ctx, method: "POST", body }),
  updateItem: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<Item>(`items/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  setBinLocation: (id: string, body: { warehouse_id: string; bin: string | null }, ctx: RequestOptions) =>
    api<Item>(`items/${encodeURIComponent(id)}/locations`, { ...ctx, method: "PUT", body }),
  makeVariants: (id: string, options: { name: string; values: string[] }[], ctx: RequestOptions) =>
    api<{ made: { id: string; name: string; variant_label: string }[] }>(`items/${encodeURIComponent(id)}/variants`, { ...ctx, method: "POST", body: { options } }),
  itemAssembly: (id: string, ctx: RequestOptions) => api<ItemAssembly>(`items/${encodeURIComponent(id)}/assembly`, ctx),
  setAssemblyParts: (id: string, parts: { item_id: string; quantity: string }[], ctx: RequestOptions) =>
    api<{ parts: ItemAssembly["parts"] }>(`items/${encodeURIComponent(id)}/assembly`, { ...ctx, method: "PUT", body: { parts } }),
  buildAssembly: (id: string, body: { warehouse_id: string; quantity: string; built_on: string; reference: string | null }, ctx: RequestOptions) =>
    api<{ id: string; value: string }>(`items/${encodeURIComponent(id)}/builds`, { ...ctx, method: "POST", body }),
  setItemComponents: (id: string, components: { item_id: string; quantity: string }[], ctx: RequestOptions) =>
    api<Item>(`items/${encodeURIComponent(id)}/components`, { ...ctx, method: "PUT", body: { components } }),
  addItemUnit: (id: string, body: { name: string; factor: string; barcode?: string | null }, ctx: RequestOptions) =>
    api<Item>(`items/${encodeURIComponent(id)}/units`, { ...ctx, method: "POST", body }),
  archiveItemUnit: (id: string, unitId: string, ctx: RequestOptions) =>
    api<Item>(`items/${encodeURIComponent(id)}/units/${encodeURIComponent(unitId)}/archive`, { ...ctx, method: "POST", body: {} }),
  warehouses: (ctx: RequestOptions) => api<{ data: Warehouse[] }>("warehouses", ctx),
  people: (ctx: RequestOptions) => api<{ data: { id: string; name: string }[] }>("people", ctx),
  members: (ctx: RequestOptions) => api<{ data: Member[]; roles: string[]; grantable: Grantable[]; balance_roles?: { choices: string[]; chosen: string[] } }>("members", ctx),
  /** 160: tick or untick one person to see an account's balance when choosing it. */
  setMemberBalances: (id: string, sees: boolean, ctx: RequestOptions) =>
    api<Member>(`members/${encodeURIComponent(id)}/balances`, { ...ctx, method: "PUT", body: { sees_balances: sees } }),
  inviteMember: (body: { email: string; name?: string; role: string; permissions?: string[] }, ctx: RequestOptions) =>
    api<Member>("members/invitations", { ...ctx, method: "POST", body }),
  changeMember: (id: string, action: "role" | "resend" | "deactivate" | "reactivate", role: string | undefined, ctx: RequestOptions, permissions?: string[]) =>
    action === "role"
      ? api<Member>(`members/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body: { role, ...(role === "custom" ? { permissions } : {}) } })
      : api<Member>(`members/${encodeURIComponent(id)}/${action}`, { ...ctx, method: "POST", body: {} }),
  createWarehouse: (name: string, ctx: RequestOptions) => api<Warehouse>("warehouses", { ...ctx, method: "POST", body: { name } }),
  /** Renames a warehouse, or archives or restores it. */
  updateWarehouse: (id: string, body: { name?: string; is_active?: boolean; is_default?: true }, ctx: RequestOptions) =>
    api<Warehouse>(`warehouses/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  stock: (ctx: RequestOptions) => api<StockOnHand>("stock", ctx),
  /** What a form shows beside its lines: each product's quantity on hand in the warehouse, in the others, and reserved. */
  stockOnHand: (warehouseId: string, itemIds: string[], ctx: RequestOptions) =>
    api<{ warehouse: { id: string; name: string } | null; data: Record<string, OnHand> }>(`stock/on-hand?${new URLSearchParams([["warehouse_id", warehouseId], ...itemIds.map((id) => ["item_ids[]", id])])}`, ctx),
  importRows: (kind: string, csv: string, check: boolean, ctx: RequestOptions, extra: { date_format?: string; add_contacts?: boolean } = {}) =>
    api<ImportResult>(`imports/${encodeURIComponent(kind)}`, { ...ctx, method: "POST", body: { csv, check, ...extra } }),
  /** Step 11: the fields an import reads and the headings it knows them by, for "Match your columns". */
  importColumns: (kind: string, ctx: RequestOptions) =>
    api<{ fields: ImportField[]; columns: Record<string, string>; date_format: string; calendar: string }>(`imports/${encodeURIComponent(kind)}/columns`, ctx),
  countStock: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ counted: number; differences: { item: string; books: string; counted: string; difference: string; value: string }[]; net: string }>("stock/counts", { ...ctx, method: "POST", body }),
  issueStock: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ move_id: string; amount: string; unit_cost: string; journal_entry_id: string | null }>("stock/issues", { ...ctx, method: "POST", body }),
  adjustStock: (body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ move_id: string; amount: string; unit_cost: string }>("stock/adjustments", { ...ctx, method: "POST", body }),
  binCard: (q: { item_id: string; warehouse_id: string; from: string; to: string }, ctx: RequestOptions) => api<BinCard>("reports/bin-card", { ...ctx, query: q }),
  transferStock: (body: Record<string, unknown>, ctx: RequestOptions) => api<{ value: string }>("stock/transfers", { ...ctx, method: "POST", body }),
  stockBatches: (q: { within_days?: number }, ctx: RequestOptions) =>
    api<{ data: { item_id: string; item_name: string; sku: string | null; unit: string; batch_id: string; number: string; expires_on: string | null;
      warehouse_id: string; warehouse: string; quantity: string; expired: boolean }[]; today: string }>("stock/batches", { ...ctx, query: q.within_days === undefined ? {} : { within_days: String(q.within_days) } }),
  reorder: (ctx: RequestOptions) =>
    api<{ data: { item: { id: string; sku: string | null; name: string; unit: string; reorder_point: string; max_level: string | null; purchase_price: string | null };
      supplier: { id: string; name: string | null } | null; on_hand: string; on_order: string; reserved: string; position: string; suggested: string }[] }>("stock/reorder", ctx),
  orderLowStock: (body: { warehouse_id: string; lines: { item_id: string; quantity: string }[] }, ctx: RequestOptions) =>
    api<{ data: { id: string; contact_id: string; lines: number; total: string }[] }>("stock/reorder/purchase-orders", { ...ctx, method: "POST", body }),
  stockMovement: (q: { from?: string; to?: string; warehouse_id?: string } & ReportQuery, ctx: RequestOptions) => api<StockMovement>("reports/stock-movement", { ...ctx, query: q }),
  stockAgeing: (q: { as_of?: string; warehouse_id?: string } & ReportQuery, ctx: RequestOptions) => api<StockAgeing>("reports/stock-ageing", { ...ctx, query: q }),
  inventoryValuation: (asOf: string | undefined, ctx: RequestOptions, filters: ReportQuery = {}) =>
    api<{ as_of: string; rows: { item_id: string; name: string; sku: string | null; unit: string; warehouse_id?: string; warehouse: string; quantity: string; value: string }[]; stock_value: string; inventory_account: string;
      /** None when the Filter narrows the stock (an item or a warehouse is not the inventory account's whole). */
      difference: string | null; filtered?: boolean }>(
      "reports/inventory-valuation", { ...ctx, query: { as_of: asOf, ...filters } }),
  bankPaymentFile: (q: { date?: string; account_id?: string; method: string; download?: boolean }, ctx: RequestOptions) =>
    api<BankPaymentFile>("payments-made/bank-file", { ...ctx, query: { method: q.method, ...(q.date ? { date: q.date } : {}), ...(q.account_id ? { account_id: q.account_id } : {}),
      ...(q.download ? { download: "1" } : {}) } }),
  bankAccounts: (ctx: RequestOptions) => api<{ data: BankAccount[]; next_codes?: Record<string, string | null>;
    /** Every currency an account may be kept in; one not on yet is turned on as the account opens (can.turn_on_currencies). */
    currency_codes?: string[];
    can: { manage: boolean; transfer: boolean; deposit: boolean; turn_on_currencies?: boolean } }>("bank-accounts", ctx),
  bankAccount: (id: string, ctx: RequestOptions) => api<BankAccount>(`bank-accounts/${encodeURIComponent(id)}`, ctx),
  createBankAccount: (body: Record<string, unknown>, ctx: RequestOptions) => api<BankAccount>("bank-accounts", { ...ctx, method: "POST", body }),
  updateBankAccount: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<BankAccount>(`bank-accounts/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  bankRegister: (id: string, q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) => api<BankRegister>(`bank-accounts/${encodeURIComponent(id)}/register`, { ...ctx, query: q }),
  transferMoney: (body: Record<string, unknown>, ctx: RequestOptions) => api<TransferDetail>("banking/transfers", { ...ctx, method: "POST", body }),
  /** 148: transfers as records: the list (50 a page), one with its versions, an edit in place and a void. */
  transfers: (query: { from?: string; to?: string; account_id?: string; status?: string; search?: string; page?: string }, ctx: RequestOptions) =>
    api<{ data: TransferRow[]; page: number; more: boolean; can: { create: boolean } }>("banking/transfers", { ...ctx, query }),
  transfer: (id: string, ctx: RequestOptions) => api<TransferDetail>(`banking/transfers/${encodeURIComponent(id)}`, ctx),
  updateTransfer: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<TransferDetail>(`banking/transfers/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  voidTransfer: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<TransferDetail>(`banking/transfers/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  statementLines: (id: string, status: string, ctx: RequestOptions) =>
    api<StatementLines>(`bank-accounts/${encodeURIComponent(id)}/statement-lines`, { ...ctx, query: { status } }),
  reconciliations: (accountId: string, ctx: RequestOptions) => api<Reconciliations>(`bank-accounts/${encodeURIComponent(accountId)}/reconciliations`, ctx),
  startReconciliation: (accountId: string, body: { statement_date: string; ending_balance: string }, ctx: RequestOptions) =>
    api<Reconciliation>(`bank-accounts/${encodeURIComponent(accountId)}/reconciliations`, { ...ctx, method: "POST", body }),
  allReconciliations: (query: { bank_account_id?: string; status?: string; from?: string; to?: string; page?: string }, ctx: RequestOptions) =>
    api<ReconciliationList>("reconciliations", { ...ctx, query }),
  reconciliation: (id: string, ctx: RequestOptions) => api<Reconciliation>(`reconciliations/${encodeURIComponent(id)}`, ctx),
  reconciliationChanges: (query: { bank_account_id?: string; kind?: string; from?: string; to?: string; page?: string }, ctx: RequestOptions) =>
    api<ReconciliationChangeList>("reconciliation-changes", { ...ctx, query }),
  saveReconciliation: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<Reconciliation>(`reconciliations/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  completeReconciliation: (id: string, ctx: RequestOptions) => api<Reconciliation>(`reconciliations/${encodeURIComponent(id)}/complete`, { ...ctx, method: "POST" }),
  undoReconciliation: (id: string, reason: string, ctx: RequestOptions) =>
    api<Reconciliation>(`reconciliations/${encodeURIComponent(id)}/undo`, { ...ctx, method: "POST", body: { reason } }),
  discardReconciliation: (id: string, reason: string, ctx: RequestOptions) =>
    api<{ discarded: boolean }>(`reconciliations/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE", body: { reason } }),
  importStatement: (id: string, body: { csv: string; file_name?: string }, ctx: RequestOptions) =>
    api<{ imported: number; skipped: number; from: string; to: string }>(`bank-accounts/${encodeURIComponent(id)}/statements`, { ...ctx, method: "POST", body }),
  repeatInvoice: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ id: string }>(`invoices/${encodeURIComponent(id)}/repeat`, { ...ctx, method: "POST", body }),
  recurringInvoices: (ctx: RequestOptions) => api<{ data: RecurringInvoice[]; can: { manage: boolean } }>("recurring-invoices", ctx),
  recurringInvoiceStep: (id: string, step: "pause" | "resume" | "make-due", ctx: RequestOptions) =>
    api<{ made?: string[]; error?: string | null; next_on: string }>(`recurring-invoices/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body: {} }),
  bankRules: (ctx: RequestOptions) => api<{ data: BankRule[]; can: { manage: boolean } }>("bank-rules", ctx),
  createBankRule: (body: Record<string, unknown>, ctx: RequestOptions) => api<BankRule>("bank-rules", { ...ctx, method: "POST", body }),
  updateBankRule: (id: string, body: Record<string, unknown>, ctx: RequestOptions) => api<BankRule>(`bank-rules/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  deleteBankRule: (id: string, ctx: RequestOptions) => api<{ deleted: boolean }>(`bank-rules/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  applyBankRules: (accountId: string, ctx: RequestOptions) =>
    api<{ categorised: number; skipped: { line_id: string; rule: string; reason: string }[] }>(`bank-accounts/${encodeURIComponent(accountId)}/apply-rules`, { ...ctx, method: "POST", body: {} }),
  reviewStatementLine: (id: string, step: "match" | "categorise" | "split" | "exclude" | "undo", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<StatementLine>(`statement-lines/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body }),
  bankDeposits: (query: { from?: string; to?: string; bank_account_id?: string; status?: string; search?: string }, ctx: RequestOptions) =>
    api<{ data: BankDepositRow[]; waiting: { count: number; total: string }; base_currency?: string; can: { create: boolean } }>("bank-deposits", { ...ctx, query }),
  bankDepositOptions: (depositId: string | undefined, ctx: RequestOptions) =>
    api<BankDepositOptions>("bank-deposits/options", { ...ctx, query: depositId ? { deposit_id: depositId } : {} }),
  bankDeposit: (id: string, ctx: RequestOptions) => api<BankDepositDetail>(`bank-deposits/${encodeURIComponent(id)}`, ctx),
  makeDeposit: (body: Record<string, unknown>, ctx: RequestOptions) => api<BankDepositDetail>("bank-deposits", { ...ctx, method: "POST", body }),
  editDeposit: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<BankDepositDetail>(`bank-deposits/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  voidDeposit: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<BankDepositDetail>(`bank-deposits/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  /** 138 (E2): drafts of journals, deposits, payments, refunds and transfers; of one kind when given. */
  transactionDrafts: (kind: DraftKind | undefined, ctx: RequestOptions) =>
    api<{ data: TransactionDraft[] }>("transaction-drafts", { ...ctx, query: kind ? { kind } : {} }),
  transactionDraft: (id: string, ctx: RequestOptions) => api<TransactionDraftDetail>(`transaction-drafts/${encodeURIComponent(id)}`, ctx),
  /** A new draft (with its kind), or one saved again (with the lock_version it was read at). */
  saveTransactionDraft: (id: string | null, body: { kind?: DraftKind; payload: Record<string, unknown>; lock_version?: number }, ctx: RequestOptions) =>
    api<TransactionDraftDetail>(id ? `transaction-drafts/${encodeURIComponent(id)}` : "transaction-drafts", { ...ctx, method: id ? "PUT" : "POST", body }),
  /** Posted through its form's endpoint and removed; with payload (the reopened form as it stands), saved first. */
  postTransactionDraft: (id: string, body: { payload?: Record<string, unknown>; lock_version?: number }, ctx: RequestOptions) =>
    api<PostedDraft>(`transaction-drafts/${encodeURIComponent(id)}/post`, { ...ctx, method: "POST", body }),
  discardTransactionDraft: (id: string, ctx: RequestOptions) =>
    api<{ removed: boolean }>(`transaction-drafts/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  invoices: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: Invoice[] } & ListCursor>("invoices", { ...ctx, query }),
  invoice: (id: string, ctx: RequestOptions) => api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}`, ctx),
  createInvoice: (body: Record<string, unknown>, ctx: RequestOptions) => api<InvoiceDetail>("invoices", { ...ctx, method: "POST", body }),
  leases: (ctx: RequestOptions) => api<LeaseRegister>("leases", ctx),
  lease: (id: string, ctx: RequestOptions) => api<LeaseDetail>(`leases/${encodeURIComponent(id)}`, ctx),
  addLease: (body: Record<string, unknown>, ctx: RequestOptions) => api<LeaseDetail>("leases", { ...ctx, method: "POST", body }),
  payLease: (id: string, body: { date: string; bank_account_id: string }, ctx: RequestOptions) =>
    api<LeaseDetail>(`leases/${encodeURIComponent(id)}/payments`, { ...ctx, method: "POST", body }),
  endLease: (id: string, ctx: RequestOptions) => api<LeaseDetail>(`leases/${encodeURIComponent(id)}/end`, { ...ctx, method: "POST", body: {} }),
  tags: (ctx: RequestOptions) => api<{ data: Tag[]; can: { manage: boolean } }>("tags", ctx),
  bins: (ctx: RequestOptions) => api<{ data: Bin[]; can: { manage: boolean } }>("bins", ctx),
  addBin: (body: { warehouse_id: string; code: string; name: string | null }, ctx: RequestOptions) => api<Bin>("bins", { ...ctx, method: "POST", body }),
  changeBin: (id: string, body: { code?: string; name?: string | null; is_active?: boolean }, ctx: RequestOptions) =>
    api<Bin>(`bins/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  setBinItems: (id: string, itemIds: string[], ctx: RequestOptions) => api<Bin>(`bins/${encodeURIComponent(id)}/items`, { ...ctx, method: "PUT", body: { item_ids: itemIds } }),
  addTag: (name: string, ctx: RequestOptions) => api<Tag>("tags", { ...ctx, method: "POST", body: { name } }),
  changeTag: (id: string, body: { name?: string; is_active?: boolean }, ctx: RequestOptions) => api<Tag>(`tags/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  transactionTags: (kind: TagKind, id: string, ctx: RequestOptions) => api<TransactionTags>(`${tagPath(kind)}/${encodeURIComponent(id)}/tags`, ctx),
  setTransactionTags: (kind: TagKind, id: string, tagIds: string[], ctx: RequestOptions) =>
    api<TransactionTags>(`${tagPath(kind)}/${encodeURIComponent(id)}/tags`, { ...ctx, method: "PUT", body: { tag_ids: tagIds } }),
  tagReport: (from: string, to: string, ctx: RequestOptions, filters: ReportQuery = {}) => api<TagReport>("reports/by-tag", { ...ctx, query: { from, to, ...filters } }),
  attachments: (kind: AttachmentKind, id: string, ctx: RequestOptions) =>
    api<{ data: Attachment[]; can: { add: boolean } }>(`${attachmentPath(kind)}/${encodeURIComponent(id)}/attachments`, ctx),
  removeLogo: (ctx: RequestOptions) => api<{ logo: boolean }>("company/logo/remove", { ...ctx, method: "POST", body: {} }),
  removeAttachment: (id: string, ctx: RequestOptions) => api<unknown>(`attachments/${encodeURIComponent(id)}/remove`, { ...ctx, method: "POST", body: {} }),
  scheduledPayments: (q: { status?: string; contact_id?: string }, ctx: RequestOptions) => api<ScheduledPayments>("scheduled-payments", { ...ctx, query: q }),
  scheduledPayment: (id: string, ctx: RequestOptions) => api<ScheduledPaymentDetail>(`scheduled-payments/${encodeURIComponent(id)}`, ctx),
  schedulePayment: (body: Record<string, unknown>, ctx: RequestOptions) => api<ScheduledPaymentDetail>("scheduled-payments", { ...ctx, method: "POST", body }),
  updateScheduledPayment: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<ScheduledPaymentDetail>(`scheduled-payments/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  confirmScheduledPayment: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<ScheduledPaymentDetail & { payment_id: string }>(`scheduled-payments/${encodeURIComponent(id)}/confirm`, { ...ctx, method: "POST", body }),
  cancelScheduledPayment: (id: string, reason: string, ctx: RequestOptions) =>
    api<ScheduledPaymentDetail>(`scheduled-payments/${encodeURIComponent(id)}/cancel`, { ...ctx, method: "POST", body: { reason } }),
  postDatedCheques: (ctx: RequestOptions) => api<PostDatedCheques>("post-dated-cheques", ctx),
  recordPostDatedCheque: (body: Record<string, unknown>, ctx: RequestOptions) => api<{ id: string }>("post-dated-cheques", { ...ctx, method: "POST", body }),
  presentPostDatedCheque: (id: string, allocations: { document_id: string; amount: string }[], ctx: RequestOptions, money: { fx_rate?: string; account_amount?: string } = {}) =>
    api<{ payment_id: string }>(`post-dated-cheques/${encodeURIComponent(id)}/present`, { ...ctx, method: "POST", body: { allocations, ...money } }),
  cancelPostDatedCheque: (id: string, reason: string, ctx: RequestOptions) =>
    api<unknown>(`post-dated-cheques/${encodeURIComponent(id)}/cancel`, { ...ctx, method: "POST", body: { reason } }),
  landedCosts: (billId: string, ctx: RequestOptions) => api<LandedCosts>(`bills/${encodeURIComponent(billId)}/landed-costs`, ctx),
  applyLandedCost: (billId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ amount: string; inventory: string; cost_of_sales: string }>(`bills/${encodeURIComponent(billId)}/landed-costs`, { ...ctx, method: "POST", body }),
  quotes: (kind: QuoteKind, ctx: RequestOptions, query: ListQuery = {}) => api<{ data: QuoteSummary[] } & ListCursor>(quotePath(kind), { ...ctx, query }),
  quote: (kind: QuoteKind, id: string, ctx: RequestOptions) => api<QuoteDetail>(`${quotePath(kind)}/${encodeURIComponent(id)}`, ctx),
  createQuote: (kind: QuoteKind, body: Record<string, unknown>, ctx: RequestOptions) => api<QuoteDetail>(quotePath(kind), { ...ctx, method: "POST", body }),
  updateQuote: (kind: QuoteKind, id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<QuoteDetail>(`${quotePath(kind)}/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  quoteStep: (kind: QuoteKind, id: string, step: "send" | "accept" | "decline" | "extend" | "cancel" | "close", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<QuoteDetail>(`${quotePath(kind)}/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body }),
  /** to: the addresses typed when sending, for this email only; without it the document's own, else the customer's. */
  emailQuote: (kind: QuoteKind, id: string, send: { note?: string; to?: string }, ctx: RequestOptions) =>
    api<{ sent_to: string; status: QuoteStatus; number: string | null }>(`${quotePath(kind)}/${encodeURIComponent(id)}/email`,
      { ...ctx, method: "POST", body: { ...(send.note ? { note: send.note } : {}), ...(send.to ? { to: send.to } : {}) } }),
  convertQuote: (kind: QuoteKind, id: string, to: "invoice" | "sales_order", number: string | undefined, ctx: RequestOptions,
    lines?: { line_id: string; quantity: string }[]) =>
    api<{ id: string; type: "invoice" | "sales_order"; number: string | null; status: string }>(`${quotePath(kind)}/${encodeURIComponent(id)}/convert`,
      { ...ctx, method: "POST", body: { to, ...(number ? { number } : {}), ...(lines ? { lines } : {}) } }),
  backOrders: (ctx: RequestOptions) => api<BackOrders>("sales-orders/back-orders", ctx),
  purchaseOrders: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: PurchaseOrderSummary[] } & ListCursor>("purchase-orders", { ...ctx, query }),
  purchaseOrder: (id: string, ctx: RequestOptions) => api<PurchaseOrderDetail>(`purchase-orders/${encodeURIComponent(id)}`, ctx),
  /** The order by email to the supplier, attached as printed; a draft is issued first. to: typed for this email only. */
  emailPurchaseOrder: (id: string, send: { note?: string; to?: string }, ctx: RequestOptions) =>
    api<{ sent_to: string; status: PurchaseOrderStatus; number: string | null }>(`purchase-orders/${encodeURIComponent(id)}/email`,
      { ...ctx, method: "POST", body: { ...(send.note ? { note: send.note } : {}), ...(send.to ? { to: send.to } : {}) } }),
  createPurchaseOrder: (body: Record<string, unknown>, ctx: RequestOptions) => api<PurchaseOrderDetail>("purchase-orders", { ...ctx, method: "POST", body }),
  updatePurchaseOrder: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<PurchaseOrderDetail>(`purchase-orders/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  purchaseOrderStep: (id: string, step: "issue" | "cancel" | "close", body: Record<string, unknown>, ctx: RequestOptions) =>
    api<PurchaseOrderDetail>(`purchase-orders/${encodeURIComponent(id)}/${step}`, { ...ctx, method: "POST", body }),
  billPurchaseOrder: (id: string, lines: { line_id: string; quantity: string }[] | undefined, ctx: RequestOptions) =>
    api<{ id: string; type: "bill"; number: string | null; status: string }>(`purchase-orders/${encodeURIComponent(id)}/bill`,
      { ...ctx, method: "POST", body: lines ? { lines } : {} }),
  openPurchaseOrders: (ctx: RequestOptions) => api<BackOrders>("purchase-orders/open", ctx),
  receivePurchaseOrder: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<GoodsReceipt>(`purchase-orders/${encodeURIComponent(id)}/receive`, { ...ctx, method: "POST", body }),
  goodsReceipts: (ctx: RequestOptions, query: ListQuery = {}) => api<{ data: GoodsReceiptSummary[] } & ListCursor>("goods-receipts", { ...ctx, query }),
  goodsReceipt: (id: string, ctx: RequestOptions) => api<GoodsReceipt>(`goods-receipts/${encodeURIComponent(id)}`, ctx),
  voidGoodsReceipt: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<GoodsReceipt>(`goods-receipts/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body }),
  unbilledGoods: (ctx: RequestOptions) => api<UnbilledGoods>("goods-receipts/unbilled", ctx),
  updateInvoice: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  approveInvoice: (id: string, ctx: RequestOptions) => api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/approve`, { ...ctx, method: "POST" }),
  /** Awaiting approval, sent back to draft with the reason (invoices.approve). */
  rejectInvoice: (id: string, reason: string, ctx: RequestOptions) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/reject`, { ...ctx, method: "POST", body: { reason } }),
  submitInvoice: (id: string, ctx: RequestOptions) => api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/submit`, { ...ctx, method: "POST" }),
  voidInvoice: (id: string, reason: string, ctx: RequestOptions, confirmed: { acknowledge?: string[] } = {}) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/void`, { ...ctx, method: "POST", body: { reason, ...confirmed } }),
  createCashSaleCreditNote: (receiptId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ id: string; number: string | null }>(`sales-receipts/${encodeURIComponent(receiptId)}/credit-notes`, { ...ctx, method: "POST", body }),
  createCreditNote: (invoiceId: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ id: string; number: string | null }>(`invoices/${encodeURIComponent(invoiceId)}/credit-notes`, { ...ctx, method: "POST", body }),
  creditNotes: (ctx: RequestOptions, query: ListQuery = {}) =>
    api<{ data: (Invoice & { original?: { id: string; number: string | null } | null })[] } & ListCursor>("credit-notes", { ...ctx, query }),
  holdRetention: (id: string, body: { amount?: string; percent?: string; held_on: string }, ctx: RequestOptions) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/retention`, { ...ctx, method: "POST", body }),
  batchInvoice: (id: string, body: { contact_ids: string[]; issue_date: string; post: boolean }, ctx: RequestOptions) =>
    api<{ data: { id: string; number: string | null; status: string; contact: string; total: string }[] }>(`invoices/${encodeURIComponent(id)}/batch`, { ...ctx, method: "POST", body }),
  priceLists: (ctx: RequestOptions) => api<{ data: PriceList[]; can: { manage: boolean } }>("price-lists", ctx),
  priceList: (id: string, ctx: RequestOptions) => api<PriceListDetail>(`price-lists/${encodeURIComponent(id)}`, ctx),
  priceListPrices: (ctx: RequestOptions) => api<{ data: { id: string; currency: string; prices: Record<string, string> }[] }>("price-lists/prices", ctx),
  createPriceList: (body: { name: string; currency?: string; notes: string | null }, ctx: RequestOptions) =>
    api<PriceListDetail>("price-lists", { ...ctx, method: "POST", body }),
  updatePriceList: (id: string, body: { name?: string; currency?: string; notes?: string | null; is_active?: boolean }, ctx: RequestOptions) =>
    api<PriceListDetail>(`price-lists/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  setPriceListPrices: (id: string, prices: { item_id: string; unit_price: string }[], ctx: RequestOptions) =>
    api<PriceListDetail>(`price-lists/${encodeURIComponent(id)}/prices`, { ...ctx, method: "PUT", body: { prices } }),
  lateInterest: (id: string, ctx: RequestOptions) => api<LateInterestPreview>(`invoices/${encodeURIComponent(id)}/interest`, ctx),
  chargeInterest: (id: string, body: { through: string }, ctx: RequestOptions) =>
    api<{ id: string; number: string | null }>(`invoices/${encodeURIComponent(id)}/interest`, { ...ctx, method: "POST", body }),
  writeOffs: (id: string, ctx: RequestOptions) => api<InvoiceWriteOffs>(`invoices/${encodeURIComponent(id)}/write-offs`, ctx),
  writeOff: (id: string, body: { amount?: string; date: string; reason: string }, ctx: RequestOptions) =>
    api<InvoiceWriteOff>(`invoices/${encodeURIComponent(id)}/write-offs`, { ...ctx, method: "POST", body }),
  reverseWriteOff: (id: string, body: { date: string; reason?: string }, ctx: RequestOptions) =>
    api<InvoiceWriteOff>(`invoices/${encodeURIComponent(id)}/write-offs/reverse`, { ...ctx, method: "POST", body }),
  releaseRetention: (id: string, releasedOn: string, ctx: RequestOptions) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/retention/release`, { ...ctx, method: "POST", body: { released_on: releasedOn } }),
  emailInvoice: (id: string, send: { note?: string; to?: string }, ctx: RequestOptions) =>
    api<{ sent_to: string }>(`invoices/${encodeURIComponent(id)}/email`,
      { ...ctx, method: "POST", body: { ...(send.note ? { note: send.note } : {}), ...(send.to ? { to: send.to } : {}) } }),
  /** stage: the assistant's wording (friendly, firm or final), accepted only while the assistant is offered. */
  remindInvoice: (id: string, ctx: RequestOptions, stage?: ReminderStage) =>
    api<InvoiceDetail>(`invoices/${encodeURIComponent(id)}/remind`, { ...ctx, method: "POST", body: stage ? { stage } : {} }),
  applyCredit: (creditNoteId: string, body: { invoice_id: string; amount: string }, ctx: RequestOptions) =>
    api<unknown>(`credit-notes/${encodeURIComponent(creditNoteId)}/apply`, { ...ctx, method: "POST", body }),
  taxRates: (ctx: RequestOptions) => api<{ data: TaxRate[]; can?: { manage: boolean; reverse_charge?: boolean } }>("tax-rates", ctx),
  /** A new tax rate, or a new version of one from another day (tax.manage). */
  createTaxRate: (body: { code: string; name: string; kind: TaxRate["kind"]; rate: string; effective_from: string; reverse_charge?: boolean }, ctx: RequestOptions) =>
    api<TaxRate>("tax-rates", { ...ctx, method: "POST", body }),
  revaluations: (ctx: RequestOptions) => api<{ data: RevaluationRun[]; can: { revalue: boolean } }>("revaluations", ctx),
  realizedGains: (q: { from: string; to: string } & ReportQuery, ctx: RequestOptions) => api<RealizedGains>("reports/exchange-gains/realized", { ...ctx, query: q }),
  unrealizedGains: (asOf: string, ctx: RequestOptions) => api<UnrealizedGains>("reports/exchange-gains/unrealized", { ...ctx, query: { as_of: asOf } }),
  revaluationPreview: (asOf: string, rates: Record<string, string>, ctx: RequestOptions) =>
    api<RevaluationPreview>("revaluations/preview", { ...ctx, query: { as_of: asOf, ...Object.fromEntries(Object.entries(rates).map(([k, v]) => [`rates[${k}]`, v])) } }),
  postRevaluation: (body: { as_of: string; rates: Record<string, string> }, ctx: RequestOptions) => api<RevaluationRun>("revaluations", { ...ctx, method: "POST", body }),
  fiscalYears: (ctx: RequestOptions) => api<{ data: FiscalYear[] }>("fiscal-years", ctx),
  yearClosing: (id: string, ctx: RequestOptions) =>
    api<{ lines: { account_id: string; code: string; name: string; type: string; balance: string }[]; net_profit: string }>(`fiscal-years/${encodeURIComponent(id)}/closing`, ctx),
  closeYear: (id: string, ctx: RequestOptions) => api<{ net_profit: string; entry: { id: string; number: number } }>(`fiscal-years/${encodeURIComponent(id)}/close`, { ...ctx, method: "POST" }),
  adjustedTrialBalance: (id: string, ctx: RequestOptions) => api<AdjustedTrialBalance>(`fiscal-years/${encodeURIComponent(id)}/adjusted-trial-balance`, ctx),
  postAdjustment: (id: string, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<{ adjustment: { id: string; number: number }; closing: { number: number }; net_profit: string }>(`fiscal-years/${encodeURIComponent(id)}/adjustments`, { ...ctx, method: "POST", body }),
  finaliseAudit: (id: string, ctx: RequestOptions) => api<AdjustedTrialBalance>(`fiscal-years/${encodeURIComponent(id)}/finalise`, { ...ctx, method: "POST" }),
  reopenYear: (id: string, reason: string, ctx: RequestOptions) => api<{ reversal: { number: number } }>(`fiscal-years/${encodeURIComponent(id)}/reopen`, { ...ctx, method: "POST", body: { reason } }),
  closeChecklist: (periodEnd: string | undefined, ctx: RequestOptions) => api<CloseChecklist>("close-checklist", { ...ctx, query: { period_end: periodEnd } }),
  payablesReceivablesCheck: (asOf: string | undefined, ctx: RequestOptions) =>
    api<PayablesReceivablesCheck>("reports/payables-receivables-check", { ...ctx, query: { as_of: asOf } }),
  /** 169: the exchange difference of a credit applied before it was booked with it (accounting.revalue). */
  postCreditDifference: (applicationId: string, ctx: RequestOptions) =>
    api<{ application_id: string; entry: { id: string; number: string }; date: string; exchange: "gain" | "loss"; amount: string; currency: string }>(
      `credit-applications/${encodeURIComponent(applicationId)}/exchange-difference`, { ...ctx, method: "POST", body: {} }),
  generalLedger: (q: Record<string, string | undefined>, ctx: RequestOptions) => api<GeneralLedger>("reports/general-ledger", { ...ctx, query: q }),
  journalReport: (q: { from?: string; to?: string } & Record<string, string | undefined>, ctx: RequestOptions) => api<JournalReport>("reports/journal", { ...ctx, query: q }),
  /** Step 11: the Filter bar's names, tags, people, currencies and methods. */
  filterChoices: (ctx: RequestOptions) => api<FilterChoices>("reports/filter-choices", ctx),
  trialBalance: (asOf: string, ctx: RequestOptions, dims: ReportQuery = {}, rows?: "all" | "active" | "non_zero") =>
    api<{ data: TrialBalanceRow[] }>("reports/trial-balance", { ...ctx, query: { as_of: asOf, ...dims, ...(rows ? { rows } : {}) } }),
  /** For a period: each account with its balance brought forward, its debits and credits in the period, and its balance at the end. */
  trialBalancePeriod: (period: { from: string; to: string }, ctx: RequestOptions, dims: ReportQuery = {}, rows?: "all" | "active" | "non_zero") =>
    api<{ data: TrialBalanceRow[] }>("reports/trial-balance", { ...ctx, query: { from: period.from, to: period.to, ...dims, ...(rows ? { rows } : {}) } }),
  balanceSheet: (asOf: string, ctx: RequestOptions, dims: ReportQuery = {}, rows?: "all" | "active" | "non_zero") =>
    api<BalanceSheet>("reports/balance-sheet", { ...ctx, query: { as_of: asOf, ...dims, ...(rows ? { rows } : {}) } }),
  cashFlow: (q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) => api<CashFlowStatement>("reports/cash-flow", { ...ctx, query: q }),
  notes: (q: { from?: string; to?: string }, ctx: RequestOptions) => api<FinancialNotes>("reports/notes", { ...ctx, query: q }),
  directCashFlow: (q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) => api<DirectCashFlow>("reports/cash-flow", { ...ctx, query: { ...q, method: "direct" } }),
  kpis: (ctx: RequestOptions) => api<Kpis>("reports/kpis", ctx),
  cashForecast: (weeks: number, ctx: RequestOptions) => api<CashForecast>("reports/cash-forecast", { ...ctx, query: { weeks: String(weeks) } }),
  changesInEquity: (q: { from?: string; to?: string } & ReportQuery, ctx: RequestOptions) => api<ChangesInEquity>("reports/changes-in-equity", { ...ctx, query: q }),
  financialHealth: (q: { from?: string; to?: string }, ctx: RequestOptions) => api<FinancialHealth>("reports/financial-health", { ...ctx, query: q }),
  auditLog: (q: Record<string, string | undefined>, ctx: RequestOptions) => api<AuditLog>("audit-log", { ...ctx, query: q }),
  verifyAuditLog: (ctx: RequestOptions) => api<{ intact: boolean; broken_at: number | null; rows: number; checked_at: string }>("audit-log/verify", ctx),
  savedReports: (ctx: RequestOptions) => api<{ data: SavedReport[] }>("saved-reports", ctx),
  savedReport: (id: string, ctx: RequestOptions) => api<SavedReport>(`saved-reports/${encodeURIComponent(id)}`, ctx),
  saveReport: (id: string | null, body: Record<string, unknown>, ctx: RequestOptions) =>
    api<SavedReport>(id ? `saved-reports/${encodeURIComponent(id)}` : "saved-reports", { ...ctx, method: id ? "PUT" : "POST", body }),
  deleteSavedReport: (id: string, ctx: RequestOptions) => api<{ removed: boolean }>(`saved-reports/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  recordExport: (body: Record<string, unknown>, ctx: RequestOptions) => api<{ recorded: boolean; at: string }>("reports/exports", { ...ctx, method: "POST", body }),
  profitByDimension: (q: { kind: string; from?: string; to?: string } & ReportQuery, ctx: RequestOptions) => api<ProfitByDimension>("reports/profit-by-dimension", { ...ctx, query: q }),
  /** Budgeting (119): the budgets, the fiscal years one may be made for, and whether this person keeps them. */
  budgets: (ctx: RequestOptions) => api<{ data: BudgetSummary[]; years: FiscalYearOption[]; can: { manage: boolean } }>("budgets", ctx),
  budget: (id: string, ctx: RequestOptions) => api<Budget>(`budgets/${encodeURIComponent(id)}`, ctx),
  /** prefill grow, average and target are the assistant's "Draft it for me" (offered only while the assistant is). */
  createBudget: (body: { name: string; fiscal_year_start: string; subdivide?: BudgetSubdivide; prefill?: BudgetPrefill; from_budget_id?: string; change_percent?: string; target_income?: string }, ctx: RequestOptions) =>
    api<Budget>("budgets", { ...ctx, method: "POST", body }),
  /** Renames, and/or replaces every account's twelve amounts (of one location, class or project of a subdivided budget). */
  updateBudget: (id: string, body: { name?: string; dimension_id?: string | null; lines?: { account_id: string; amounts: (string | null)[] }[] }, ctx: RequestOptions) =>
    api<Budget>(`budgets/${encodeURIComponent(id)}`, { ...ctx, method: "PUT", body }),
  deleteBudget: (id: string, ctx: RequestOptions) => api<{ deleted: boolean }>(`budgets/${encodeURIComponent(id)}`, { ...ctx, method: "DELETE" }),
  budgetVsActuals: (q: { budget_id?: string; from_period?: string; to_period?: string; dimension_id?: string; months?: string } & ReportQuery, ctx: RequestOptions) =>
    api<BudgetVsActuals>("reports/budget-vs-actuals", { ...ctx, query: q }),
  customReport: (q: Record<string, string | undefined>, ctx: RequestOptions) => api<CustomReport>("reports/custom", { ...ctx, query: q }),
  subscription: (ctx: RequestOptions) => api<Subscription>("subscription", ctx),
  documentAnalysis: (side: "sales" | "purchases", q: { group: string; from?: string; to?: string; row?: string } & ReportQuery, ctx: RequestOptions) =>
    api<DocumentAnalysis>(`reports/${side}`, { ...ctx, query: q }),
  profitAndLossColumns: (q: { from: string; to: string; by: PnlColumnsBy; starts?: string; source?: string } & ReportQuery, ctx: RequestOptions) =>
    api<ProfitAndLossColumns>("reports/profit-and-loss/columns", { ...ctx, query: q }),
  profitAndLoss: (q: { from: string; to: string; compare_from?: string; compare_to?: string; basis?: "accrual" | "cash"; source?: string } & ReportQuery, ctx: RequestOptions) =>
    api<ProfitAndLoss>("reports/profit-and-loss", { ...ctx, query: q }),
};

/** GET /reports/exchange-gains/realized: exchange differences booked when foreign money moved (revaluations left out). */
export interface RealizedGains {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  from: string; to: string; currency: string; total: string;
  lines: { date: string; entry_id: string; entry: number; source?: EntrySource | null; source_type: string; memo: string | null; description: string | null; name: string | null;
    payment_id: string | null; direction: "in" | "out" | null; reference: string | null; document_id: string | null; document_type: string | null; document_number: string | null;
    currency: string | null; foreign_amount: string | null; exchange_rate: string | null; gain: string }[];
}

/** GET /reports/exchange-gains/unrealized: every open foreign item at a date, its value in the books and at the day's rate. */
export interface UnrealizedGains {
  as_of: string; currency: string; net: string; rates: Record<string, string | null>; missing_rates: string[];
  lines: { kind: string; label: string; name: string | null; document_id: string | null; payment_id?: string | null; account_id: string; currency: string;
    amount: string; booked: string; rate: string | null; restated: string | null; difference: string | null }[];
}

/** A supplier's bill number checked as it is typed: free, or taken by another of the supplier's bills (118). */
export type BillReferenceCheck = { free: boolean; suggestion: string | null; message: string | null };
/** Our own number checked as it is typed: the next in the sequence for the document's date (null from a book), and whether the one typed is free. */
export type NumberCheck = { next_number: string | null; free: boolean | null; message: string | null };
/** The other party's number checked as it is typed: the document of theirs that already carries it, if any. */
export type TheirNumberCheck = { clash: { id: string; number: string | null; status: string; issue_date: string | null } | null; message: string | null };

/** 119: how a budget is subdivided (one budget per location, class or project). */
export type BudgetSubdivide = "none" | "location" | "class" | "project";
/** A fiscal year a budget may be for: its first and last day, and its name in the company's calendar ("2026/27"). */
export type FiscalYearOption = { start: string; end: string; label: string };
export type BudgetPeriod = { number: number; start: string; end: string; label: string };
export type BudgetSummary = { id: string; name: string; fiscal_year_start: string; year: string; subdivide: BudgetSubdivide; updated_at: string; income: string; expenses: string };
/** A budget: twelve amounts (null for none) per account, and per location, class or project when subdivided. */
export type Budget = {
  id: string; name: string; fiscal_year_start: string; year: string; subdivide: BudgetSubdivide; updated_at: string;
  periods: BudgetPeriod[];
  lines: { account_id: string; dimension_id: string | null; amounts: (string | null)[] }[];
  can: { manage: boolean };
};
/** The four figures: actual, budget, over budget (actual less budget) and % of budget (null without a budget). */
export type BudgetCell = { actual: string; budget: string; over: string; pct: string | null };
export type BudgetRow = { cells: BudgetCell[]; total: BudgetCell };
export type BudgetVsActuals = {
  /** Step 12: whether the Filter narrowed it (lib/reportFilters.ts); a statement then may not balance. */
  filtered?: boolean;
  budget: { id: string; name: string; year: string; subdivide: BudgetSubdivide } | null;
  budgets: { id: string; name: string; year: string; subdivide: BudgetSubdivide }[];
  currency: string;
  periods?: BudgetPeriod[];
  from_period?: number; to_period?: number; from?: string; to?: string; months?: boolean;
  dimension?: { id: string; code: string; name: string } | null;
  columns?: { period: number; label: string }[];
  sections?: Record<"income" | "cost_of_sales" | "expenses", ({ account_id: string; code: string; name: string } & BudgetRow)[]>;
  totals?: Record<"income" | "cost_of_sales" | "gross_profit" | "expenses" | "net_income", BudgetRow>;
  /** The assistant's straight-line estimate of the year's end, from the periods ended so far; null when not offered or not useful. */
  pace?: BudgetPace | null;
};

export type BudgetPrefill = "none" | "actuals" | "budget" | "grow" | "average" | "target";

export type BudgetPaceFigures = { so_far: string; year_end: string; budget: string; over: string };
export type BudgetPace = { done: number; through: string; income: BudgetPaceFigures; costs: BudgetPaceFigures; net_income: BudgetPaceFigures };

/**
 * What a draft would post if approved now (the assistant, step 11): the lines the approval code builds, nothing saved.
 * Amounts in the company's currency. `estimate`: the cost of goods, worked out at today's average cost. Not `ready`:
 * approval would refuse it now, and `problem` says why in approval's own words.
 */
export type PostingPreviewAccount = { id: string; code: string; name: string; type: "asset" | "liability" | "equity" | "income" | "expense"; subtype: string | null; system_key: string | null };
export type PostingPreview = {
  ready: boolean; problem: string | null; currency: string; document_currency: string; fx_rate: string;
  lines: { account: PostingPreviewAccount | null; debit: string; credit: string; description: string | null; estimate: boolean }[];
  debit: string; credit: string; estimate: boolean;
};
export type PreviewedKind = "invoices" | "bills" | "expenses" | "sales-receipts";

/** Who to chase first (the assistant, step 10). Amounts are decimal strings; overdue and total in the base currency. */
export type ReminderStage = "friendly" | "firm" | "final";
export type ChaseNext = "apply" | "wait" | "statement" | "remind" | "whatsapp" | "call" | "details";
export type ChaseRow = {
  contact_id: string; name: string; overdue: string; invoices: number; days_late: number;
  oldest: { id: string; number: string; due_date: string; currency: string; amount_due: string };
  usual_days_late: number | null; later_than_usual: boolean; last_reminder: string | null; last_statement: string | null; wait_until: string | null;
  credit: string | null; has_email: boolean; has_phone: boolean; stage: ReminderStage; next: ChaseNext;
  /** The reminder's words, for a role that sends reminders; null otherwise. */
  email: { subject: string; lines: string[] } | null;
  whatsapp_url: string | null;
};
export type Collections = { as_of: string; currency: string; customers: number; total: string; data: ChaseRow[]; can: { remind: boolean } };
