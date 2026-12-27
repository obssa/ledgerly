"use client";

import { useEffect, useState, type ReactNode } from "react";
import { rateFor } from "@/app/(app)/exchange-rate-actions";
import { groupAmount, plainAmount } from "@/lib/amountFormat";
import { bankRate, movedAt, rateSum } from "@/lib/payments";
import { isOfficial, rateOrigin, type FoundRate } from "@/lib/rateHint";
import { useDates } from "./DatePrefs";

/**
 * What a payment in another currency is booked at: the rate, and through an account in the company's currency what
 * that account moved. The two are linked, and the one typed last stays:
 *   - the rate starts as the one for the payment's date (the company's own of the day, else the official rate, named with
 *     its source and day) and follows the date until the person types one;
 *   - through a birr account, the birr amount is the amount at that rate, following the amount, the rate and the date;
 *   - typing the birr amount from the bank slip works the rate out from it instead.
 * `rate` "anchor": the rate (typed or found); "moved": the amount typed from the bank slip; "kept": a posted payment as
 * it was recorded, until its amount or its rate is changed (then the birr amount is worked out again at the rate).
 * Shared by Receive payment, Pay bills, Confirm a scheduled payment and refunds; the API applies the same rule
 * (PaymentAccount::through), so what the form shows is what is booked.
 */
export type RateAnchor = "rate" | "moved" | "kept";

export interface PaymentRate {
  /** The payment is in another currency than the company's. */
  foreign: boolean;
  /** It goes through an account in the company's currency. */
  cross: boolean;
  /** The rate as shown and sent ("" while there is none). */
  rate: string;
  /** Through the company's currency: what the account moved, grouped as the field shows it ("" while unknown). */
  moved: string;
  /** What it moved is sent (typed now, or typed when it was recorded); otherwise the API works it out from the rate, as the form does. */
  sendMoved: boolean;
  /** The birr amount was typed from the bank slip, and the rate is worked out from it. */
  fromMoved: boolean;
  /** The rate was typed (or kept from a draft or the payment as recorded), not found for the date. */
  typed: boolean;
  /** What was found for the date, when the lookup has answered for this currency and date. */
  found: FoundRate | null;
  onRate: (value: string) => void;
  onMoved: (value: string) => void;
  /** Another currency was chosen: the rate is looked up again and nothing typed is kept. */
  reset: () => void;
}

