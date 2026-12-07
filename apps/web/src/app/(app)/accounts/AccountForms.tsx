"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState, useState } from "react";
import type { ChartAccount } from "@/lib/api";
import { KIND_LABELS, TYPE_LABELS, type AccountType } from "@/lib/chart";
import type { FormState } from "@/lib/forms";
import { addAccount, addIndustryAccounts, addStandardAccounts, changeAccount } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { treeLabel } from "@/lib/accountTree";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}


/** Only money owed or held can be in another currency: income, expenses and equity are in the company's. */
const CAN_BE_FOREIGN: AccountType[] = ["asset", "liability"];

/**
 * The currency an account is kept in. A sub-account is in its parent's (shown, not chosen); one with entries or
 * sub-accounts keeps the one it has (shown with the reason). Sent only when it can be chosen.
 */
function CurrencyField({ id, base, currencies, value, parent, locked, invalid, error }: {
  id: string; base: string; currencies: string[]; value: string; parent?: ChartAccount; locked?: string; invalid?: boolean; error?: string;
}) {
  const fixed = parent ? (parent.currency ?? base) : null;
  const hint = parent ? `As ${parent.code} ${parent.name}: a sub-account is kept in its parent's currency.` : locked;
  return (
    <div>
      <label className="field-label" htmlFor={id}>Currency</label>
      {fixed !== null || locked ? (
        <input className="field" id={id} value={fixed ?? value} readOnly aria-describedby={`${id}-hint`} />
      ) : (
        <select className={`field ${invalid ? "!border-bad" : ""}`} id={id} name="currency" defaultValue={value} aria-describedby={`${id}-hint`}>
          <option value={base}>{base} (the company&apos;s currency)</option>
          {currencies.filter((c) => c !== base).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      )}
      {error ? <p className="mt-1 text-[12px] font-semibold text-bad">{error}</p>
        : hint ? <p id={`${id}-hint`} className="mt-1 text-[12px] text-muted">{hint}</p> : null}
    </div>
  );
}

/** Module 1: add the accounts of an industry template that the chart lacks. */
export function AddIndustryAccounts({ industry, count }: { industry: string; count: number }) {
  const [state, action, pending] = useActionState(addIndustryAccounts, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <input type="hidden" name="industry" value={industry} />
      <button type="submit" className="btn btn-primary" disabled={pending || count === 0}>
        {pending ? "Adding…" : count === 0 ? "Nothing to add" : `Add ${count} account${count === 1 ? "" : "s"}`}
      </button>
    </ActionForm>
  );
}

/** Add the standard chart's accounts that the chart lacks (a company that began with its own chart). */
export function AddStandardAccounts({ count }: { count: number }) {
  const [state, action, pending] = useActionState<FormState | undefined, FormData>(addStandardAccounts, undefined);
  return (
    <ActionForm action={action} state={state} pending={pending}>
      <Message state={state} />
      <button type="submit" className="btn btn-primary" disabled={pending || count === 0}>
        {pending ? "Adding…" : count === 0 ? "Nothing to add" : `Add ${count} account${count === 1 ? "" : "s"}`}
      </button>
    </ActionForm>
  );
}

/**
 * Add an account: its code, name, type, kind, the account it sits under, if any, and (an asset or liability, when the
 * company works in other currencies) the currency it is kept in.
 */
export function AddAccount({ accounts, kinds, base, currencies = [] }: {
  accounts: ChartAccount[]; kinds: Record<string, string[]>; base?: string; currencies?: string[];
}) {
  const [state, action, pending] = useActionState(addAccount, undefined);
  const [type, setType] = useState<AccountType>("expense");
  const [parentId, setParentId] = useState("");
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const parents = accounts.filter((a) => a.type === type && a.is_active && (a.depth ?? 0) < 3);
  const parent = parents.find((a) => a.id === parentId);
  // Under a bank, wallet or cash account, an account is one of its kind (a savings account under the current account).
  const moneyParent = parent?.is_money && parent.kind ? parent : undefined;
  const foreign = Boolean(base) && CAN_BE_FOREIGN.includes(type) && (currencies.some((c) => c !== base) || Boolean(parent?.currency && parent.currency !== base));
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      <div>
        <label className="field-label" htmlFor="code">Code</label>
        <input className={`field num ${bad("code") ? "!border-bad" : ""}`} id="code" name="code" maxLength={20} placeholder="6150" required />
      </div>
      <div>
        <label className="field-label" htmlFor="name">Name</label>
        <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="name" name="name" maxLength={120} required />
      </div>
      <div>
        <label className="field-label" htmlFor="type">Type</label>
        <select className="field" id="type" name="type" value={type} required onChange={(e) => { setType(e.target.value as AccountType); setParentId(""); }}>
          {(Object.keys(TYPE_LABELS) as AccountType[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
        </select>
      </div>
      {moneyParent ? (
        <div>
          <span className="field-label">Kind</span>
          <p className="py-2 text-[14px]">{KIND_LABELS[moneyParent.kind ?? ""] ?? moneyParent.kind}, as {moneyParent.name}</p>
        </div>
      ) : (
        <div>
          <label className="field-label" htmlFor="kind">Kind</label>
          <select className={`field ${bad("kind") ? "!border-bad" : ""}`} id="kind" name="kind" key={type} defaultValue="">
            <option value="">General</option>
            {(kinds[type] ?? []).map((k) => <option key={k} value={k}>{KIND_LABELS[k] ?? k}</option>)}
          </select>
        </div>
      )}
      <div>
        <label className="field-label" htmlFor="parent_id">Under</label>
        <select className={`field ${bad("parent_id") ? "!border-bad" : ""}`} id="parent_id" name="parent_id" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">Top level</option>
          <AccountOptions accounts={parents} all={accounts} label={(a) => `${treeLabel(a)}${base && a.currency && a.currency !== base ? ` (${a.currency})` : ""}`} />
        </select>
      </div>
      {foreign && base && (
        <CurrencyField id="currency" key={`c-${type}-${parentId}`} base={base} currencies={currencies} value={base} parent={parent}
          invalid={bad("currency")} error={state?.fields?.currency?.[0]} />
      )}
      <div><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add account"}</button></div>
      <p className="col-span-full text-[13px] text-muted">Bank, wallet and cash accounts are opened under Banking and cash; an account added under one of them is one of its kind.</p>
    </ActionForm>
  );
}

/**
 * Change an account: name, code, kind, where it sits and its currency; archive it when it holds nothing. Under a bank,
 * wallet or cash account the kind is that account's, shown and not chosen: saving makes the account one of its kind.
 */
export function EditAccount({ account, accounts, kinds, base, currencies = [] }: {
  account: ChartAccount; accounts: ChartAccount[]; kinds: Record<string, string[]>; base?: string; currencies?: string[];
}) {
  const [state, action, pending] = useActionState(changeAccount, undefined);
  const [archiveState, archive, archiving] = useActionState(changeAccount, undefined);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const mine = account.currency ?? base;
  // A sub-account is in its parent's currency: only accounts in this one's are offered to sit under.
  // The one it sits under now stays choosable even when archived, so saving does not move it.
  const parents = accounts.filter((a) => a.type === account.type && (a.is_active || a.id === account.parent_id) && a.id !== account.id && (a.depth ?? 0) < 3
    && (!base || (a.currency ?? base) === mine));
  const children = accounts.some((a) => a.parent_id === account.id);
  const parent = accounts.find((a) => a.id === account.parent_id);
  const [parentId, setParentId] = useState(account.parent_id ?? "");
  const chosen = accounts.find((a) => a.id === parentId);
  const moneyParent = !account.is_system && chosen?.is_money && chosen.kind ? chosen : undefined;
  const showCurrency = Boolean(base) && CAN_BE_FOREIGN.includes(account.type) && (currencies.some((c) => c !== base) || mine !== base);
  const locked = account.is_money ? "Set when the account was opened under Banking and cash."
    : account.is_system ? `A system account: kept in ${base}.`
    : account.has_entries ? `It has entries in ${mine}: its currency stays. Open a new account for another currency.`
    : children ? `It has sub-accounts in ${mine}: move them first to change it.`
    : undefined;
  return (
    <div className="grid gap-5">
      <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-end gap-3">
        <div className="col-span-full"><Message state={state} /></div>
        <input type="hidden" name="id" value={account.id} />
        <div>
          <label className="field-label" htmlFor="code">Code</label>
          <input className={`field num ${bad("code") ? "!border-bad" : ""}`} id="code" name="code" maxLength={20} defaultValue={account.code} required />
        </div>
        <div>
          <label className="field-label" htmlFor="name">Name</label>
          <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="name" name="name" maxLength={120} defaultValue={account.name} required />
        </div>
        {moneyParent ? (
          <div>
            <span className="field-label">Kind</span>
            <p className="py-2 text-[14px]">{KIND_LABELS[moneyParent.kind ?? ""] ?? moneyParent.kind}, as {moneyParent.name}</p>
          </div>
        ) : !account.is_system && !account.is_money && (
          <div>
            <label className="field-label" htmlFor="kind">Kind</label>
            <select className={`field ${bad("kind") ? "!border-bad" : ""}`} id="kind" name="kind" defaultValue={account.kind ?? ""}>
              <option value="">General</option>
              {(kinds[account.type] ?? []).map((k) => <option key={k} value={k}>{KIND_LABELS[k] ?? k}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="field-label" htmlFor="parent_id">Under</label>
          <select className={`field ${bad("parent_id") ? "!border-bad" : ""}`} id="parent_id" name="parent_id" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Top level</option>
            {/* This account is not offered, but still heads its own sub-accounts. */}
            <AccountOptions accounts={parents} all={accounts} />
          </select>
        </div>
        {showCurrency && base && mine && (
          <CurrencyField id="currency" base={base} currencies={currencies} value={mine} parent={locked ? undefined : parent} locked={locked}
            invalid={bad("currency")} error={state?.fields?.currency?.[0]} />
        )}
        <div><button type="submit" className="btn btn-primary" disabled={pending}>Save</button></div>
      </ActionForm>
      {!account.is_system && (
        <ActionForm action={archive} state={archiveState} pending={archiving} className="flex flex-wrap items-center gap-3">
          <Message state={archiveState} />
          <input type="hidden" name="id" value={account.id} />
          <input type="hidden" name="is_active" value={account.is_active ? "false" : "true"} />
          <button type="submit" className="btn" disabled={archiving}>{account.is_active ? "Archive account" : "Restore account"}</button>
          {account.is_active && <span className="text-[13px] text-muted">Only an account that holds nothing, with nothing active under it, is archived. Accounts are never deleted.</span>}
        </ActionForm>
      )}
    </div>
  );
}
