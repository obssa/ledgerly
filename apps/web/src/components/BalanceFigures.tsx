import Link from "@/components/Link";
import { balanceParts, creditsHref, type PartyBalance } from "@/lib/balances";
import { formatAmount } from "@/lib/format";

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
