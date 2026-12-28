import { parse, toString } from "./decimal";
import type { PaymentReceived } from "./api";
import type { AckKind } from "./editWarnings";

/**
 * A posted payment or refund opened in its form to be edited in place (147): what the form starts from (the payment as
 * it stands, in the shape a saved draft has) and what is sent back with the save so an edit made from a page no longer
 * true is refused.
 */
export interface PaymentEditing {
  id: string;
  lockVersion: string;
  payload: Record<string, unknown>;
  /** What the person confirmed in the pop-up on the payment's page before coming to edit it (reconciled, matched, closed books): sent with the save. */
  acknowledged?: AckKind[];
}

const set = (v: string | null | undefined): v is string => typeof v === "string" && v !== "" && !/^0*(\.0*)?$/.test(v);

/** The payment as its form reads it. `key` names what it settles: invoices (received) or bills (made). */
export function editingOf(payment: PaymentReceived, key: "invoice_id" | "bill_id" = "invoice_id"): PaymentEditing {
  const payload: Record<string, unknown> = {
    contact_id: payment.contact_id, currency: payment.currency, account_id: payment.account_id, payment_date: payment.payment_date.slice(0, 10),
    method: payment.method, amount: payment.amount,
    allocations: (payment.allocations ?? []).map((a) => ({ [key]: a.document_id, amount: a.amount })),
  };
  if (payment.payment_method_id) payload.payment_method_id = payment.payment_method_id;
  if (payment.reference) payload.reference = payment.reference;
  if (payment.cheque_number) payload.cheque_number = payment.cheque_number;
  if (payment.withholding_certificate) payload.withholding_certificate = payment.withholding_certificate;
  if (set(payment.fee)) payload.fee = payment.fee;
  if (set(payment.withholding)) payload.withholding = payment.withholding;
  // Its rate, when it is not 1; through an account in the company's currency, what it moved there too, kept as recorded
  // until the amount or the rate is changed, which works it out again at the rate (components/PaymentRate.tsx).
  if (set(payment.account_amount)) payload.account_amount = payment.account_amount;
  if (Number(payment.fx_rate) !== 1) payload.fx_rate = String(payment.fx_rate);
  return { id: payment.id, lockVersion: payment.lock_version ?? "", payload };
}

/**
 * The documents an edited payment may settle: the contact's open ones, each owing what it would without this payment
 * (what it owes now plus what the payment settles of it), with those the payment paid in full (`paid`, no longer in the
 * open list) put back first. Exact decimals.
 */
export function owedWithout<T extends { id: string; amount_due: string }>(open: readonly T[], paid: readonly T[], settled: readonly { document_id: string; amount: string }[]): T[] {
  const by = new Map(settled.map((s) => [s.document_id, s.amount]));
  const add = (d: T): T => {
    const own = by.get(d.id);
    return own === undefined ? d : { ...d, amount_due: toString(parse(d.amount_due) + parse(own)) };
  };
  const listed = new Set(open.map((d) => d.id));
  return [...paid.filter((d) => by.has(d.id) && !listed.has(d.id)).map(add), ...open.map(add)];
}

/**
 * The accounts an edit form offers, always with the account the payment is in now: when the list leaves it out (it was
 * made inactive, or is of a kind the form does not offer for new payments) it is put first, marked "(inactive)" where
 * it is. The form selects it, so saving never moves the payment to another account unless someone chose one.
 */
export function withCurrentAccount<T extends { id: string; name: string }>(accounts: readonly T[], current: (T & { is_active?: boolean }) | null): T[] {
  if (!current || accounts.some((a) => a.id === current.id)) return [...accounts];
  const { is_active: active, ...own } = current;
  return [{ ...(own as unknown as T), name: active === false ? `${current.name} (inactive)` : current.name }, ...accounts];
}
