"use client";
import { ActionForm } from "@/components/ActionForm";
import { EntryBar } from "@/components/entry/EntryBar";
import { DateInput } from "@/components/DateInput";

import { useActionState, useState } from "react";
import type { BankAccount, TransactionDraftDetail, TransferDetail } from "@/lib/api";
import { transferFields } from "@/lib/transfers";
import { field } from "@/lib/transactionDrafts";
import type { FormState } from "@/lib/forms";
import { createBankAccount, saveBankAccount, transferMoney } from "./actions";
import { todayIn } from "@/lib/dates";
import { treeLabel } from "@/lib/accountTree";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import { AccountOptions } from "@/components/AccountOptions";
import { AcknowledgedFields } from "@/components/ConfirmEdit";
import type { AckKind } from "@/lib/editWarnings";
import { afterCurrencyChange, currencyChoices, currencyInName, currencyNote, mainAccountsFor, movedNote } from "@/lib/bankAccountForm";
import { LineText } from "@/components/LineText";
import { transferStart } from "@/lib/transferFirst";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

function Field({ name, label, type = "text", defaultValue = "", hint, required, invalid }: { name: string; label: string; type?: string; defaultValue?: string; hint?: string; required?: boolean; invalid?: boolean }) {
  return (
    <div>
      <label className="field-label" htmlFor={name}>{label}</label>
      {type === "date" ? <DateInput className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} defaultValue={defaultValue} required={required} aria-describedby={hint ? `${name}-hint` : undefined} /> : (
        <input className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} type={type} defaultValue={defaultValue} required={required} aria-describedby={hint ? `${name}-hint` : undefined} />)}
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
    </div>
  );
}

const KINDS: Record<string, string> = { bank: "Bank account", mobile_money: "Mobile-money wallet", cash: "Cash box or petty cash" };

/**
 * A new bank, wallet or cash account, in any currency: chosen first, the company's own unless changed. A currency the
 * company does not work in yet is turned on as the account opens, by an owner or admin (canTurnOn); others are told who
 * can. It may sit under another account of the same kind and currency (a savings account under the current account),
 * and then takes the code beside it (1100: 11001, 11002); at the top of the chart it takes the next code in its kind's
 * range. A sub-account keeps its main account's currency, so changing the currency away from the main account chosen
 * puts it at the top of the chart and says why. The code is shown before saving. Only the chosen kind's details are
 * asked: bank, account number and branch for a bank; provider and wallet number for a wallet; the float for a cash box.
 * Opened from the chart (fromChart), it goes back to the chart once saved.
 */
