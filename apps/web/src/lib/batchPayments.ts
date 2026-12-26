import { parse } from "./decimal";
import { openAmounts, otherCurrencies, type OtherCurrency } from "./payments";

/**
 * Module 3: batch payments. Turns the pay-run form into the API's body: each bill ticked (`bill.<id>`), at the amount
 * typed (`amount.<id>`, or all it still owes when left empty), and the tax withheld from a supplier (`wh.<contactId>`)
 * with its receipt number (`whcert.<contactId>`), only for a supplier with a bill ticked.
 */
export function batchBody(form: FormData, billSuppliers: Record<string, string>): {
  bills: { bill_id: string; amount?: string }[];
  withholding: { contact_id: string; amount: string; certificate: string }[];
} {
  const value = (name: string) => {
    const v = form.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  const bills: { bill_id: string; amount?: string }[] = [];
  const paid = new Set<string>();
  for (const [name] of form.entries()) {
    if (!name.startsWith("bill.")) continue;
    const id = name.slice("bill.".length);
    if (!(id in billSuppliers)) continue;
    const amount = value(`amount.${id}`).replace(/[,\s]/g, "");
    bills.push(amount === "" ? { bill_id: id } : { bill_id: id, amount });
    paid.add(billSuppliers[id]);
  }
  const withholding: { contact_id: string; amount: string; certificate: string }[] = [];
  for (const contactId of paid) {
    const amount = value(`wh.${contactId}`).replace(/[,\s]/g, "");
    if (amount === "" || Number(amount) === 0) continue;
    withholding.push({ contact_id: contactId, amount, certificate: value(`whcert.${contactId}`) });
  }
  return { bills, withholding };
}

/** What is open in one other currency and the suppliers it is owed to: the run pays only in its own, so Pay bills does. */
export interface PaidElsewhere extends OtherCurrency {
  suppliers: { id: string; name: string }[];
}

/**
 * The bills open (posted or part paid, something still owed) in a currency other than the run's: per currency how
 * many and their total, and the suppliers they are with, by name.
 */
export function paidElsewhere(
  bills: readonly { status: string; currency: string; amount_due: string; due_date: string | null; contact: { id: string; name: string } }[],
  currency: string,
): PaidElsewhere[] {
  const owing = (amount: string) => {
    try {
      return parse(amount) > 0n;
    } catch {
      return false;
    }
  };
  const open = bills.filter((b) => b.currency !== currency && ["posted", "part_paid"].includes(b.status) && owing(b.amount_due));
  return otherCurrencies(openAmounts(open), currency).map((o) => {
    const by = new Map(open.filter((b) => b.currency === o.currency).map((b) => [b.contact.id, { id: b.contact.id, name: b.contact.name }]));
    return { ...o, suppliers: [...by.values()].sort((a, b) => a.name.localeCompare(b.name)) };
  });
}
