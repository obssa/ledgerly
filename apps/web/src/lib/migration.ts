import type { ImportKind } from "./imports";

/**
 * Module 1 (096): moving from another accounting system. One guide for any of them: export each list from the old
 * system as CSV or Excel and bring it in on the matching tab, in this order. The chart comes first (open invoices,
 * opening balances and journals name its accounts), then customers, suppliers and products, then the balances on the
 * conversion date, what was still open on it, and the journals after it.
 */
export interface MigrationStep {
  kind: ImportKind;
  how: string;
}

export const MIGRATION_GUIDE: { title: string; tips: string[]; steps: MigrationStep[] } = {
  title: "Moving from another accounting system",
  tips: [
    "If the old system can show account numbers, turn them on before you export the chart. A system without account codes needs a Code column added to the file.",
    "Bank, receivable and payable accounts are left out of the chart import: bring banks, cash boxes and wallets in on their own tab; the receivable and payable come from the open invoices and bills.",
    "Stock and fixed assets come in with their own files: the quantity and cost on hand per item, and the asset register with the depreciation charged so far.",
    "Customers and suppliers come in as contacts, with their own column names read as they are.",
  ],
  steps: [
    { kind: "accounts", how: "Export the chart of accounts (the account list) as CSV or Excel and import it here: code, name and type." },
    { kind: "bank-accounts", how: "List the bank accounts, cash boxes and mobile money wallets as CSV or Excel, with their bank details, and import them here." },
    { kind: "customers", how: "Export the customer list as CSV or Excel and import it here." },
    { kind: "suppliers", how: "Export the supplier (vendor) list as CSV or Excel and import it here." },
    { kind: "items", how: "Export the products and services list as CSV or Excel and import it here." },
    { kind: "opening-balances", how: "Export the trial balance at the conversion date, with account codes, as CSV or Excel and import it here." },
    { kind: "open-invoices", how: "Export the invoices still open at the conversion date as CSV or Excel and import them here." },
    { kind: "open-bills", how: "Export the bills still unpaid at the conversion date as CSV or Excel and import them here." },
    { kind: "stock-on-hand", how: "Export the stock on hand at the conversion date (quantity and unit cost per item and warehouse) as CSV or Excel and import it here." },
    { kind: "fixed-assets", how: "Export the fixed asset register, with depreciation to the conversion date, as CSV or Excel and import it here." },
    { kind: "journals", how: "Export any journals after the conversion date as CSV or Excel and import them here." },
  ],
};