export function NewBankAccount({ base, currencies, allCurrencies = [], canTurnOn = false, accounts, nextCodes = {}, name, kind: firstKind, currency: firstCurrency, fromChart = false }: {
  base: string; currencies: string[]; allCurrencies?: string[]; canTurnOn?: boolean; accounts: BankAccount[]; nextCodes?: Record<string, string | null>;
  name?: string; kind?: string; currency?: string; fromChart?: boolean;
}) {
  const [state, action, pending] = useActionState(createBankAccount, undefined);
  const bad = (n: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === n || k.startsWith(`${n}.`)));
  const [kind, setKind] = useState(firstKind && Object.hasOwn(KINDS, firstKind) ? firstKind : "bank");
  const choices = currencyChoices(base, currencies, allCurrencies);
  const known = [choices.base, ...choices.on, ...choices.others];
  // The one asked for, else one the name already says (a name from the chart like "CBE 1000123456788-USD"), else the company's.
  const [currency, setCurrency] = useState(firstCurrency && known.includes(firstCurrency) ? firstCurrency : currencyInName(name, base, known) ?? base);
  const [parentId, setParentId] = useState("");
  const [moved, setMoved] = useState<BankAccount | null>(null);
  // Main accounts of the kind, in the chosen currency; Undeposited funds is never one (it is not in `accounts`, and the
  // API refuses it).
  const parents = mainAccountsFor(accounts, kind, currency, base);
  const parent = parents.find((a) => a.id === parentId);
  const code = parent ? parent.next_sub_code : nextCodes[kind];
  const note = currencyNote(currency, base, choices.on, canTurnOn);
  const changeCurrency = (next: string) => {
    const after = afterCurrencyChange(parent, next, base);
    setCurrency(next);
    setParentId(after.parentId);
    setMoved(after.moved);
  };
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
      <div className="col-span-full"><Message state={state} /></div>
      {fromChart && <input type="hidden" name="from" value="chart" />}
      <Field name="name" label="Name" defaultValue={name ?? ""} required invalid={bad("name")} hint="For example: CBE Bole current account" />
      <div>
        <label className="field-label" htmlFor="kind">Kind</label>
        <select className="field" id="kind" name="kind" required value={kind} onChange={(e) => { setKind(e.target.value); setParentId(""); setMoved(null); }}>
          {Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="currency">Currency</label>
        <select className={`field ${bad("currency") || note?.refused ? "!border-bad" : ""}`} id="currency" name="currency" value={currency}
          onChange={(e) => changeCurrency(e.target.value)} aria-describedby="currency-hint">
          <option value={choices.base}>{choices.base} (the company&apos;s currency)</option>
          {choices.on.length > 0 && <optgroup label="In use">{choices.on.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>}
          {choices.others.length > 0 && (
            <optgroup label={canTurnOn ? "Turn on and use" : "Not turned on yet"}>{choices.others.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
          )}
        </select>
        <p id="currency-hint" role={note?.refused ? "alert" : undefined} className={`mt-1.5 text-[13px] ${note?.refused ? "font-semibold text-bad" : "text-muted"}`}>
          {note?.text ?? "The currency the bank keeps this account in. It cannot change once the account has entries."}
        </p>
      </div>
      <div>
        <label className="field-label" htmlFor="parent_id">Sub-account of</label>
        <select className={`field ${bad("parent_id") ? "!border-bad" : ""}`} id="parent_id" name="parent_id" value={parentId}
          onChange={(e) => { setParentId(e.target.value); setMoved(null); }} aria-describedby="parent_id-hint">
          <option value="">None (a main account)</option>
          <AccountOptions accounts={parents} />
        </select>
        <p id="parent_id-hint" className="mt-1.5 text-[13px] text-muted">
          {moved ? movedNote(moved, currency, base)
            : parents.length === 0 && currency !== base ? `No ${KINDS[kind].toLowerCase()} in ${currency} yet: this one is a main account.`
            : `A savings account under its current account, a till under the shop's cash. Only accounts in ${currency} are listed.`}
        </p>
      </div>
      <div data-assist="new-account-code">
        <span className="field-label">Code</span>
        <p className="num py-2 text-[14px] font-semibold" aria-describedby="code-hint">{code ?? "None free"}</p>
        <p id="code-hint" className="mt-1 text-[13px] text-muted">
          {code === null || code === undefined ? (parent ? `No sub-account code left beside ${parent.code}.` : "No code left in this kind's range: re-code an account in the chart.")
            : parent ? `Beside ${parent.code} ${parent.name}. You can re-code it in the chart later.` : "The next free one for this kind. You can re-code it in the chart later."}
        </p>
      </div>
      {kind === "bank" && <>
        <Field name="bank_details.bank_name" label="Bank" />
        <Field name="bank_details.account_number" label="Account number" invalid={bad("bank_details")} />
        <Field name="bank_details.branch" label="Branch" />
      </>}
      {kind === "mobile_money" && <>
        <Field name="bank_details.provider" label="Wallet provider" hint="telebirr, M-PESA, CBE Birr" />
        <Field name="bank_details.wallet_number" label="Wallet number" type="tel" invalid={bad("bank_details")} />
      </>}
      {kind === "cash" && <Field name="float_amount" label="Float" invalid={bad("float_amount")} hint="For petty cash kept at a fixed amount: what it is topped up to. Leave empty for none." />}
      <div className="col-span-full"><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Opening…" : "Open account"}</button></div>
    </ActionForm>
  );
}

export function EditBankAccount({ account }: { account: BankAccount }) {
  const [state, action, pending] = useActionState(saveBankAccount, undefined);
  const d = account.bank_details ?? {};
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
      <div className="col-span-full"><Message state={state} /></div>
      <input type="hidden" name="id" value={account.id} />
      <Field name="name" label="Name" defaultValue={account.name} required />
      <Field name="bank_details.bank_name" label="Bank" defaultValue={d.bank_name ?? ""} />
      <Field name="bank_details.account_number" label="Account number" defaultValue={d.account_number ?? ""} />
      <Field name="bank_details.branch" label="Branch" defaultValue={d.branch ?? ""} />
      <Field name="bank_details.provider" label="Wallet provider" defaultValue={d.provider ?? ""} />
      <Field name="bank_details.wallet_number" label="Wallet number" type="tel" defaultValue={d.wallet_number ?? ""} />
      <p className="col-span-full text-[13px] text-muted">A change of bank details is recorded in the audit log with the old and new details.</p>
      <div className="col-span-full"><button type="submit" className="btn" disabled={pending}>Save</button></div>
    </ActionForm>
  );
}

