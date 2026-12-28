import type { ReactNode } from "react";
import Link from "@/components/Link";
import { balanceParts, creditsHref, netBalanceText, type PartyBalance } from "@/lib/balances";
import { formatAmount } from "@/lib/format";

/**
 * A customer's or supplier's net balance. Below zero it is no debt but what they hold: "2,000.00 credit" for a
 * customer, "2,000.00 advance" for a supplier, never a bare minus; linked to Receive a payment or Pay bills for them,
 * where Credits available lists each credit with the payment it comes from. `unit` (the currency) goes after the
 * amount, before the word.
 */
export function NetBalance({ value, side, id, link = true, unit }: { value: string; side: "receivable" | "payable"; id: string; link?: boolean; unit?: ReactNode }) {
  const held = netBalanceText(value, side);
  if (held === null) return <>{formatAmount(value)}{unit}</>;
  const shown = <>{held.amount}{unit} {held.word}</>;
  return link
    ? <Link href={creditsHref(side, id)} className="hover:underline" data-held={held.word} title={side === "receivable" ? "See the payments and credit notes it comes from" : "See the payments it comes from"}>{shown}</Link>
    : <span data-held={held.word}>{shown}</span>;
}

/**
 * A customer's or supplier's one balance, compact: the net figure, and beneath it "Owes x · Not applied y" when
 * something is waiting to be used, with the way to use it when something is owed too.
 */
export function BalanceParts({ party, side, id, link = true, className = "text-[12px]" }: { party: PartyBalance; side: "receivable" | "payable"; id: string; link?: boolean; className?: string }) {
  const b = balanceParts(party);
  if (!b.hasCredits) return null;
  return (
    <span className={`block font-normal text-muted ${className}`}>
      {side === "payable" ? "We owe" : "Owes"} <span className="num">{formatAmount(b.owes)}</span> · Not applied <span className="num">{formatAmount(b.notApplied)}</span>
      {link && b.canUseCredits && <> · <Link href={creditsHref(side, id)} className="font-semibold text-brand hover:underline">Use credits</Link></>}
    </span>
  );
}

/**
 * Under a name's balance in the customer and supplier lists: the net in each other currency, in it, and how many items
 * are owed in it (invoices or bills, and amounts owed by journal): "USD 1,200.00 · 2".
 */
export function ForeignOpen({ items }: { items?: { currency: string; amount: string; count?: number }[] }) {
  return (
    <>
      {(items ?? []).map((f) => (
        <span key={f.currency} className="block text-[12px] font-normal text-muted">
          {f.currency} {formatAmount(f.amount)}
          {(f.count ?? 0) > 0 && <> · <span title={`${f.count} owed in ${f.currency}`}>{f.count}<span className="sr-only"> owed</span></span></>}
        </span>
      ))}
    </>
  );
}
