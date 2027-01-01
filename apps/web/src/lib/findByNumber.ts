import type { FoundRecord } from "./api";

/**
 * Find by number from Ctrl+K (step 13), as plain code: when what was typed is a number to look up, and how each record
 * found is shown and opened. What is found is the API's answer (GET search/documents): the same matching as the
 * assistant's lookup, and only the kinds the person's role may open. Nothing here decides who sees what.
 */

/** A number as the lookups take it (the API's rule): letters, digits and / _ . - only, at most 40, a leading # dropped. Null for anything else. */
export function numberAsTyped(typed: string): string | null {
  const n = typed.trim().replace(/^#+/, "");
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,39}$/.test(n) ? n : null;
}

/**
 * What Ctrl+K looks up for what was typed: a number with a figure in it (INV-0012, 12, DEP-3, R-100). Words alone
 * ("invoice", "rent") are pages and names, not numbers, and are not sent.
 */
export function numberToFind(typed: string): string | null {
  const n = numberAsTyped(typed);
  return n !== null && /[0-9]/.test(n) ? n : null;
}

export type FoundKind = "invoice" | "credit_note" | "quote" | "sales_order" | "sales_receipt" | "bill" | "vendor_credit" | "purchase_order"
  | "expense" | "payment_received" | "payment_made" | "refund" | "deposit" | "transfer" | "journal" | "requisition";

/** The part of the menu a kind belongs to, for its icon. */
export type FoundIcon = "sales" | "purchases" | "bank" | "books";

/** What each kind found is called, and the page that shows one (a credit note on the invoice's page, a supplier credit on the bill's, as the assistant opens them). */
const FOUND: Record<FoundKind, { label: string; path: string; icon: FoundIcon }> = {
  invoice: { label: "Invoice", path: "/invoices", icon: "sales" },
  credit_note: { label: "Credit note", path: "/invoices", icon: "sales" },
  quote: { label: "Quote", path: "/quotes", icon: "sales" },
  sales_order: { label: "Sales order", path: "/sales-orders", icon: "sales" },
  sales_receipt: { label: "Cash sale", path: "/sales-receipts", icon: "sales" },
  bill: { label: "Bill", path: "/bills", icon: "purchases" },
  vendor_credit: { label: "Supplier credit", path: "/bills", icon: "purchases" },
  purchase_order: { label: "Purchase order", path: "/purchase-orders", icon: "purchases" },
  expense: { label: "Expense", path: "/expenses", icon: "purchases" },
  payment_received: { label: "Payment received", path: "/payments", icon: "sales" },
  payment_made: { label: "Payment made", path: "/payments-made", icon: "purchases" },
  refund: { label: "Refund", path: "/refunds", icon: "bank" },
  deposit: { label: "Deposit", path: "/banking/deposits", icon: "bank" },
  transfer: { label: "Transfer", path: "/banking/transfers", icon: "bank" },
  journal: { label: "Journal entry", path: "/journal", icon: "books" },
  requisition: { label: "Purchase requisition", path: "/purchase-requisitions", icon: "purchases" },
};

/**
 * What their number on a record is called (`reference` in the API's answer): the cheque's number on a payment or a
 * refund, the slip's on a deposit, and on a document the number its supplier or customer gave it.
 */
const theirs = (kind: FoundKind): string =>
  kind === "payment_received" || kind === "payment_made" || kind === "refund" ? "cheque" : kind === "deposit" ? "slip" : "their no.";

const isFoundKind = (v: unknown): v is FoundKind => typeof v === "string" && Object.hasOwn(FOUND, v);

/** A record found, as a row of Ctrl+K: "INV-0012", "Invoice · Abebe Trading · 05/11/2026", and its page. */
export interface FoundRow { key: string; href: string; label: string; context: string; icon: FoundIcon }

/**
 * The rows for what the API found, in its order (newest first). A bill shows the supplier's own number with ours beside
 * it; any other record shows our number, and their number after its name ("their no. R-7781", "cheque 000123",
 * "slip SLIP-31"), so a record found by either number says both. A payment with no reference is named by its cheque;
 * a draft without a number yet says so. A kind this app does not know is left out.
 * `date` writes a date the company's way (lib/dates), as the record's own list shows it.
 */
export function foundRows(found: FoundRecord[], date: (iso: string) => string = (iso) => iso): FoundRow[] {
  return found.flatMap((r): FoundRow[] => {
    if (!isFoundKind(r.kind) || typeof r.id !== "string" || r.id === "") return [];
    const word = theirs(r.kind);
    // Their number is the label of a bill, and of a payment that has no reference of its own: not said again beside it.
    const named = Boolean(r.reference) && (r.kind === "bill" || (word === "cheque" && !r.number));
    const label = !named ? r.number ?? "Draft" : r.kind === "bill" ? `${r.reference}${r.number ? ` (our ${r.number})` : ""}` : `Cheque ${r.reference}`;
    const context = [FOUND[r.kind].label, r.name, r.reference && !named ? `${word} ${r.reference}` : null, r.date ? date(r.date) : null].filter(Boolean).join(" · ");
    return [{ key: `found:${r.kind}:${r.id}`, href: `${FOUND[r.kind].path}/${encodeURIComponent(r.id)}`, label, context, icon: FOUND[r.kind].icon }];
  });
}
