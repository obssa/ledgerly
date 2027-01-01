"use client";
import { DateInput } from "@/components/DateInput";
import { EntryBar } from "@/components/entry/EntryBar";

import { Dt } from "@/components/Dt";

import { startTransition, useActionState, useState, type FormEvent } from "react";
import { Card } from "@/components/ui";
import { formatAmount } from "@/lib/format";
import { paymentTotals, type OtherCurrency } from "@/lib/payments";
import { schedulePayment, updateScheduledPayment } from "./actions";
import { PaymentMethodSelect } from "@/components/QuickAdd";
import type { PaymentMethodList } from "@/lib/api";
import { AccountOptions } from "@/components/AccountOptions";
import { OtherCurrencies } from "@/components/OtherCurrencies";
import { LineText } from "@/components/LineText";
import { TransferFirst } from "@/components/TransferFirst";

export interface ScheduleBill { id: string; number: string | null; reference: string | null; due_date: string | null; amount_due: string; currency: string }

/**
 * Plans a payment to one supplier for a later day: tick the bills (all that is due, or type less), pick the day, the
 * account and the method. Nothing goes into the books now; on the day, Evenbooks reminds the person who planned it,
 * and the payment is recorded when someone confirms the money went out.
 * A new plan for a supplier with bills open in more than one currency has `choices`: a Currency select, and a note
 * naming what is open in the others (`others`), each with a button to switch (`onCurrency`; the page then passes that
 * currency's bills and accounts).
 */
