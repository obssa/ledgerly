import { formatAmount } from "./format";

/** What the form needs of the offer to say what a move does. */
export interface MoveWords {
  account: { code: string; name: string };
  side: "receivable" | "payable";
  label: string;
  direction: "owed" | "credit";
}

/**
 * In plain words, what "Move to Accounts payable" (or receivable) does with the amount typed and the name chosen:
 * "This posts one journal entry: 1,000,000.00 leaves 20001 and goes on Global CARS dealers' account under Accounts
 * payable. It is not applied to a bill yet."
 */
export function moveNote(offer: MoveWords, amount: string, name: string | null): string {
  const typed = amount.replace(/[\s,]/g, "");
  const shown = /^\d+(\.\d{1,2})?$/.test(typed) ? formatAmount(typed) : "The amount";
  const payable = offer.side === "payable";
  const whose = name ? `${name}${name.endsWith("s") ? "'" : "'s"} account` : `the ${payable ? "supplier" : "customer"}'s account`;
  const after = offer.direction === "credit"
    ? `It is not applied to ${payable ? "a bill" : "an invoice"} yet.`
    : `It is owed ${payable ? "to the supplier" : "by the customer"} and is paid like ${payable ? "a bill" : "an invoice"}.`;
  return `This posts one journal entry: ${shown} leaves ${offer.account.code} and goes on ${whose} under ${offer.label}. ${after}`;
}

/** The balance of a sub-account as the check lists it is signed; the link to move it needs only that it is not zero. */
export function moveHref(accountId: string): string {
  return `/accounts/${encodeURIComponent(accountId)}/move`;
}
