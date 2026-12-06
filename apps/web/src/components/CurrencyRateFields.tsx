"use client";

import { useEffect, useState } from "react";
import { rateFor } from "@/app/(app)/exchange-rate-actions";

/**
 * A transaction's currency and, when it is another than the company's, its exchange rate ("1 USD = … ETB"). The rate
 * starts as the company's rate for the date (as saving would take it) until the person types one; a typed rate stays.
 * Shown only when the company works in more than one currency. Used by journals and deposits; documents keep their own,
 * which also reprices product lines.
 */
export function CurrencyRateFields({ currencies, base, currency, onCurrency, date, rate, onRate, invalidCurrency, invalidRate, typedAtStart = false }: {
  currencies: string[]; base: string; currency: string; onCurrency: (c: string) => void; date: string;
  rate: string; onRate: (r: string) => void; invalidCurrency?: boolean; invalidRate?: boolean;
  /** An edit opens with the rate it was posted at: kept, not looked up again. */
  typedAtStart?: boolean;
}) {
  const [typed, setTyped] = useState(typedAtStart);
  const [found, setFound] = useState<{ key: string; rate: string | null; rate_date: string | null } | null>(null);
  const foreign = currency !== base;
  const key = `${currency}|${date}`;
  useEffect(() => {
    if (!foreign || typed || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let gone = false;
    rateFor(currency, date).then((r) => {
      if (gone) return;
      setFound({ key: `${currency}|${date}`, ...r });
      onRate(r.rate ?? "");
    }).catch(() => undefined);
    return () => { gone = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- asked again only when the currency, date or typed state change
  }, [currency, date, typed, foreign]);
  if (currencies.length < 2) return <input type="hidden" name="currency" value={base} />;

  return (
    <>
      <div>
        <label className="field-label" htmlFor="currency">Currency</label>
        <select className={`field ${invalidCurrency ? "!border-bad" : ""}`} id="currency" name="currency" value={currency}
          onChange={(e) => { onCurrency(e.target.value); setTyped(false); if (e.target.value === base) onRate("1"); }}>
          {currencies.map((c) => <option key={c} value={c}>{c}{c === base ? " (the company's)" : ""}</option>)}
        </select>
      </div>
      {foreign && (
        <div>
          <label className="field-label" htmlFor="fx_rate">Exchange rate</label>
          <div className="flex items-center gap-2">
            <span className="num shrink-0 text-sm">1 {currency} =</span>
            <input className={`field num text-right ${invalidRate ? "!border-bad" : ""}`} id="fx_rate" name="fx_rate" inputMode="decimal" data-format="off" autoComplete="off" required
              value={rate} aria-describedby="fx_rate_hint" aria-invalid={invalidRate || undefined}
              onChange={(e) => { onRate(e.target.value); setTyped(true); }} />
            <span className="num shrink-0 text-sm">{base}</span>
          </div>
          <p id="fx_rate_hint" className={`mt-1.5 text-[13px] ${!typed && found?.key === key && !found.rate ? "text-bad" : "text-muted"}`}>
            {typed ? "The rate this is booked at."
              : found?.key === key && found.rate ? `The company's rate of ${found.rate_date}.`
                : found?.key === key ? `No ${currency} rate for this date or the week before: enter one, or add it under Currencies.`
                  : "The company's rate for the date."}
          </p>
        </div>
      )}
    </>
  );
}
