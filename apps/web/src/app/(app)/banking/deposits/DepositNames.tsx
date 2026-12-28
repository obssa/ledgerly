"use client";

import { useCallback, useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "@/components/Link";
import { AllocationSummary } from "@/components/AllocationSummary";
import { useDates } from "@/components/DatePrefs";
import { Dt } from "@/components/Dt";
import { NOTE_CLASS, OtherCurrencies } from "@/components/OtherCurrencies";
import { QuickDialog } from "@/components/QuickAdd";
import type { Added } from "@/app/(app)/quick-add-actions";
import { groupAmount } from "@/lib/amountFormat";
import { parse } from "@/lib/decimal";
import { cleanAmount, type DepositLineInput } from "@/lib/deposit";
import { fillOldestFirst, lineStartAmount, type NameNote, type NameOpen, type OpenCredit, type OpenDoc, type RecordedPayment } from "@/lib/depositNames";
import { methodLabel } from "@/lib/docStatus";
import { formatAmount } from "@/lib/format";
import { allocationBlock, allocationCheck } from "@/lib/payments";
import { openForName, receiveForDeposit, refundForDeposit } from "./actions";

/*
 * Step 8: a name chosen on a deposit's other-money line. What is open for it is asked for once it is chosen; the note
 * under the line says so, and offers a payment received against a customer's invoices, or a supplier's refund of a
 * credit or advance of ours, each a small form in a dialog that records a real payment into undeposited funds. The
 * deposit then ticks it in the line's place (DepositForm). Nothing is blocked: Keep as other money puts the note away.
 */

const METHODS = ["cash", "cheque", "bank_transfer", "mobile_money", "card", "other"];

/**
 * What is open for each name chosen on the lines, asked for once a name is chosen: one request for each name, the answer
 * kept by name. An answer for a name no line holds any more is dropped, and asked for again if the name is chosen again.
 */
export function useOpenForNames(lines: DepositLineInput[]) {
  const [openBy, setOpenBy] = useState<Record<string, NameOpen | null>>({});
  const asked = useRef(new Set<string>());
  const current = useRef(lines);
  useEffect(() => {
    current.current = lines;
  }, [lines]);
  const lookUp = useCallback((contactId: string, side: "customer" | "supplier") => {
    if (asked.current.has(contactId)) return;
    asked.current.add(contactId);
    openForName(side, contactId).then((answer) => {
      if (!current.current.some((l) => l.contact_id === contactId)) {
        asked.current.delete(contactId);
        return;
      }
      setOpenBy((o) => ({ ...o, [contactId]: answer }));
    }, () => {
      asked.current.delete(contactId);
    });
  }, []);
  /** What they owe has changed (a payment was just recorded): their answer is put away, to be asked for again. */
  const forget = useCallback((contactId: string) => {
    asked.current.delete(contactId);
    setOpenBy((o) => Object.fromEntries(Object.entries(o).filter(([k]) => k !== contactId)));
  }, []);
  return { openBy, lookUp, forget };
}

const linkClass = "font-semibold text-brand underline-offset-2 hover:underline";

/** The note under a line whose name has something open: what, the way to settle it here or elsewhere, and Keep as other money. */
export function NameNoteView({ note, contactId, currency, onReceive, onRefund, onKeep }: {
  note: NameNote; contactId: string; currency: string; onReceive: () => void; onRefund: () => void; onKeep: () => void;
}) {
  return (
    <div className="flex max-w-[760px] flex-col gap-2" data-name-note={note.side}>
      <div role="status" className={`${NOTE_CLASS} flex flex-col gap-1.5`}>
        {note.text && (
          <p>{note.text}{note.receive && <> <button type="button" className={linkClass} onClick={onReceive}>Receive against them</button></>}</p>
        )}
        {note.side === "supplier" && note.owed.length > 0 && (
          <p className="text-muted">
            {note.pay ? <>Money coming in does not pay a bill: pay it from{" "}
              <Link href={`/payments-made/new?supplier=${encodeURIComponent(contactId)}&currency=${encodeURIComponent(currency)}`} target="_blank" className={linkClass}>Pay bills ↗</Link>.</>
              : "Money coming in does not pay a bill: bills are paid from Pay bills, by a role that may pay them."}
          </p>
        )}
        {note.creditText && (
          <p>{note.creditText}{note.refund && <> <button type="button" className={linkClass} onClick={onRefund}>Record a refund against it</button></>}</p>
        )}
        <div>
          <button type="button" className="font-semibold text-muted underline-offset-2 hover:text-ink hover:underline" onClick={onKeep}>Keep as other money</button>
        </div>
      </div>
      <OtherCurrencies items={note.others} noun={note.side === "customer" ? "invoice" : "bill"} empty={note.owed.length === 0} />
    </div>
  );
}

const above = (v: string) => {
  const a = cleanAmount(v);
  return a !== null && parse(a) > 0n;
};
const goodRate = (r: string) => /^\d+(\.\d{1,6})?$/.test(r.replace(/[,\s]/g, "")) && /[1-9]/.test(r);

function Field({ id, label, children, hint, bad }: { id: string; label: string; children: ReactNode; hint?: string | null; bad?: string | null }) {
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      {children}
      {bad ? <p className="mt-1 text-[12px] text-bad">{bad}</p> : hint ? <p className="mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** In another currency, the rate the payment is booked at in undeposited funds: the deposit's own, unless changed here. */
function RateField({ id, currency, base, rate, onRate, bad }: { id: string; currency: string; base: string; rate: string; onRate: (v: string) => void; bad?: string | null }) {
  return (
    <Field id={id} label={`Rate (1 ${currency} in ${base})`} hint="The deposit's rate: undeposited funds takes the payment at it." bad={bad}>
      <input className={`field num ${bad ? "!border-bad" : ""}`} id={id} name="fx_rate" inputMode="decimal" autoComplete="off" data-format="off" value={rate}
        onChange={(e) => onRate(e.target.value)} />
    </Field>
  );
}

/**
 * Receive against them: a small Receive payment from the deposit line. The amount is the line's; the customer's
 * invoices in the deposit's currency, oldest first, are filled oldest first up to what it settles (amount and tax
 * withheld) until one is typed in by hand; step 4's checks hold (more allocated than received: Save off; less: the
 * amber note and the Keep as a credit tick). Recorded into undeposited funds on the deposit's date.
 */
export function QuickReceive({ customer, owed, currency, base, date, rate: depositRate, line, onRecorded, onClose }: {
  customer: { id: string; name: string }; owed: OpenDoc[]; currency: string; base: string; date: string; rate: string;
  line: DepositLineInput; onRecorded: (p: RecordedPayment) => void; onClose: () => void;
}) {
  const id = useId();
  const { date: day } = useDates();
  const [state, setState] = useState<Added<RecordedPayment>>();
  const [pending, start] = useTransition();
  const [amount, setAmount] = useState(groupAmount(lineStartAmount(line)));
  const [withholding, setWithholding] = useState("");
  const [method, setMethod] = useState(METHODS.includes(line.method) ? line.method : "cash");
  const [rate, setRate] = useState(depositRate.trim());
  const foreign = currency !== base;
  // Filled oldest first up to what the payment settles, until a row is typed in by hand.
  const [typed, setTyped] = useState<Record<string, string> | null>(null);
  const auto = fillOldestFirst(allocationCheck(amount, withholding, []).settles, owed).map(groupAmount);
  const alloc = owed.map((o, i) => (typed ? typed[o.id] ?? "" : auto[i]));
  const rows = owed.map((o, i) => ({ label: o.number ?? "The invoice", owed: o.open, typed: alloc[i] }));
  const c = allocationCheck(amount, withholding, rows);
  const over = new Map(c.rowsOver.map((r) => [r.index, r.text]));
  const [keptUpTo, setKeptUpTo] = useState<string | null>(null);
  const blocked = !above(amount) ? "Type the amount received."
    : foreign && !goodRate(rate) ? `Enter the rate: what 1 ${currency} is in ${base}.`
      : allocationBlock(c, keptUpTo, "invoice");
  const fields = state?.fields ?? {};
  return (
    <QuickDialog title={`Receive a payment from ${customer.name}`} submit="Record payment" pending={pending} state={state} onClose={onClose}
      focus="input[name=amount]" blocked={Boolean(blocked)}
      intro={`Recorded into undeposited funds on ${day(date)}, the deposit's date, and ticked on this deposit in place of the line. If the deposit is not saved, the payment waits there for the next one.`}
      more={blocked && <span className="text-[13px] font-semibold text-bad" data-save-blocked="">{blocked}</span>}
      onSave={(form) => start(async () => {
        const result = await receiveForDeposit(form);
        if (result.added) onRecorded(result.added);
        else setState(result);
      })}>
      <input type="hidden" name="contact_id" value={customer.id} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="payment_date" value={date} />
      <Field id={`${id}-amount`} label={`Amount received (${currency})`} bad={fields.amount?.[0]}>
        <input className={`field num text-right ${fields.amount ? "!border-bad" : ""}`} id={`${id}-amount`} name="amount" inputMode="decimal" autoComplete="off"
          value={amount} onChange={(e) => setAmount(e.target.value)} />
      </Field>
      <Field id={`${id}-withholding`} label="Tax withheld by the customer" hint="On their withholding certificate" bad={fields.withholding?.[0]}>
        <input className={`field num text-right ${fields.withholding ? "!border-bad" : ""}`} id={`${id}-withholding`} name="withholding" inputMode="decimal" autoComplete="off"
          value={withholding} onChange={(e) => setWithholding(e.target.value)} />
      </Field>
      {withholding.trim() !== "" && (
        <Field id={`${id}-certificate`} label="Their certificate number" bad={fields.withholding_certificate?.[0]}>
          <input className="field" id={`${id}-certificate`} name="withholding_certificate" maxLength={60} autoComplete="off" />
        </Field>
      )}
      <Field id={`${id}-method`} label="Payment method">
        <select className="field" id={`${id}-method`} name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {METHODS.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
        </select>
      </Field>
      <Field id={`${id}-reference`} label="Reference" bad={fields.reference?.[0]}>
        <input className="field" id={`${id}-reference`} name="reference" maxLength={100} autoComplete="off" defaultValue={line.reference} />
      </Field>
      {foreign && <RateField id={`${id}-rate`} currency={currency} base={base} rate={rate} onRate={setRate} bad={fields.fx_rate?.[0] ?? fields.account_amount?.[0]} />}
      <div className="col-span-full overflow-x-auto">
        <table className="tbl">
          <thead><tr><th scope="col">Invoice</th><th scope="col">Due date</th><th scope="col" className="!text-right">Open balance</th><th scope="col" className="!text-right">Receive</th></tr></thead>
          <tbody>
            {owed.map((o, i) => (
              <tr key={o.id}>
                <td className="num font-semibold">{o.number ?? "—"}</td>
                <td className="num"><Dt v={o.due ?? o.date} /></td>
                <td className="num text-right">{formatAmount(o.open)}</td>
                <td className="text-right">
                  <input aria-label={`Receive against ${o.number ?? "the invoice"}`} name={`alloc:${o.id}`} inputMode="decimal" autoComplete="off"
                    className={`field num ml-auto w-[120px] text-right ${over.has(i) ? "!border-bad" : ""}`} aria-invalid={over.has(i) || undefined}
                    value={alloc[i]} onChange={(e) => setTyped(Object.fromEntries(owed.map((x, j) => [x.id, j === i ? e.target.value : alloc[j]])))} />
                  {over.has(i) && <p className="mt-1 text-[12px] font-semibold text-bad">{over.get(i)}</p>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="col-span-full -mx-3">
        <AllocationSummary c={c} currency={currency} kind="invoice" contactName={customer.name} keptUpTo={keptUpTo} onKeep={setKeptUpTo}>
          {typed && <button type="button" className="btn" onClick={() => setTyped(null)}>Fill oldest first</button>}
        </AllocationSummary>
      </div>
    </QuickDialog>
  );
}

/**
 * Record a refund against it: a supplier's refund of a credit or advance of ours, from the deposit line, as Refunds
 * records it (never more than is left of the one chosen), into undeposited funds on the deposit's date.
 */
export function QuickRefund({ supplier, credits, currency, base, date, rate: depositRate, line, onRecorded, onClose }: {
  supplier: { id: string; name: string }; credits: OpenCredit[]; currency: string; base: string; date: string; rate: string;
  line: DepositLineInput; onRecorded: (p: RecordedPayment) => void; onClose: () => void;
}) {
  const id = useId();
  const { date: day } = useDates();
  const [state, setState] = useState<Added<RecordedPayment>>();
  const [pending, start] = useTransition();
  const [source, setSource] = useState(`${credits[0]?.kind}:${credits[0]?.id}`);
  const credit = credits.find((x) => `${x.kind}:${x.id}` === source) ?? credits[0];
  // The line's amount, no more than the credit chosen has left, until one is typed.
  const fromLine = lineStartAmount(line);
  const startFor = (cr: OpenCredit | undefined) => groupAmount(cr && (fromLine === "" || parse(fromLine) > parse(cr.open)) ? cr.open : fromLine);
  const [typedAmount, setTypedAmount] = useState<string | null>(null);
  const amount = typedAmount ?? startFor(credit);
  const [method, setMethod] = useState(METHODS.includes(line.method) ? line.method : "cash");
  const [rate, setRate] = useState(depositRate.trim());
  const foreign = currency !== base;
  const tooMuch = credit && above(amount) && parse(cleanAmount(amount) ?? "0") > parse(credit.open) ? `${credit.label} has only ${formatAmount(credit.open)} left to refund.` : null;
  const blocked = !credit ? "Nothing is left to refund." : !above(amount) ? "Type the amount refunded."
    : tooMuch ?? (foreign && !goodRate(rate) ? `Enter the rate: what 1 ${currency} is in ${base}.` : null);
  const fields = state?.fields ?? {};
  return (
    <QuickDialog title={`Refund from ${supplier.name}`} submit="Record refund" pending={pending} state={state} onClose={onClose}
      focus="input[name=amount]" blocked={Boolean(blocked)}
      intro={`The supplier pays back a credit or an advance of ours. Recorded into undeposited funds on ${day(date)}, the deposit's date, and ticked on this deposit in place of the line.`}
      more={blocked && <span className="text-[13px] font-semibold text-bad" data-save-blocked="">{blocked}</span>}
      onSave={(form) => start(async () => {
        const result = await refundForDeposit(form);
        if (result.added) onRecorded(result.added);
        else setState(result);
      })}>
      <input type="hidden" name="contact_id" value={supplier.id} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="payment_date" value={date} />
      <div className="col-span-full">
        <Field id={`${id}-source`} label="Refund of" bad={fields.credit_id?.[0] ?? fields.payment_id?.[0]}>
          <select className="field" id={`${id}-source`} name="source" value={source} onChange={(e) => setSource(e.target.value)}>
            {credits.map((x) => <option key={`${x.kind}:${x.id}`} value={`${x.kind}:${x.id}`}>{x.label} of {day(x.date)}: {formatAmount(x.open)} left</option>)}
          </select>
        </Field>
      </div>
      <Field id={`${id}-amount`} label={`Amount refunded (${currency})`} bad={fields.amount?.[0] ?? tooMuch}>
        <input className={`field num text-right ${fields.amount || tooMuch ? "!border-bad" : ""}`} id={`${id}-amount`} name="amount" inputMode="decimal" autoComplete="off"
          value={amount} onChange={(e) => setTypedAmount(e.target.value)} />
      </Field>
      <Field id={`${id}-method`} label="Payment method">
        <select className="field" id={`${id}-method`} name="method" value={method} onChange={(e) => setMethod(e.target.value)}>
          {METHODS.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
        </select>
      </Field>
      <Field id={`${id}-reference`} label="Reference" bad={fields.reference?.[0]}>
        <input className="field" id={`${id}-reference`} name="reference" maxLength={100} autoComplete="off" defaultValue={line.reference} />
      </Field>
      {foreign && <RateField id={`${id}-rate`} currency={currency} base={base} rate={rate} onRate={setRate} bad={fields.fx_rate?.[0] ?? fields.account_amount?.[0]} />}
    </QuickDialog>
  );
}
