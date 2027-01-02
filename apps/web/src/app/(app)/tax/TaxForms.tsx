"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";

import Link from "@/components/Link";
import { useActionState, useRef, useState } from "react";
import type { BankAccount, TaxKind, TaxSettlePreview, TaxWorksheet } from "@/lib/api";
import { entryLabel, sourceHref, sourceLabel, sourceWord } from "@/lib/journal";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { todayIn } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { clearWithheld, fileTaxReturn, settlePreview, settleTaxReturn, undoClearing } from "./actions";
import { MoneyAccountSelect } from "@/components/QuickAdd";
import { MoneyInput } from "@/components/MoneyInput";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** File the return for the period shown: the date it went to the authority and its reference. */
export function FileReturn({ kind, from, to }: { kind: TaxKind; from: string; to: string }) {
  const [state, action, pending] = useActionState(fileTaxReturn, undefined);
  const today = todayIn();
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="period_start" value={from} />
      <input type="hidden" name="period_end" value={to} />
      <div className="flex flex-wrap items-end gap-2.5">
        <div><label className="field-label" htmlFor="filed_on">Filed on</label><DateInput className="field" id="filed_on" name="filed_on" min={to} max={today} defaultValue={today} required /></div>
        <div className="min-w-[220px]">
          <label className="field-label" htmlFor="reference">Authority&apos;s reference</label>
          <input className="field" id="reference" name="reference" maxLength={100} placeholder="The receipt or acknowledgement number" />
        </div>
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Filing…" : "Record as filed"}</button>
      </div>
      <p className="text-[13px] text-muted">
        The figures above are kept with the return as they are now. After this, nothing posts to the tax accounts dated inside the period: a correction goes into a later return.
      </p>
    </ActionForm>
  );
}

/**
 * Settle a filed return: VAT payable against VAT receivable (its input VAT and any credit brought forward), and the rest
 * paid from a bank, wallet or cash account. `due` is what is owed after the credit.
 */
/**
 * Settle a filed return. 172: a withholding return pays only what is still owed on the day chosen. What was paid to
 * the authority after its period (a bill or an expense line, an earlier return's settlement) counts first, oldest
 * debt first, and the form shows it before Save; nothing left to pay, nothing is recorded. VAT and turnover tax pay
 * what the return says is due.
 */
export function SettleReturn({ id, kind, periodEnd, due, preview, banks }:
  { id: string; kind: TaxKind; periodEnd: string; due: string; preview?: TaxSettlePreview | null; banks: BankAccount[] }) {
  const [state, action, pending] = useActionState(settleTaxReturn, undefined);
  const today = todayIn();
  const withholding = kind === "withholding";
  const [shown, setShown] = useState<TaxSettlePreview | null>(withholding ? preview ?? null : null);
  const [asking, setAsking] = useState(false);
  const latest = useRef("");
  const pays = shown ? shown.paid : due;
  const paying = !pays.startsWith("-") && pays !== "0.00";
  const covered = shown?.covered ?? null;
  // A new day, a new figure: what was paid to the authority by then.
  const ask = (date: string) => {
    if (!withholding || date <= periodEnd || date > today) return;
    latest.current = date;
    setAsking(true);
    void settlePreview(id, date).then((p) => { if (p && latest.current === date) setShown(p); }).finally(() => { if (latest.current === date) setAsking(false); });
  };
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <input type="hidden" name="id" value={id} />
      {shown && <SettlePreview p={shown} />}
      <div className="flex flex-wrap items-end gap-2.5">
        <div><label className="field-label" htmlFor="settle_date">Paid on</label><DateInput className="field" id="settle_date" name="date" min={periodEnd} max={today} defaultValue={today} onValue={ask} required /></div>
        {paying && (
          <MoneyAccountSelect className="min-w-[220px]" id="bank_account_id" name="bank_account_id" label="Paid from" accounts={banks} placeholder="Choose…" amount={pays} />
        )}
        <button type="submit" className="btn btn-primary" disabled={pending || asking || covered !== null}>
          {pending ? "Settling…" : covered !== null ? "Nothing left to pay" : paying ? `Record payment of ${pays}` : "Set the input VAT and any credit against it"}
        </button>
      </div>
    </ActionForm>
  );
}

/** 172: what settling a withholding return pays on the day chosen, and the payments after its period that count. */
function SettlePreview({ p }: { p: TaxSettlePreview }) {
  const label = (x: TaxSettlePreview["payments"][number]) => x.source?.number ? sourceLabel(x.source) : `${x.source ? sourceWord({ source: x.source }) : "Journal"} ${entryLabel(x)}`;
  return (
    <div className="grid gap-1.5 text-[13px]" aria-live="polite">
      {p.payments.length > 0 && (
        <>
          <p>Withheld in the period: <b className="num">{formatAmount(p.due)}</b>. Already paid to the tax authority after it, up to <Dt v={p.date} /> (the oldest owed is paid first):</p>
          <ul className="list-disc ps-5">
            {p.payments.map((x) => {
              const href = sourceHref(x.source, x.id);
              return (
                <li key={x.id}>{href ? <Link href={href} className="hover:underline">{label(x)}</Link> : label(x)}, <Dt v={x.date} />: <span className="num">{formatAmount(x.amount)}</span></li>
              );
            })}
          </ul>
          <p>Still owed: <b className="num">{formatAmount(p.still_owed)}</b>.</p>
        </>
      )}
      {p.covered
        ? <p role="status" className="rounded-lg bg-warn-tint px-3 py-2 font-semibold text-warn">{p.covered}</p>
        : <p>Settling pays <b className="num">{formatAmount(p.paid)}</b>{p.paid !== p.due ? <> of the {formatAmount(p.due)} withheld</> : null}.</p>}
    </div>
  );
}

