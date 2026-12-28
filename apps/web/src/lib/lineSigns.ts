/**
 * Negative lines on a document form (27 Dec 2026, step 2 of the money plan), said while the line is typed, in the same
 * words as the API (apps/api/app/Domain/Sales/LineSigns.php and the document rules), so nothing is refused only on Save.
 *
 *  - A line may be below zero on an invoice, bill, expense, cash sale, quote or order: a discount given, a deposit taken
 *    off, a bottle returned, by a minus on its quantity or on its price.
 *  - Never on a stock item's quantity: goods coming back go on a credit note (going back, a supplier credit).
 *  - Never a total below zero; an expense's or a cash sale's total is above zero.
 *  - A credit note's, a supplier credit's and a requisition's lines are above zero.
 */
import { formatAmount } from "./format";
import { parse, type DiscountedLine, type Scaled } from "./decimal";

export type SignedKind = "invoice" | "bill" | "expense" | "sales_receipt" | "quote" | "sales_order" | "purchase_order" | "purchase_requisition";

const PURCHASES: SignedKind[] = ["bill", "expense", "purchase_order", "purchase_requisition"];

export const CREDIT_LINE = "A credit line is above zero: the credit itself takes the amount away.";
export const REQUISITION_LINE = "A requisition asks for what is needed: its quantity is above zero and its price zero or more.";

/** A decimal typed with or without a minus sign and thousands commas: "-1,250.50". */
export const isSignedDecimal = (v: string) => /^-?\d+(\.\d+)?$/.test(v.replace(/,/g, "").trim());
const below = (v: string) => isSignedDecimal(v) && parse(v.replace(/,/g, "")) < 0n;

export function stockMessage(kind: SignedKind): string {
  return PURCHASES.includes(kind)
    ? "Goods going back go on a supplier credit, so stock and cost stay right."
    : "Goods coming back go on a credit note, so stock and cost stay right.";
}

/** What is wrong with a line's signs, or null: its quantity, price and whether its item is a stock item or a bundle. */
export function lineSignProblem(kind: SignedKind, line: { quantity: string; unitPrice: string; stock: boolean }): string | null {
  if (kind === "purchase_requisition") return below(line.quantity) || below(line.unitPrice) ? REQUISITION_LINE : null;
  return below(line.quantity) && line.stock ? stockMessage(kind) : null;
}

/** What is wrong with the document's total, or null: "The total is −200.00. Record a credit note instead." */
export function totalProblem(kind: SignedKind, total: Scaled): string | null {
  const paidAtOnce = kind === "expense" || kind === "sales_receipt";
  if (total > 0n || (total === 0n && !paidAtOnce)) return null;
  const why = total === 0n
    ? kind === "expense" ? "An expense is money paid, so its total is above zero." : "A cash sale is money received, so its total is above zero."
    : kind === "invoice" || kind === "sales_receipt" ? "Record a credit note instead."
      : kind === "bill" || kind === "expense" ? "Record a supplier credit instead."
        : "It cannot be below zero.";
  return `The total is ${formatAmount(total)}. ${why}`;
}

/**
 * Under a negative line, what it does to the totals: "Takes 500.00 off the subtotal and 75.00 off VAT 15%." With amounts
 * that include tax, the line holds both: "Takes 115.00 off the total: 100.00 before tax and 15.00 of VAT 15%."
 */
export function negativeLineNote(line: Pick<DiscountedLine, "subtotal" | "tax">, taxName: string | null, inclusive: boolean): string | null {
  if (line.subtotal >= 0n) return null;
  const amount = (v: Scaled) => formatAmount(v < 0n ? -v : v);
  if (line.tax === 0n || !taxName) return `Takes ${amount(line.subtotal)} off the subtotal.`;
  return inclusive
    ? `Takes ${amount(line.subtotal + line.tax)} off the total: ${amount(line.subtotal)} before tax and ${amount(line.tax)} of ${taxName}.`
    : `Takes ${amount(line.subtotal)} off the subtotal and ${amount(line.tax)} off ${taxName}.`;
}