export function usePaymentRate({ base, currency, date, amount, cross, keptRate, keptMoved, editing = false }: {
  base: string; currency: string; date: string; amount: string; cross: boolean;
  /** From a draft or the payment being edited. */
  keptRate?: string | null; keptMoved?: string | null; editing?: boolean;
}): PaymentRate {
  const foreign = currency !== base;
  const movedAtStart = keptMoved ? plainAmount(keptMoved) : "";
  const rateAtStart = keptRate ? keptRate : movedAtStart ? (bankRate(movedAtStart, amount) ?? "") : "";
  const [anchor, setAnchor] = useState<RateAnchor>(movedAtStart ? (editing ? "kept" : "moved") : "rate");
  const [typedRate, setTypedRate] = useState(rateAtStart);
  const [typed, setTyped] = useState(rateAtStart !== "");
  const [typedMoved, setTypedMoved] = useState(groupAmount(movedAtStart));
  const [kept] = useState({ amount: plainAmount(amount), rate: rateAtStart, moved: movedAtStart });
  const [found, setFound] = useState<({ key: string } & FoundRate) | null>(null);
  const key = `${currency}|${date}`;
  useEffect(() => {
    if (!foreign || typed || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    let gone = false;
    rateFor(currency, date).then((r) => {
      if (!gone) setFound({ key: `${currency}|${date}`, ...r });
    }).catch(() => undefined);
    return () => { gone = true; };
  }, [currency, date, typed, foreign]);

  const here = found?.key === key ? found : null;
  const shownRate = typed ? typedRate : (here?.rate ?? "");
  const fromMoved = cross && anchor === "moved";
  const rate = fromMoved ? (bankRate(typedMoved, amount) ?? "") : shownRate;
  const asRecorded = cross && anchor === "kept" && plainAmount(amount) === kept.amount && shownRate === kept.rate;
  const moved = !cross ? "" : fromMoved ? typedMoved : asRecorded ? groupAmount(kept.moved) : groupAmount(movedAt(amount, shownRate) ?? "");

  // As recorded, it is sent only when it was typed from the bank slip: one worked out from the rate is worked out again
  // by the API from the same rate, so an edit of something else never moves the rate by a rounding.
  const typedAsRecorded = asRecorded && movedAt(kept.amount, kept.rate) !== kept.moved;

  return {
    foreign, cross, rate, moved, sendMoved: fromMoved || typedAsRecorded, fromMoved, typed, found: here,
    onRate: (value) => { setTypedRate(value); setTyped(true); setAnchor("rate"); },
    onMoved: (value) => { setTypedMoved(value); setAnchor("moved"); },
    reset: () => { setTyped(false); setTypedRate(""); setTypedMoved(""); setAnchor("rate"); },
  };
}

/**
 * The fields of a payment in another currency: its Rate ("1 USD = … ETB", saying whose it is and its day) and, through
 * an account in the company's currency, the amount there before the bank's fee, with the sum under them. `children`
 * goes below them (the exchange gain or loss the payment will book). Nothing for a payment in the company's currency.
 */
export function PaymentRateFields({ r, base, currency, amount, verb, accountName, invalidRate, invalidMoved, children }: {
  r: PaymentRate; base: string; currency: string; amount: string; verb: "received" | "paid"; accountName?: string;
  invalidRate?: boolean; invalidMoved?: boolean; children?: ReactNode;
}) {
  const { date: written } = useDates();
  if (!r.foreign) return null;
  const sum = rateSum({ amount, currency, rate: r.rate, base, moved: r.cross ? plainAmount(r.moved) : null, fromMoved: r.fromMoved });
  const missing = !r.typed && r.found !== null && !r.found.rate;
  const rateHint = r.fromMoved ? `Worked out from the ${base} amount the bank ${verb}.`
    : r.typed ? "The rate this payment is booked at."
      : r.found?.rate ? `${rateOrigin(r.found, (iso) => written(iso))}${isOfficial(r.found) ? " Type another to use your own." : ""}`
        : missing ? `No ${currency} rate for this date or the week before: enter one, or add it under Currencies.`
          : "The rate for the date.";

  return (
    <div className="col-span-full grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4" data-payment-rate="">
      <div>
        <label className="field-label" htmlFor="fx_rate">Rate</label>
        <div className="flex items-center gap-2">
          <span className="num shrink-0 text-sm">1 {currency} =</span>
          <input className={`field num text-right ${invalidRate ? "!border-bad" : ""}`} id="fx_rate" name="fx_rate" inputMode="decimal" data-format="off" autoComplete="off"
            value={r.rate} onChange={(e) => r.onRate(e.target.value)} aria-describedby="fx_rate-hint" aria-invalid={invalidRate || undefined} />
          <span className="num shrink-0 text-sm">{base}</span>
        </div>
        <p id="fx_rate-hint" className={`mt-1.5 text-[13px] ${missing ? "text-bad" : "text-muted"}`}>{rateHint}</p>
      </div>
      {r.cross && (
        <div>
          <label className="field-label" htmlFor="account_amount">Amount {verb} in {base}, before the bank&apos;s fee</label>
          {/* Sent only when typed (or as recorded): otherwise the API works it out from the rate, as shown here. */}
          <input className={`field num ${invalidMoved ? "!border-bad" : ""}`} id="account_amount" name={r.sendMoved ? "account_amount" : undefined} inputMode="decimal"
            value={r.moved} onChange={(e) => r.onMoved(e.target.value)} aria-describedby="account_amount-hint" aria-invalid={invalidMoved || undefined} />
          <p id="account_amount-hint" className="mt-1.5 text-[13px] text-muted">
            {r.fromMoved ? "From the bank slip: the rate is worked out from it."
              : `The amount at the rate. Type what ${accountName ?? "the account"} ${verb}, from the bank slip, and the rate follows it.`}
          </p>
        </div>
      )}
      {(sum || children) && (
        <div className="col-span-full -mt-1 text-[13px]">
          {sum && <p className="num font-semibold" data-rate-sum="">{sum}</p>}
          {children}
        </div>
      )}
    </div>
  );
}
