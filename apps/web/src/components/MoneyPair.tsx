import { moneyPairParts } from "@/lib/moneyPair";
import { formatAmount } from "@/lib/format";

/**
 * A balance of an account kept in another currency, shown the one way everywhere (137): the amount in the account's own
 * currency first, its value in the company's currency beside it, each with its currency ("USD 10,000.00 · ETB
 * 1,234,000.00"). Without a value in the company's currency it is the labelled foreign amount alone. An account in the
 * company's currency shows its amount, labelled unless `bare` (a column whose header names the currency).
 */
export function MoneyPair({ amount, currency, baseAmount, base, stacked = false, bare = false, className = "" }: {
  /** In the account's own currency (the company's, for an account kept in it). */
  amount: string;
  currency: string | null | undefined;
  /** Its value in the company's currency; leave out to show the foreign amount alone. */
  baseAmount?: string | null;
  base: string;
  /** The value in the company's currency on a second line (in a table's cell). */
  stacked?: boolean;
  bare?: boolean;
  className?: string;
}) {
  const own = currency || base;
  if (own === base && bare) return <span className={`num ${className}`}>{formatAmount(baseAmount ?? amount)}</span>;
  const [first, second] = moneyPairParts(amount, currency, baseAmount, base);
  if (second === undefined) return <span className={`num whitespace-nowrap ${className}`}>{first}</span>;
  return stacked ? (
    <span className={`inline-flex flex-col items-end ${className}`}>
      <span className="num whitespace-nowrap">{first}</span>
      <span className="num whitespace-nowrap text-[12px] text-muted">{second}</span>
    </span>
  ) : (
    <span className={className}>
      <span className="num whitespace-nowrap">{first}</span>
      <span className="text-muted"> · </span>
      <span className="num whitespace-nowrap text-muted">{second}</span>
    </span>
  );
}