type ClearingAccounts = NonNullable<TaxWorksheet["clearing_accounts"]>;

/**
 * 172: clear tax customers withheld: used against profit tax (to the account it is owed on, Income tax payable) or
 * written off to an expense (a certificate never received, a credit the authority refused). Up to what it holds.
 */
export function ClearWithheld({ held, at, accounts }: { held: string; at: string; accounts: ClearingAccounts }) {
  const [state, action, pending] = useActionState(clearWithheld, undefined);
  const [how, setHow] = useState<"use" | "write_off">("use");
  const [amount, setAmount] = useState(held.startsWith("-") ? "" : held);
  const today = todayIn();
  const list = how === "use" ? accounts.use : accounts.write_off;
  const usual = how === "use" ? accounts.default_use : accounts.default_write_off;
  const typed = amount.replace(/[,\s]/g, "");
  const over = /^\d+(\.\d{1,2})?$/.test(typed) && parse(typed) > parse(held);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <fieldset className="flex flex-wrap gap-4 text-[14px]">
        <legend className="field-label">How</legend>
        <label className="flex items-center gap-2"><input type="radio" data-state="" name="how" value="use" checked={how === "use"} onChange={() => setHow("use")} /> Use against profit tax</label>
        <label className="flex items-center gap-2"><input type="radio" data-state="" name="how" value="write_off" checked={how === "write_off"} onChange={() => setHow("write_off")} /> Write off to an expense</label>
      </fieldset>
      <div className="flex flex-wrap items-end gap-2.5">
        <div><label className="field-label" htmlFor="clear_date">Date</label><DateInput className="field" id="clear_date" name="date" max={today} defaultValue={today} required /></div>
        <div>
          <label className="field-label" htmlFor="clear_amount">Amount</label>
          <MoneyInput wrap="w-[180px]" className={`text-right ${over ? "!border-bad" : ""}`} id="clear_amount" name="amount" required
 value={amount} onChange={(e) => setAmount(e.target.value)} aria-describedby="clear_amount-hint" aria-invalid={over || undefined} />
        </div>
        <div className="min-w-[240px]">
          <label className="field-label" htmlFor="clear_account">{how === "use" ? "The profit tax owed on" : "Expense account"}</label>
          <select className="field" id="clear_account" name="account_id" key={how} defaultValue={usual ?? list[0]?.id ?? ""} required>
            {list.length === 0 && <option value="">No account to choose</option>}
            {list.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
          </select>
        </div>
      </div>
      <p id="clear_amount-hint" className={`text-[13px] ${over ? "font-semibold text-bad" : "text-muted"}`} role={over ? "alert" : undefined}>
        {over ? `At most what it holds: ${formatAmount(held)}.` : <>It held {formatAmount(held)} on <Dt v={at} />; never more than it holds on the day chosen is cleared.</>}
      </p>
      <div className="max-w-[640px]">
        <label className="field-label" htmlFor="clear_note">Note</label>
        <textarea className="field min-h-[56px]" id="clear_note" name="note" required minLength={3} maxLength={300}
          placeholder={how === "use" ? "Set against the profit tax of the 2026 return" : "The customer never gave the certificate"} />
      </div>
      <div><button type="submit" className="btn btn-primary" disabled={pending || over || list.length === 0}>{pending ? "Clearing…" : how === "use" ? "Use against profit tax" : "Write it off"}</button></div>
    </ActionForm>
  );
}

/** 172: undo a clearing: it is reversed on the day given, with a reason, and the tax is back to claim. */
export function UndoClearing({ id, from }: { id: string; from: string }) {
  const [state, action, pending] = useActionState(undoClearing, undefined);
  const today = todayIn();
  return (
    <details className="text-[13px]">
      <summary className="cursor-pointer font-semibold text-primary">Undo</summary>
      <ActionForm action={action} state={state} pending={pending} className="mt-2 grid gap-2">
        <Message state={state} />
        <input type="hidden" name="id" value={id} />
        <div><label className="field-label" htmlFor={`undo_date_${id}`}>Undone on</label><DateInput className="field" id={`undo_date_${id}`} name="date" min={from} max={today} defaultValue={today} required /></div>
        <div><label className="field-label" htmlFor={`undo_reason_${id}`}>Reason</label><input className="field" id={`undo_reason_${id}`} name="reason" required minLength={3} maxLength={300} /></div>
        <div><button type="submit" className="btn" disabled={pending}>{pending ? "Undoing…" : "Undo the clearing"}</button></div>
      </ActionForm>
    </details>
  );
}
