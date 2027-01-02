"use client";

import { useEffect, useState, type ReactNode } from "react";
import { rateFor } from "@/app/(app)/exchange-rate-actions";
import { groupAmount, plainAmount } from "@/lib/amountFormat";
import { bankRate, baseStands, fromBase, movedAt, movedByRows, rateSum, type TypedInBase } from "@/lib/payments";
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
 *   - rows typed in birr (a dollar bill paid from a birr account, useRowsInBase): what they add up to is what the
 *     account moved, to the cent, and the rate is worked out from it, as for a bank slip. Typing the rate or the slip's
 *     total takes over again, and the rows go back to their amounts at the rate.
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
  /** The birr amount is what the rows typed in birr add up to (and the rate is worked out from it). */
  byRows: boolean;
  /** The rate a figure typed against a row is converted at: the one typed or found, or the bank slip's. */
  quote: string;
  /** The rate was typed (or kept from a draft or the payment as recorded), not found for the date. */
  typed: boolean;
  /** What was found for the date, when the lookup has answered for this currency and date. */
  found: FoundRate | null;
  onRate: (value: string) => void;
  onMoved: (value: string) => void;
  /** Another currency was chosen: the rate is looked up again and nothing typed is kept. */
  reset: () => void;
}

export function usePaymentRate({ base, currency, date, amount, cross, keptRate, keptMoved, editing = false, inBase = null }: {
  base: string; currency: string; date: string; amount: string; cross: boolean;
  /** From a draft or the payment being edited. */
  keptRate?: string | null; keptMoved?: string | null; editing?: boolean;
  /** The rows as typed (useRowsInBase), with the tax withheld and what is not allocated, in the payment's currency. */
  inBase?: { rows: readonly { amount: string; base: string | null }[]; withholding: string; left: string } | null;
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
  const fromSlip = cross && anchor === "moved";
  // Rows typed in the company's currency: what they add up to, unless the slip's total was typed (it wins).
  const rowsTotal = cross && !fromSlip && inBase ? movedByRows(inBase.rows, inBase.withholding, inBase.left, shownRate) : null;
  const byRows = rowsTotal !== null && bankRate(rowsTotal, amount) !== null;
  const fromMoved = fromSlip || byRows;
  const rate = byRows ? (bankRate(rowsTotal ?? "", amount) ?? "") : fromSlip ? (bankRate(typedMoved, amount) ?? "") : shownRate;
  const asRecorded = cross && !byRows && anchor === "kept" && plainAmount(amount) === kept.amount && shownRate === kept.rate;
  const moved = !cross ? "" : byRows ? groupAmount(rowsTotal) : fromSlip ? typedMoved : asRecorded ? groupAmount(kept.moved) : groupAmount(movedAt(amount, shownRate) ?? "");

  // As recorded, it is sent only when it was typed from the bank slip: one worked out from the rate is worked out again
  // by the API from the same rate, so an edit of something else never moves the rate by a rounding.
  const typedAsRecorded = asRecorded && movedAt(kept.amount, kept.rate) !== kept.moved;

  return {
    foreign, cross, rate, moved, sendMoved: fromMoved || typedAsRecorded, fromMoved, byRows, quote: fromSlip && rate !== "" ? rate : shownRate, typed, found: here,
    onRate: (value) => { setTypedRate(value); setTyped(true); setAnchor("rate"); },
    onMoved: (value) => { setTypedMoved(value); setAnchor("moved"); },
    reset: () => { setTyped(false); setTypedRate(""); setTypedMoved(""); setAnchor("rate"); },
  };
}

/**
 * The rows of a payment typed in the company's currency (a dollar bill paid from a birr account): beside each row's
 * amount in the payment's currency, a field in the company's. A figure typed there is turned into the payment's
 * currency at the rate (to the cent) and stays as typed while the row holds that amount; the two are one amount, and
 * the one typed last stays. Kept by row id, like the amounts themselves (lib/allocations.ts).
 */
export function useRowsInBase() {
  const [typed, setTyped] = useState<Record<string, TypedInBase>>({});
  return {
    /** What the row's field in the company's currency shows: the figure as typed while it stands, else the row's amount at the rate. */
    shown: (id: string, amount: string, rate: string): string => {
      const own = typed[id];
      return baseStands(own, amount) ? own.base : groupAmount(movedAt(amount, rate) ?? "");
    },
    /** The figure typed for a row while it stands, else null: what usePaymentRate adds up. */
    standing: (id: string, amount: string): string | null => {
      const own = typed[id];
      return baseStands(own, amount) ? plainAmount(own.base) : null;
    },
    /** A figure typed in the company's currency for a row: kept, and returned as the row's amount in the payment's ("" for none). */
    type: (id: string, value: string, rate: string): string => {
      const gives = value.trim() === "" ? "" : groupAmount(fromBase(value, rate) ?? "");
      setTyped((was) => ({ ...was, [id]: { base: value, gives } }));
      return gives;
    },
    /** The rate, the slip's total or the currency was changed: every row is its amount at the rate again. */
    reset: () => setTyped({}),
  };
}
export type RowsInBase = ReturnType<typeof useRowsInBase>;

/**
 * The fields of a payment in another currency: its Rate ("1 USD = … ETB", saying whose it is and its day) and, through
 * an account in the company's currency, the amount there before the bank's fee, with the sum under them. `children`
 * goes below them (the exchange gain or loss the payment will book). Nothing for a payment in the company's currency.
 */
export function PaymentRateFields({ r, base, currency, amount, verb, accountName, invalidRate, invalidMoved, rows, children }: {
  r: PaymentRate; base: string; currency: string; amount: string; verb: "received" | "paid"; accountName?: string;
  invalidRate?: boolean; invalidMoved?: boolean;
  /** What the form's rows are, for the words when they were typed in the company's currency: "bills", "invoices". */
  rows?: string;
  children?: ReactNode;
}) {
  const { date: written } = useDates();
  if (!r.foreign) return null;
  const sum = rateSum({ amount, currency, rate: r.rate, base, moved: r.cross ? plainAmount(r.moved) : null, fromMoved: r.fromMoved });
  const missing = !r.typed && r.found !== null && !r.found.rate;
  const rateHint = r.byRows ? `Worked out from the ${base} amounts typed against the ${rows ?? "rows"}. Type a rate to use it instead.`
    : r.fromMoved ? `Worked out from the ${base} amount the bank ${verb}.`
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
            {r.byRows ? `What the ${base} amounts typed against the ${rows ?? "rows"} come to. Type the bank slip's total to use it instead.`
              : r.fromMoved ? "From the bank slip: the rate is worked out from it."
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