export function ScheduleForm({ supplier, currency, bills, accounts, refused = {}, today, initial, demo, choices = [], others = [], onCurrency, paymentMethods }: {
  supplier: { id: string; name: string };
  currency: string;
  bills: ScheduleBill[];
  accounts: { id: string; code: string; name: string; parent_id?: string | null }[];
  /** Accounts listed greyed, not choosable, with why: kept in another currency (27 Dec 2026). */
  refused?: Record<string, string>;
  today: string;
  /** Editing a plan: its id, values and the bills it has (bill id → amount). */
  initial?: { id: string; pay_on: string; account_id: string; method: string; payment_method_id?: string | null; reference: string | null; note: string | null; bills: Record<string, string> };
  demo?: boolean;
  choices?: string[];
  others?: OtherCurrency[];
  onCurrency?: (currency: string) => void;
  /** 173: the company's payment methods (none: the kinds) and whether one may be added. */
  paymentMethods?: PaymentMethodList;
}) {
  const [state, action, pending] = useActionState(initial ? updateScheduledPayment : schedulePayment, undefined);
  // By bill: ticked or not, and the amount typed (the full amount owed until then).
  const [ticked, setTicked] = useState<Record<string, boolean>>(() => Object.fromEntries(Object.keys(initial?.bills ?? {}).map((id) => [id, true])));
  const [amounts, setAmounts] = useState<Record<string, string>>(() => ({ ...initial?.bills }));
  const isTicked = (b: ScheduleBill) => ticked[b.id] ?? false;
  const amountOf = (b: ScheduleBill) => amounts[b.id] ?? b.amount_due;
  const [problem, setProblem] = useState<string | null>(null);
  const usable = accounts.filter((a) => !refused[a.id]);
  const firstDue = bills.map((b) => b.due_date).filter((d): d is string => d !== null && d >= today).sort()[0];
  const total = paymentTotals("0", "0", bills.filter(isTicked).map(amountOf)).allocated;
  const bad = (name: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === name || k.startsWith(`${name}.`)));
  // Another currency: its own bills and accounts, nothing ticked or typed against the last one's.
  const switchTo = (c: string) => { onCurrency?.(c); setTicked({}); setAmounts({}); setProblem(null); };

  // Submitted by hand: what was typed stays when a save is refused, and a plan with no bill is caught first.
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!bills.some(isTicked)) {
      setProblem("Tick at least one bill to pay.");
      return;
    }
    setProblem(null);
    const data = new FormData(e.currentTarget);
    startTransition(() => action(data));
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {(problem ?? state?.error) && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem ?? state?.error}</p>}
      {initial ? <input type="hidden" name="id" value={initial.id} /> : <>
        <input type="hidden" name="contact_id" value={supplier.id} />
        <input type="hidden" name="currency" value={currency} />
      </>}
      {choices.length > 1 && (
        <div className="max-w-[240px]">
          <label className="field-label" htmlFor="currency_choice">Bills in</label>
          <select className="field" id="currency_choice" value={currency} required onChange={(e) => switchTo(e.target.value)}>
            {choices.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}

      <Card className="!p-2" label="Bills to pay">
        {bills.length > 0 && <OtherCurrencies items={others} noun="bill" onSwitch={switchTo} className="m-1 mb-2" />}
        {bills.length === 0 ? (
          <div className="p-3">
            <p className="text-sm text-muted">{supplier.name} has no open bills in {currency}. Only bills can be scheduled for payment.</p>
            <OtherCurrencies items={others} noun="bill" onSwitch={switchTo} empty className="mt-2" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col" className="w-10"><span className="sr-only">Pay</span></th><th scope="col">Ref</th><th scope="col">Bill no.</th>
                  <th scope="col">Due date</th><th scope="col" className="!text-right">Open balance ({currency})</th><th scope="col" className="!text-right">Pay on the day ({currency})</th></tr>
              </thead>
              <tbody>
                {bills.map((b, i) => (
                  <tr key={b.id} className={bad(`bills.${i}`) ? "bg-bad-tint" : ""}>
                    <td><input type="checkbox" data-state="" className="size-4" name={`bill:${b.id}`} aria-label={`Pay ${b.number ?? b.reference ?? "bill"}`} checked={isTicked(b)}
                      onChange={(e) => { setTicked((t) => ({ ...t, [b.id]: e.target.checked })); setProblem(null); }} /></td>
                    <td className="num font-semibold">{b.number ?? "—"}</td>
                    <td className="num">{b.reference ?? "—"}</td>
                    <td className={`num ${b.due_date !== null && b.due_date < today ? "font-semibold text-bad" : ""}`}><Dt v={b.due_date} /></td>
                    <td className="num text-right">{formatAmount(b.amount_due)}</td>
                    <td className="text-right">
                      <input aria-label={`Amount for ${b.number ?? "bill"}`} inputMode="decimal" className="field num ml-auto w-[130px] text-right disabled:opacity-50"
                        name={`amount:${b.id}`} value={amountOf(b)} disabled={!isTicked(b)}
                        onChange={(e) => setAmounts((a) => ({ ...a, [b.id]: e.target.value }))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3 pb-2 pt-3 text-sm">
          {bills.length > 1 && (
            <button type="button" className="btn" onClick={() => { setTicked(Object.fromEntries(bills.map((b) => [b.id, true]))); setAmounts({}); setProblem(null); }}>
              All of them, in full
            </button>
          )}
          <dl className="ml-auto flex gap-5">
            <div><dt className="text-muted">To pay on the day ({currency})</dt><dd className="num text-[17px] font-bold">{formatAmount(total)}</dd></div>
          </dl>
        </div>
      </Card>

      <Card label="When and how">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <div>
            <label className="field-label" htmlFor="pay_on">Pay on</label>
            <DateInput className={`field ${bad("pay_on") ? "!border-bad" : ""}`} id="pay_on" name="pay_on" min={today}
              defaultValue={initial?.pay_on ?? firstDue ?? today} aria-describedby="pay_on-hint" />
            <p id="pay_on-hint" className="mt-1.5 text-[13px] text-muted">You get an email that morning.</p>
          </div>
          <div>
            <label className="field-label" htmlFor="account_id">Pay from</label>
            <select key={currency} className={`field ${bad("account_id") ? "!border-bad" : ""}`} id="account_id" name="account_id" defaultValue={initial?.account_id}>
              <AccountOptions accounts={accounts} refused={refused} transfers />
            </select>
            <TransferFirst accounts={accounts} refused={refused} base={currency} />
          </div>
          <PaymentMethodSelect id="method" methods={paymentMethods?.data ?? []} defaultId={initial?.payment_method_id} defaultKind={initial?.method ?? "bank_transfer"}
            canAdd={Boolean(paymentMethods?.can.add) && !demo} invalid={bad("method") || bad("payment_method_id")} />
          <div>
            <label className="field-label" htmlFor="reference">Reference</label>
            <input className="field" id="reference" name="reference" maxLength={100} defaultValue={initial?.reference ?? ""} />
          </div>
          <div className="col-span-full">
            <label className="field-label" htmlFor="note">Note</label>
            <LineText className="field" id="note" name="note" maxLength={300} defaultValue={initial?.note ?? ""} placeholder="For whoever confirms it, such as who approved it" />
          </div>
        </div>
        <p className="mt-3 text-[13px] text-muted">Nothing goes into the books now. When the money has gone out, open the payment and press Confirm: then it is recorded and the bills are marked as paid. Tax withheld and any bank fee are entered then.</p>
      </Card>

      {!demo && (
        <EntryBar>
          <button type="submit" data-entry-main="" className="btn btn-primary min-w-[200px] justify-center" disabled={pending || usable.length === 0 || bills.length === 0}>
            {pending ? "Saving…" : initial ? "Save changes" : "Schedule payment"}
          </button>
        </EntryBar>
      )}
      {usable.length === 0 && <p className="text-sm text-muted">No bank, cash or mobile-money account in {currency}.</p>}
    </form>
  );
}
