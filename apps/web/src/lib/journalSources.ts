/* Every kind of entry the books hold, as a filter: what a list of them is called and the group it sits under. The same
 * keys as the API's one list (apps/api/app/Domain/Ledger/JournalSources.php); journalSources.test.ts reads that file
 * and fails when the two differ, so a kind the ledger writes is never missing from a "Transaction type" list. */

export const SOURCE_GROUPS = ["Sales", "Purchases", "Payments", "Banking", "Inventory", "Fixed assets and leases", "Tax and currency",
  "Journals and period end"] as const;
export type SourceGroup = (typeof SOURCE_GROUPS)[number];

/** Key, what many of them are called, group: in the order the list shows them. */
export const SOURCE_FILTERS: readonly (readonly [key: string, label: string, group: SourceGroup])[] = [
  ["invoice", "Invoices", "Sales"],
  ["credit_note", "Credit notes", "Sales"],
  ["sales_receipt", "Cash sales", "Sales"],
  ["delivery_note", "Delivery notes", "Sales"],
  ["retention", "Retention", "Sales"],
  ["bad_debt", "Bad debts written off", "Sales"],

  ["bill", "Bills", "Purchases"],
  ["vendor_credit", "Supplier credits", "Purchases"],
  ["expense", "Expenses", "Purchases"],
  ["goods_receipt", "Goods received", "Purchases"],
  ["landed_cost", "Landed costs", "Purchases"],

  // A payment is one kind of entry in the books; the three under it tell money in, money out and refunds apart.
  ["payment", "All payments and refunds", "Payments"],
  ["payment_received", "Payments received", "Payments"],
  ["payment_made", "Payments made", "Payments"],
  ["refund", "Refunds", "Payments"],
  ["payment_allocation", "Payments applied later", "Payments"],
  ["open_item_application", "Credits applied", "Payments"],
  ["bounced_cheque", "Bounced cheques", "Payments"],

  ["transfer", "Transfers", "Banking"],
  ["deposit", "Deposits", "Banking"],
  ["bank_transaction", "Bank statement lines", "Banking"],
  ["cash_count", "Cash counts", "Banking"],

  ["stock_adjustment", "Stock adjustments", "Inventory"],
  ["stock_count", "Stock counts", "Inventory"],
  ["stock_issue", "Stock issues", "Inventory"],

  ["depreciation", "Depreciation", "Fixed assets and leases"],
  ["asset_disposal", "Asset disposals", "Fixed assets and leases"],
  ["asset_revaluation", "Asset revaluations", "Fixed assets and leases"],
  ["asset_impairment", "Asset impairments", "Fixed assets and leases"],
  ["lease", "Leases", "Fixed assets and leases"],
  ["lease_payment", "Lease payments", "Fixed assets and leases"],

  ["tax_settlement", "Tax settlements", "Tax and currency"],
  ["withholding_cleared", "Withholding tax cleared", "Tax and currency"],
  ["revaluation", "Currency revaluations", "Tax and currency"],
  ["fx_remainder", "Exchange differences cleared", "Tax and currency"],

  ["manual", "Manual journals", "Journals and period end"],
  ["reversal", "Reversals", "Journals and period end"],
  ["opening", "Opening balances", "Journals and period end"],
  ["opening_equity", "Opening balance equity moved", "Journals and period end"],
  ["adjustment", "Audit adjustments", "Journals and period end"],
  ["closing", "Year-end close", "Journals and period end"],
];

/** The kinds the filter adds to the ledger's own: a payment by which way the money went. */
export const PAYMENT_FILTERS = ["payment_received", "payment_made", "refund"] as const;

/** A `source` from an address, when it is one of the list; anything else is no filter. */
export function pickSource(v: unknown): string | undefined {
  return typeof v === "string" && SOURCE_FILTERS.some(([key]) => key === v) ? v : undefined;
}

/** What a filter is called on a report's heading: "Payments received". */
export function sourceFilterLabel(key: string): string {
  return SOURCE_FILTERS.find(([k]) => k === key)?.[1] ?? key;
}
