import { parse, toString, type Scaled } from "@/lib/decimal";
import type { WithholdingBasis } from "@/lib/payments";

/*
 * 172: withholding tax on a document paid on the spot, the web's copy of the API's App\Domain\Tax\DocumentWithholding.
 * A bill's is taken when it is paid (Pay bills), an invoice's when the customer pays (Receive payment); an expense and a
 * cash sale are paid at once, so it is kept on them:
 *
 *   Expense:   what the company withheld from the supplier, owed to the tax authority (withholding payable); the
 *              supplier is paid the rest from the paying account.
 *   Cash sale: what the customer withheld, claimed back against profit tax (withholding receivable); the money account
 *              takes what came in. The sale's total does not change.
 */

export type SpotKind = "expense" | "sales_receipt";

/** The words of each: the field, the row under the total, the certificate, and the posting's withholding line. */
export const WITHHELD: Record<SpotKind, { label: string; rest: string; certificate: string; certificateHint: string; posting: string }> = {
  expense: {
    label: "Tax withheld from the supplier",
    rest: "Paid to the supplier",
    certificate: "Withholding receipt number",
    certificateHint: "The receipt given to the supplier",
    posting: "Cr Withholding tax payable",
  },
  sales_receipt: {
    label: "Tax withheld by the customer",
    rest: "Received",
    certificate: "Their certificate number",
    certificateHint: "Keep the certificate: it backs the credit against profit tax",
    posting: "Dr Withholding tax receivable",
  },
};

const plain = (v: string) => v.replace(/[,\s]/g, "");

/** The amount typed, scaled; nothing (0) when empty or not an amount (the problem says why). */
export function withheldAmount(typed: string): Scaled {
  const v = plain(typed);
  return /^\d+(\.\d{1,2})?$/.test(v) ? parse(v) : 0n;
}

/**
 * What is wrong with the tax withheld typed, in the API's words, or null. Never below zero, less than the total (the
 * rest is what moved through the money account), and none from a supplier with a withholding exemption certificate.
 */
export function withheldProblem(kind: SpotKind, typed: string, total: Scaled, exempt = false): string | null {
  const v = plain(typed);
  if (v === "") return null;
  if (/^-/.test(v)) return "The tax withheld is never below zero.";
  if (!/^\d+(\.\d{1,2})?$/.test(v)) return "Enter the tax withheld as an amount with up to 2 decimal places, such as 60.00.";
  const amount = parse(v);
  if (amount === 0n) return null;
  if (kind === "expense" && exempt) return "This supplier holds a withholding exemption certificate: no tax is withheld.";
  if (amount >= total) {
    return kind === "expense"
      ? "The tax withheld is less than the total: the rest is what the supplier is paid."
      : "The tax withheld is less than the total: the rest is what the customer paid you.";
  }
  return null;
}

/** The rows under the total (components/DocumentTotals): the tax withheld, and what was paid or received. Null with none. */
export function withheldRows(kind: SpotKind, amount: Scaled, total: Scaled): { label: string; amount: Scaled; rest: { label: string; amount: Scaled } } | null {
  if (amount <= 0n) return null;
  return { label: WITHHELD[kind].label, amount, rest: { label: WITHHELD[kind].rest, amount: total - amount } };
}

/** A document line as the basis needs it: its amount before tax after the document's discount, and what it is. */
export interface BasisLine {
  subtotal: Scaled;
  /** A product that is goods (stock, non-stock, a bundle), or with no product a line on stock, cost of sales or a fixed asset. */
  goods: boolean;
  /** False for an expense's line that is not a purchase (a loan repaid, tax paid to the authority): outside the base. */
  purchased: boolean;
}

export const GOODS_ITEM_TYPES = ["inventory", "non_inventory", "bundle"];
export const GOODS_ACCOUNT_SUBTYPES = ["inventory", "cogs", "fixed_asset"];

/** Whether a line is goods for the thresholds, as the API's WithholdingBase decides. */
export const isGoods = (itemType: string | null | undefined, accountSubtype: string | null | undefined): boolean =>
  itemType ? GOODS_ITEM_TYPES.includes(itemType) : GOODS_ACCOUNT_SUBTYPES.includes(accountSubtype ?? "");

/**
 * What the tax is worked out on, as goods and services (the API's WithholdingBase::ofDocuments): the subtotal less what
 * is not a purchase, never below zero; the goods part at most that.
 */
export function documentBasis(lines: BasisLine[]): WithholdingBasis {
  let all = 0n;
  let other = 0n;
  let goods = 0n;
  for (const l of lines) {
    all += l.subtotal;
    if (!l.purchased) other += l.subtotal;
    else if (l.goods) goods += l.subtotal;
  }
  const base = all - other < 0n ? 0n : all - other;
  const g = goods > base ? base : goods;
  return { goods: toString(g), services: toString(base - g) };
}
