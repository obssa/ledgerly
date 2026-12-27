import type { ReactNode } from "react";
import { OpenAction } from "@/components/document/ActionDialog";
import { ASK_ADMIN, type FixOption } from "@/components/document/FixOptions";
import type { Summary } from "@/lib/documentActions";
import { parse, toString } from "@/lib/decimal";
import { formatAmount, formatMoney } from "@/lib/format";
import { shortRate } from "@/lib/payments";

/*
 * What the pages of a payment received, a payment made and a refund share: the figures beside it, and the ways to put
 * it right in its Fix a mistake pop-up.
 */

type Money = { amount: string; unallocated?: string; withholding?: string; fee?: string; status: string };

/** The amount, large, and under it what is not applied yet, the tax withheld and the bank's fee, when there are any. */
export function paymentRows(p: Money, label: string): Summary {
  const rows: Summary["rows"] = [];
  if (p.unallocated && Number(p.unallocated) !== 0) rows.push({ label: "Not applied yet", amount: p.unallocated });
  if (p.withholding && Number(p.withholding) !== 0) rows.push({ label: "Tax withheld", amount: p.withholding });
  if (p.fee && Number(p.fee) !== 0) rows.push({ label: "Bank fee", amount: p.fee });
  return { open: { label, amount: p.amount }, rows, idle: p.status === "reversed" ? "reversed" : null, total: p.amount };
}

/** Edit it in place with a reason (147), or why it cannot be; and reverse it, when it should not stand at all. */
export function paymentFixes({ noun, canCorrect, blocked, canReverse, editButton, changes, reverse }: {
  noun: "payment" | "refund";
  canCorrect: boolean;
  blocked?: string | null;
  canReverse: boolean;
  editButton: ReactNode;
  /** What an edit can change. */
  changes: string;
  /** When reversing is the way, and what it does. */
  reverse: string;
}): (FixOption | false)[] {
  return [
    canCorrect
      ? { title: `Edit this ${noun}`, action: editButton, text: `${changes} Say why, and save. The ${noun} keeps its number and shows the new figures; the version before stays in its Activity.` }
      : blocked ? { title: `This ${noun} cannot be edited as it is`, text: blocked }
      : { title: `Edit this ${noun}`, text: ASK_ADMIN(noun) },
    canReverse && { title: `Reverse the ${noun}`, action: <OpenAction name="reverse">Reverse</OpenAction>, text: reverse },
  ];
}

/**
 * A payment in another currency, in the company's: the rate it is booked at, what it came to (through an account in the
 * company's currency, what that account moved, before the bank's fee), and the exchange gain or loss its own entry booked
 * against the rates the invoices or bills were entered at. Rows of the page's list; nothing in the company's currency.
 */
export function InBaseRows({ payment, verb }: {
  payment: { currency: string; fx_rate: string; in_base?: { base_currency: string; base_amount: string; account_amount: string | null; exchange_difference: string } | null };
  verb: "received" | "paid";
}) {
  const b = payment.in_base;
  if (!b) return null;
  const difference = parse(b.exchange_difference);
  return (
    <>
      <div><dt className="text-muted">Rate</dt><dd className="num">1 {payment.currency} = {shortRate(payment.fx_rate)} {b.base_currency}</dd></div>
      {b.account_amount
        ? <div><dt className="text-muted">{verb === "received" ? "Received" : "Paid"} in {b.base_currency}</dt><dd className="num">{formatAmount(b.account_amount)}</dd></div>
        : <div><dt className="text-muted">In {b.base_currency}</dt><dd className="num">{formatAmount(b.base_amount)}</dd></div>}
      {difference !== 0n && (
        <div data-exchange-booked="">
          <dt className="text-muted">Exchange {difference > 0n ? "gain" : "loss"}</dt>
          <dd className="num">{formatMoney(toString(difference > 0n ? difference : -difference), b.base_currency)}</dd>
        </div>
      )}
    </>
  );
}