export function ArchiveBankAccount({ account }: { account: BankAccount }) {
  const [state, action, pending] = useActionState(saveBankAccount, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="id" value={account.id} />
      <input type="hidden" name="is_active" value={account.is_active ? "false" : "true"} />
      <button type="submit" className="btn" disabled={pending}>{account.is_active ? "Archive account" : "Restore account"}</button>
    </ActionForm>
  );
}

/**
 * A transfer between two of the company's money accounts. Across currencies: what arrived, at the day's rate unless given.
 * Save draft keeps it to finish later (E2); a draft opens here again (`draft`) with what was saved. With `editing`, a
 * posted transfer is edited (148): the form opens as the transfer stands, asks why, and saves it under its number.
 */
export function TransferMoney({ accounts, base, draft, editing, acknowledged = [], asked, entry = false }: {
  /** Without balances for someone who may not see them (160): the lines under From and To then say nothing. */
  accounts: (Omit<BankAccount, "balance" | "balance_base"> & { balance?: string; balance_base?: string })[]; base: string; draft?: TransactionDraftDetail | null; editing?: TransferDetail | null;
  /** What the person confirmed in the pop-up on the transfer's page before coming to edit it (sent with the save). */
  acknowledged?: AckKind[];
  /** The accounts a new transfer opens with, from the address. */
  asked?: { from: string | null; to: string | null };
  /** On its own page (new or edit): an entry page, with the save bar (components/entry). Not in the Banking page's panel. */
  entry?: boolean;
}) {
  const [state, action, pending] = useActionState(transferMoney, undefined);
  const today = todayIn();
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const stands = editing ? transferFields(editing) : null;
  const saved = (n: string) => (stands ? stands[n] : field(draft?.payload, n));
  const has = (id: string | undefined) => (id && accounts.some((a) => a.id === id) ? id : undefined);
  const start = transferStart(accounts, asked ?? {}, base);
  const [fromId, setFromId] = useState(has(saved("from_account_id")) ?? start.from);
  const [toId, setToId] = useState(has(saved("to_account_id")) ?? start.to);
  const from = accounts.find((a) => a.id === fromId);
  const to = accounts.find((a) => a.id === toId);
  const across = Boolean(from && to && from.currency !== to.currency);
  const foreign = [from?.currency, to?.currency].find((c) => c && c !== base);
  // Dollars to euros: each currency at its own rate, in an entry of its own.
  const twoForeign = Boolean(from && to && from.currency !== base && to.currency !== base && from.currency !== to.currency);
  const label = (a: Pick<BankAccount, "currency"> & Parameters<typeof treeLabel>[0]) => `${treeLabel(a)}${a.currency !== base ? ` (${a.currency})` : ""}`;
  return (
    // A reopened draft shows what was saved, not what this browser kept of an unfinished transfer.
    <ActionForm action={action} state={state} pending={pending} draft={!draft && !editing}
      // Opened for these accounts: an unfinished transfer between others is kept apart, not put back over them.
      draftId={asked?.from || asked?.to ? `${asked.from ?? ""}>${asked.to ?? ""}` : undefined} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-start gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      {editing && <>
        <input type="hidden" name="transfer_id" value={editing.id} />
        <input type="hidden" name="lock_version" value={editing.lock_version} />
        <AcknowledgedFields kinds={acknowledged} />
      </>}
      {draft && <>
        <input type="hidden" name="draft_id" value={draft.id} />
        <input type="hidden" name="draft_version" value={draft.lock_version} />
      </>}
      <div>
        <label className="field-label" htmlFor="from_account_id">From</label>
        <select className={`field ${bad("from_account_id") ? "!border-bad" : ""}`} id="from_account_id" name="from_account_id" value={fromId} required onChange={(e) => setFromId(e.target.value)}>
          <AccountOptions accounts={accounts} label={label} />
        </select>
        <AccountBalanceHint accounts={accounts} selectId="from_account_id" amountName="amount" direction="out" />
      </div>
      <div>
        <label className="field-label" htmlFor="to_account_id">To</label>
        <select className={`field ${bad("to_account_id") ? "!border-bad" : ""}`} id="to_account_id" name="to_account_id" value={toId} required onChange={(e) => setToId(e.target.value)}>
          <AccountOptions accounts={accounts} label={label} />
        </select>
        <AccountBalanceHint accounts={accounts} selectId="to_account_id" amountName={across ? "amount_received" : "amount"} direction="in" />
      </div>
      <Field name="amount" label={`Amount sent${from ? ` (${from.currency})` : ""}`} defaultValue={saved("amount")} required invalid={bad("amount")} />
      {across && <Field name="amount_received" label={`Amount received${to ? ` (${to.currency})` : ""}`} defaultValue={saved("amount_received")} invalid={bad("amount_received")} />}
      {(across || foreign) && <Field name="fx_rate" label={`Rate (${base} per ${twoForeign ? from?.currency : foreign ?? ""})`} defaultValue={saved("fx_rate")} invalid={bad("fx_rate")} hint="Leave empty for the day's rate" />}
      {twoForeign && <Field name="fx_rate_to" label={`Rate (${base} per ${to?.currency})`} defaultValue={saved("fx_rate_to")} invalid={bad("fx_rate_to")} hint="Leave empty for the day's rate" />}
      <Field name="fee" label={`Fee${from ? ` (${from.currency})` : ""}`} defaultValue={saved("fee")} />
      <Field name="date" label="Date" type="date" defaultValue={saved("date") ?? today} required invalid={bad("date")} />
      <Field name="memo" label="Memo" defaultValue={saved("memo")} />
      {across && <p className="col-span-full text-[13px] text-muted">Both sides are valued at the rate of the day; what the bank kept in its rate is booked as an exchange gain or loss.</p>}
      {editing && (
        <div className="col-span-full">
          <label className="field-label" htmlFor="reason">Reason for the change</label>
          <LineText className={`field ${bad("reason") ? "!border-bad" : ""}`} id="reason" name="reason" required minLength={3} maxLength={500} aria-describedby="reason-hint" />
          <p id="reason-hint" className="mt-1.5 text-[13px] text-muted">Kept in the history of transfer {editing.number} with the version before.</p>
        </div>
      )}
      {(() => {
        const buttons = editing ? <button type="submit" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button> : <>
          {/* E2: kept to finish later; it moves no money until it is posted. */}
          <button type="submit" name="intent" value="draft" formNoValidate className="btn" disabled={pending}>Save draft</button>
          <button type="submit" name="intent" value="post" data-entry-main="" className="btn btn-primary" disabled={pending}>{pending ? "Posting…" : "Transfer"}</button>
        </>;
        return entry ? <EntryBar>{buttons}</EntryBar> : <div className="col-span-full flex flex-wrap gap-2">{buttons}</div>;
      })()}
    </ActionForm>
  );
}
