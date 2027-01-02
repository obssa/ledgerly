"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { applyCreditToOwed } from "@/app/(app)/open-items-actions";
import { applyTotals, itemHref, itemLabel, spreadCredit, targetsFor, targetType, type OpenItemLine, type PartyOpenItems } from "@/lib/applications";
import { todayIn } from "@/lib/dates";
import { formatAmount, formatMoney } from "@/lib/format";

/**
 * 141: the credits a customer holds, or the company holds with a supplier (credit notes or supplier credits, payments
 * with a part not applied, credits by journal), each applied to what is owed with one button. Applying moves no money
 * and posts nothing but an exchange difference in a foreign currency; each application is undone on its own from the
 * page of either side.
 */
export function CreditsAvailable({ items }: { items: PartyOpenItems }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const payable = items.side === "payable";
  const credits = items.credits.filter((c) => c.open !== "0.00");
  if (credits.length === 0) return null;
  const chosen = credits.find((c) => c.id === openId) ?? null;

  return (
    <Card className="mb-4 !p-2" label="Credits available">
      <div className="px-3 pb-1 pt-2">
        <h2 className="text-[15px] font-bold">Credits available</h2>
        <p className="mt-1 text-[13px] text-muted">
          {payable
            ? "Supplier credits, advances and amounts paid by journal that are not applied yet. Use them on the bills first; pay only what is left."
            : "Credit notes, payments and credits by journal that are not applied yet. Use them on the invoices first; the customer pays only what is left."}
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr><th scope="col">Credit</th><th scope="col">Date</th><th scope="col" className="!text-right">Not applied</th><th scope="col"><span className="sr-only">Apply</span></th></tr>
          </thead>
          <tbody>
            {credits.map((c) => {
              const href = itemHref(c);
              return (
                <tr key={c.id} className={c.id === openId ? "bg-brand-tint/40" : ""}>
                  <td className="num font-semibold">{href ? <Link href={href} className="hover:underline">{itemLabel(c)}</Link> : itemLabel(c)}{c.memo ? <span className="ml-2 font-normal text-muted">{c.memo}</span> : null}</td>
                  <td className="num"><Dt v={c.date} /></td>
                  <td className="num text-right">{formatMoney(c.open, c.currency)}</td>
                  <td className="text-right">
                    {items.can.apply && (
                      <button type="button" className="btn" aria-expanded={c.id === openId} onClick={() => setOpenId(c.id === openId ? null : c.id)}>
                        {c.id === openId ? "Close" : "Apply"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {chosen && <ApplyOne key={`${chosen.id}-${chosen.open}`} credit={chosen} owed={targetsFor(chosen, items.owed, items.can.apply_journals)} payable={payable} onDone={() => setOpenId(null)} />}
    </Card>
  );
}

/** One credit over what is owed: spread oldest first to begin with, each amount changed by hand. */
function ApplyOne({ credit, owed, payable, onDone }: { credit: OpenItemLine; owed: OpenItemLine[]; payable: boolean; onDone: () => void }) {
  const [state, action, pending] = useActionState(applyCreditToOwed, undefined);
  const [amounts, setAmounts] = useState<string[]>(() => spreadCredit(credit.open, owed.map((o) => o.open)));
  const totals = applyTotals(credit.open, amounts);
  const today = todayIn();
  const over = totals.left.startsWith("-");
  // Never before the credit's own date or the date of what it settles.
  const earliest = owed.reduce((d, o, i) => (amounts[i]?.trim() && o.date > d ? o.date : d), credit.date);

  return (
    <div className="border-t border-line px-3 pb-3 pt-3">
      <h3 className="text-[15px] font-bold">Apply {itemLabel(credit)}: <span className="num">{formatMoney(credit.open, credit.currency)}</span></h3>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      {owed.length === 0 ? (
        <p className="mt-2 text-sm text-muted">
          Nothing is owed in {credit.currency} to apply it to. {payable ? "The credit waits for the next bill." : "The credit stays on the customer's account."}
        </p>
      ) : (
        <ActionForm action={action} state={state} pending={pending} draft={false} className="mt-2 flex flex-col gap-3">
          <input type="hidden" name="credit_type" value={credit.kind} />
          <input type="hidden" name="credit_id" value={credit.id} />
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">{payable ? "Owed to the supplier" : "Owed by the customer"}</th><th scope="col">Date</th><th scope="col">Due date</th><th scope="col" className="!text-right">Open balance ({credit.currency})</th><th scope="col" className="!text-right">Apply ({credit.currency})</th></tr>
              </thead>
              <tbody>
                {owed.map((o, i) => (
                  <tr key={o.id}>
                    <td className="num font-semibold">{itemLabel(o)}{o.kind === "journal" && o.memo ? <span className="ml-2 font-normal text-muted">{o.memo}</span> : null}</td>
                    <td className="num"><Dt v={o.date} /></td>
                    <td className="num"><Dt v={o.due_date} /></td>
                    <td className="num text-right">{formatAmount(o.open)}</td>
                    <td className="text-right">
                      <input aria-label={`Apply to ${itemLabel(o)}`} inputMode="decimal" className="field num ml-auto w-[130px] text-right" name={`apply:${targetType(o)}:${o.id}`}
                        value={amounts[i] ?? ""} onChange={(e) => setAmounts((a) => a.map((v, j) => (j === i ? e.target.value : v)))} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-end gap-4">
            <div>
              <label className="field-label" htmlFor="apply_date">Date applied</label>
              <DateInput className="field" id="apply_date" name="date" defaultValue={today < earliest ? earliest : today} min={earliest} max={today} required />
            </div>
            <dl className="flex gap-5 text-sm">
              <div><dt className="text-muted">Applied</dt><dd className="num font-semibold">{formatMoney(totals.applied, credit.currency)}</dd></div>
              <div><dt className="text-muted">Credit left</dt><dd className={`num font-semibold ${over ? "text-bad" : ""}`}>{formatMoney(totals.left, credit.currency)}</dd></div>
            </dl>
            <div className="ml-auto flex flex-wrap gap-2">
              <button type="button" className="btn" onClick={() => setAmounts(spreadCredit(credit.open, owed.map((o) => o.open)))}>Oldest first</button>
              <button type="button" className="btn" onClick={onDone}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={pending || over || totals.applied === "0.00"}>{pending ? "Applying…" : "Apply credit"}</button>
            </div>
          </div>
          {over && <p role="alert" className="text-[13px] font-semibold text-bad">More is typed than the credit has left.</p>}
        </ActionForm>
      )}
    </div>
  );
}
