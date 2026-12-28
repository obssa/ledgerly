import Link from "@/components/Link";
import { Card } from "@/components/ui";
import type { OpenInCurrency } from "@/lib/api";
import { balanceRows, documentsHref, documentsOwed, nothingInBase, nothingInBaseText, openOrders, openText, payHref, showsCurrencies, type Side } from "@/lib/openByCurrency";

/*
 * A customer's or supplier's page: what is open in each currency (open_by_currency), so a balance owed in dollars is
 * never missed on a page that counts in birr. Nothing shows while all of it is in the company's currency.
 */

/** A note's look: the same as the payment forms' notes on other currencies. */
const NOTE = "rounded-lg border border-[#cfe3dc] bg-[#f0faf7] px-3 py-2 text-[13px] text-ink";
const SMALL = "btn min-h-8 px-2.5 text-[13px]";

/** First in the Balance card: "Nothing open in ETB. Open in USD: 2 invoices, USD 1,200.00." */
export function NothingInBase({ rows, base, side }: { rows?: OpenInCurrency[]; base: string; side: Side }) {
  const open = balanceRows(rows);
  if (!nothingInBase(open, base)) return null;
  return <p role="status" className={`${NOTE} mb-3`}>{nothingInBaseText(open, base, side)}</p>;
}

/**
 * In the Balance card, when something is open in another currency: each currency on its own row, what is open in it
 * and how many, with Receive payment in USD (Pay in USD, a supplier) when `canPay`, and See them (the open invoices or
 * bills in it).
 */
export function OpenByCurrency({ rows, base, side, id, canPay }: { rows?: OpenInCurrency[]; base: string; side: Side; id: string; canPay: boolean }) {
  const open = balanceRows(rows);
  if (!showsCurrencies(open, base)) return null;
  const noun = side === "receivable" ? "invoices" : "bills";
  return (
    <div className="mt-4">
      <h3 className="text-[13px] font-semibold">Open in each currency</h3>
      <p className="text-[12px] text-muted">The balance above is all of it in {base || "the company's currency"}, each document at its own rate.</p>
      <ul className="mt-1.5 text-[13px]">
        {open.map((r) => (
          <li key={r.currency} className="border-t border-line py-2">
            <p><span className="font-semibold">{r.currency}</span> · <span className="num">{openText(r, side)}</span></p>
            {r.owed.count > 0 && (canPay || documentsOwed(r) > 0) && (
              <div className="mt-1.5 flex flex-wrap gap-2">
                {canPay && <Link href={payHref(side, id, r.currency)} className={SMALL}>{side === "receivable" ? "Receive payment" : "Pay"} in {r.currency}</Link>}
                {documentsOwed(r) > 0 && <Link href={documentsHref(side, id, r.currency)} className={SMALL} aria-label={`See them: the open ${noun} in ${r.currency}`}>See them</Link>}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Open quotes and orders, per currency, each leading to its list for this name and currency: a customer's live quotes
 * and open sales orders, a supplier's issued purchase orders. Shown only when there is one.
 */
export function OpenQuotesAndOrders({ rows, side, id }: { rows?: OpenInCurrency[]; side: Side; id: string }) {
  const list = openOrders(rows, side, id);
  if (list.length === 0) return null;
  const title = side === "receivable" ? "Open quotes and orders" : "Open purchase orders";
  return (
    <Card className="min-w-0" label={title}>
      <h2 className="text-[15px] font-bold">{title}</h2>
      <p className="mb-2 mt-0.5 text-[13px] text-muted">Not part of the balance: nothing is owed until they are {side === "receivable" ? "invoiced" : "billed"}.</p>
      <ul className="text-sm">
        {list.map((c) => (
          <li key={c.currency} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-t border-line py-1.5">
            <span className="font-semibold">{c.currency}</span>
            <span className="flex flex-wrap justify-end gap-x-3 gap-y-1">
              {c.items.map((i) => <Link key={i.href} href={i.href} className="num font-semibold text-brand hover:underline">{i.label}</Link>)}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
