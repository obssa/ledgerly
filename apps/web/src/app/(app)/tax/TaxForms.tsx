"use client";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";

import { useActionState, useState } from "react";
import type { BankAccount, TaxKind, TaxWorksheet } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { todayIn } from "@/lib/dates";
import type { FormState } from "@/lib/forms";
import { clearWithheld, fileTaxReturn, settleTaxReturn, undoClearing } from "./actions";
import { MoneyAccountSelect } from "@/components/QuickAdd";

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
export function SettleReturn({ id, periodEnd, due, banks }: { id: string; periodEnd: string; due: string; banks: BankAccount[] }) {
  const [state, action, pending] = useActionState(settleTaxReturn, undefined);
  const today = todayIn();
  const paying = !due.startsWith("-") && due !== "0.00";
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap items-end gap-2.5">
        <div><label className="field-label" htmlFor="settle_date">Paid on</label><DateInput className="field" id="settle_date" name="date" min={periodEnd} max={today} defaultValue={today} required /></div>
        {paying && (
          <MoneyAccountSelect className="min-w-[220px]" id="bank_account_id" name="bank_account_id" label="Paid from" accounts={banks} placeholder="Choose…" amount={due} />
        )}
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Settling…" : paying ? `Record payment of ${due}` : "Set the input VAT and any credit against it"}</button>
      </div>
    </ActionForm>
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
          <input className={`field num w-[140px] text-right ${over ? "!border-bad" : ""}`} id="clear_amount" name="amount" inputMode="decimal" required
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
