"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState, useState } from "react";
import type { BankAccount, ChartAccount } from "@/lib/api";
import { bankingFormLink, GENERAL_NOTE, kindLabel, levelsBelow, looksLikeBankAccount, moveRefusal, TYPE_LABELS, type AccountType } from "@/lib/chart";
import Link from "@/components/Link";
import type { FormState } from "@/lib/forms";
import { addAccount, addIndustryAccounts, addStandardAccounts, changeAccount, makeMoneyAccount } from "./actions";
import { AccountOptions } from "@/components/AccountOptions";
import { treeLabel } from "@/lib/accountTree";
import { canBeMarked } from "@/lib/payingAccounts";
import { FieldButton } from "@/components/FieldButton";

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

/** The main accounts no sub-account goes under, by id, with why (the chart's no_sub_accounts). */
type Refused = { id: string; reason: string }[];

/**
 * The kind (135). Under a main account with a kind it is that kind, shown and not chosen ("Fixed asset, as 1500
 * Property and equipment"); at the top of the chart or under a General account it is chosen from the list, and the line
 * under it says what the chosen kind does. `current` is the kind the account has now (Edit), when it differs.
 */
function KindField({ id, from, current, options, value, onChange, notes, invalid }: {
  id: string; from?: ChartAccount; current?: string | null; options: string[]; value: string; onChange: (kind: string) => void;
  notes: Record<string, string>; invalid?: boolean;
}) {
  if (from?.kind) {
    return (
      <div>
        <span className="field-label">Kind</span>
        <p className="py-2 text-[14px]">{kindLabel(from.kind)}, as {from.code} {from.name}</p>
        {current !== undefined && current !== from.kind
          ? <p className="mt-1 text-[12px] font-semibold text-bad">Now {kindLabel(current)}. Saved here it takes this kind, if it can: see Needs attention on the chart.</p>
          : <p className="mt-1 text-[12px] text-muted">A sub-account takes the kind of its main account.</p>}
      </div>
    );
  }
  const note = value ? notes[value] : GENERAL_NOTE;
  return (
    <div>
      <label className="field-label" htmlFor={id}>Kind</label>
      <select className={`field ${invalid ? "!border-bad" : ""}`} id={id} name="kind" value={value} onChange={(e) => onChange(e.target.value)}
        aria-describedby={note ? `${id}-note` : undefined}>
        <option value="">General</option>
        {options.map((k) => <option key={k} value={k}>{kindLabel(k)}</option>)}
      </select>
      {note && <p id={`${id}-note`} className="mt-1 text-[12px] text-muted">{note}</p>}
    </div>
  );
}

/**
 * "Can pay bills" (152): an owner or admin ticks it on a balance sheet account bills are sometimes paid with, such as
 * Owner's capital or a loan, and it joins Paid from. The hidden field says the tick was shown, so unticked is sent too.
 */
function PaysBillsField({ value = false, invalid }: { value?: boolean; invalid?: boolean }) {
  return (
    <div className="col-span-full">
      <input type="hidden" name="pays_bills_shown" value="1" />
      <label className={`flex items-center gap-2.5 text-sm font-semibold ${invalid ? "text-bad" : ""}`}>
        <input type="checkbox" className="size-4" name="pays_bills" defaultChecked={value} aria-describedby="pays-bills-note" /> Can pay bills
      </label>
      <p id="pays-bills-note" className="mt-1 text-[12px] text-muted">
        Offered in Paid from when you pay suppliers&apos; bills, beside your bank, wallet and cash accounts. Use it when no money leaves your
        bank: an owner pays a bill from their own pocket, or a lender pays the supplier for you.
      </p>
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
 * Where a bank, wallet or cash account is opened: Banking and cash, with the name typed so far. Someone who cannot
 * manage Banking is told who can.
 */
function ToBanking({ name, canBanking }: { name: string; canBanking: boolean }) {
  return canBanking
    ? <Link href={bankingFormLink(name)} className="btn btn-primary mt-2">Open it under Banking and cash</Link>
    : <p className="mt-1 text-muted">Your role does not open bank accounts: ask an owner, accountant or bookkeeper to open it under Banking and cash.</p>;
}

/**
 * Add an account: its code, name, type, kind, the account it sits under, if any, and (an asset or liability, when the
 * company works in other currencies) the currency it is kept in. Under a main account it takes that account's type,
 * kind and currency, shown together; main accounts no sub-account goes under are greyed, with why on hover.
 *
 * One door for money: an asset starts with the choice "Bank, wallet or cash account", which leads to Banking's form
 * (and back here once it is saved); a top-level General asset whose name looks like a bank account says so as it is
 * typed, with one click to Banking carrying the name.
 */
export function AddAccount({ accounts, kinds, kindNotes = {}, refused = [], base, currencies = [], bankNames = [], canBanking = false, paysBillsKinds }: {
  accounts: ChartAccount[]; kinds: Record<string, string[]>; kindNotes?: Record<string, string>; refused?: Refused; base?: string; currencies?: string[];
  bankNames?: string[]; canBanking?: boolean;
  /** The kinds that can be marked as able to pay bills; given only to an owner or admin, who may mark one. */
  paysBillsKinds?: string[];
}) {
  const [state, action, pending] = useActionState(addAccount, undefined);
  const [type, setType] = useState<AccountType>("expense");
  const [parentId, setParentId] = useState("");
  const [kind, setKind] = useState("");
  const [name, setName] = useState("");
  const [money, setMoney] = useState(false);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const parents = accounts.filter((a) => a.type === type && a.is_active && (a.depth ?? 0) < 3);
  const parent = parents.find((a) => a.id === parentId);
  const why = Object.fromEntries(refused.map((r) => [r.id, r.reason]));
  const foreign = Boolean(base) && CAN_BE_FOREIGN.includes(type) && (currencies.some((c) => c !== base) || Boolean(parent?.currency && parent.currency !== base));
  const toBanking = type === "asset" && money;
  // A top-level General asset named like a bank account: said as it is typed, with Banking offered instead.
  const bankLike = type === "asset" && !money && !parentId && !kind && looksLikeBankAccount(name, bankNames);
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-start gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      <div>
        <label className="field-label" htmlFor="type">Type</label>
        <select className="field" id="type" name="type" value={type} required onChange={(e) => { setType(e.target.value as AccountType); setParentId(""); setKind(""); setMoney(false); }}>
          {(Object.keys(TYPE_LABELS) as AccountType[]).map((t) => <option key={t} value={t}>{TYPE_LABELS[t]}</option>)}
        </select>
      </div>
      {type === "asset" && (
        <fieldset className="col-span-full">
          <legend className="field-label">What is it?</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-1 text-[14px]">
            <label className="flex items-center gap-2"><input type="radio" data-state="" className="size-4" name="asset_choice" checked={money} onChange={() => setMoney(true)} />
              Bank, wallet or cash account</label>
            <label className="flex items-center gap-2"><input type="radio" data-state="" className="size-4" name="asset_choice" checked={!money} onChange={() => setMoney(false)} />
              Another asset (equipment, a prepayment, a deposit …)</label>
          </div>
        </fieldset>
      )}
      <div>
        <label className="field-label" htmlFor="name">Name</label>
        <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="name" name="name" maxLength={120} required onChange={(e) => setName(e.target.value)} />
      </div>
      {toBanking ? (
        <div role="note" className="col-span-full rounded-lg bg-brand-tint/40 px-3 py-2 text-[14px]">
          <p>
            Bank, wallet and cash accounts are opened under Banking and cash. There they get their bank details, a code beside the account
            they sit under, and a place in every Paid from and Received into list and in reconciliation. You come back here once it is saved.
          </p>
          <ToBanking name={name} canBanking={canBanking} />
        </div>
      ) : <>
      <div>
        <label className="field-label" htmlFor="code">Code</label>
        <input className={`field num ${bad("code") ? "!border-bad" : ""}`} id="code" name="code" maxLength={20} placeholder="6150" required />
      </div>
      <KindField id="kind" from={parent} options={kinds[type] ?? []} value={kind} onChange={setKind} notes={kindNotes} invalid={bad("kind")} />
      <div>
        <label className="field-label" htmlFor="parent_id">Under</label>
        <select className={`field ${bad("parent_id") ? "!border-bad" : ""}`} id="parent_id" name="parent_id" value={parentId} onChange={(e) => setParentId(e.target.value)}>
          <option value="">Top level</option>
          <AccountOptions accounts={parents} all={accounts} refused={why}
            label={(a) => `${treeLabel(a)}${base && a.currency && a.currency !== base ? ` (${a.currency})` : ""}`} />
        </select>
      </div>
      {foreign && base && (
        <CurrencyField id="currency" key={`c-${type}-${parentId}`} base={base} currencies={currencies} value={base} parent={parent}
          invalid={bad("currency")} error={state?.fields?.currency?.[0]} />
      )}
      {bankLike && (
        <div role="note" className="col-span-full rounded-lg bg-warn-tint px-3 py-2 text-[14px]">
          <p className="font-semibold">This looks like a bank account: open it under Banking instead.</p>
          <p className="mt-1">
            Added here it would be an ordinary asset, left out of Paid from, Received into and reconciliation. If it is something else, add it
            here as it is.
          </p>
          <ToBanking name={name} canBanking={canBanking} />
        </div>
      )}
      {paysBillsKinds && canBeMarked(type, parent?.kind ?? kind, paysBillsKinds) && <PaysBillsField invalid={bad("pays_bills")} />}
      <FieldButton><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Adding…" : "Add account"}</button></FieldButton>
      </>}
      <p className="col-span-full text-[13px] text-muted">
        A sub-account takes the type, kind and currency of the main account it sits under. Bank, wallet and cash accounts are opened
        under <Link href={canBanking ? bankingFormLink(name) : "/banking"} className="font-semibold text-brand hover:underline">Banking and cash</Link>;
        an account added here under one of them is one of its kind, and needs the same permission.
      </p>
    </ActionForm>
  );
}

/**
 * Change an account: name, code, kind, where it sits and its currency; archive it when it holds nothing. Under a main
 * account with a kind (a bank account, a fixed asset ...) the kind is that account's, shown and not chosen: saving
 * makes the account one of its kind. A kind the list does not offer (inventory from an industry chart) stays offered,
 * so a rename keeps it.
 */
export function EditAccount({ account, accounts, kinds, kindNotes = {}, refused = [], base, currencies = [], paysBillsKinds }: {
  account: ChartAccount; accounts: ChartAccount[]; kinds: Record<string, string[]>; kindNotes?: Record<string, string>; refused?: Refused;
  base?: string; currencies?: string[];
  /** The kinds that can be marked as able to pay bills; given only to an owner or admin, who may mark one. */
  paysBillsKinds?: string[];
}) {
  const [state, action, pending] = useActionState(changeAccount, undefined);
  const [archiveState, archive, archiving] = useActionState(changeAccount, undefined);
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const mine = account.currency ?? base;
  // A sub-account is in its parent's currency: only accounts in this one's are offered to sit under.
  // The one it sits under now stays choosable even when archived, so saving does not move it.
  // Moved with its own sub-accounts, the branch stays within four levels.
  const below = levelsBelow(account.id, accounts);
  const parents = accounts.filter((a) => a.type === account.type && (a.is_active || a.id === account.parent_id) && a.id !== account.id
    && ((a.depth ?? 0) + below < 3 || a.id === account.parent_id) && (!base || (a.currency ?? base) === mine));
  const children = below > 0;
  const parent = accounts.find((a) => a.id === account.parent_id);
  const [parentId, setParentId] = useState(account.parent_id ?? "");
  const [kind, setKind] = useState(account.kind ?? "");
  const chosen = accounts.find((a) => a.id === parentId);
  const options = [...(kinds[account.type] ?? [])];
  if (account.kind && !account.is_money && !options.includes(account.kind)) options.unshift(account.kind);
  // Greyed in Under, with why: main accounts no sub-account goes under, and those whose kind this one cannot take.
  // Where it sits now stays choosable, so saving never moves it.
  const why: Record<string, string | undefined> = Object.fromEntries(refused.map((r) => [r.id, r.reason]));
  for (const a of parents) why[a.id] ??= moveRefusal(account, a);
  if (account.parent_id) delete why[account.parent_id];
  const showCurrency = Boolean(base) && CAN_BE_FOREIGN.includes(account.type) && (currencies.some((c) => c !== base) || mine !== base);
  const locked = account.is_money ? "Set when the account was opened under Banking and cash."
    : account.is_system ? `A system account: kept in ${base}.`
    : account.has_entries ? `It has entries in ${mine}: its currency stays. Open a new account for another currency.`
    : children ? `It has sub-accounts in ${mine}: move them first to change it.`
    : undefined;
  return (
    <div className="grid gap-5">
      <ActionForm action={action} state={state} pending={pending} className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] items-start gap-3">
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
        {!account.is_system && (chosen?.kind || !account.is_money) && (
          <KindField id="kind" from={chosen?.kind ? chosen : undefined} current={chosen?.id === account.parent_id ? account.kind : undefined} options={options} value={kind} onChange={setKind}
            notes={kindNotes} invalid={bad("kind")} />
        )}
        <div>
          <label className="field-label" htmlFor="parent_id">Under</label>
          <select className={`field ${bad("parent_id") ? "!border-bad" : ""}`} id="parent_id" name="parent_id" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Top level</option>
            {/* This account is not offered, but still heads its own sub-accounts. */}
            <AccountOptions accounts={parents} all={accounts} refused={why} />
          </select>
        </div>
        {showCurrency && base && mine && (
          <CurrencyField id="currency" base={base} currencies={currencies} value={mine} parent={locked ? undefined : parent} locked={locked}
            invalid={bad("currency")} error={state?.fields?.currency?.[0]} />
        )}
        {paysBillsKinds && !account.is_system && canBeMarked(account.type, chosen?.kind ?? kind, paysBillsKinds) && (
          <PaysBillsField key={String(account.pays_bills)} value={account.pays_bills} invalid={bad("pays_bills")} />
        )}
        <FieldButton><button type="submit" className="btn btn-primary" disabled={pending}>Save</button></FieldButton>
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

const MONEY_KINDS: Record<string, string> = { bank: "Bank account", mobile_money: "Mobile-money wallet", cash: "Cash box or petty cash" };

/**
 * "This is a bank, wallet or cash account", on the page of a General asset (136): it becomes a money account of the
 * kind chosen, at the top of the chart or under an account of that kind in its currency, keeping its code and every
 * entry. Then it is offered wherever money is paid from or into, reconciled, and takes bank details under Banking.
 */
export function MakeMoneyAccount({ account, banks, base }: { account: ChartAccount; banks: BankAccount[]; base?: string }) {
  const [state, action, pending] = useActionState(makeMoneyAccount, undefined);
  const [kind, setKind] = useState("bank");
  const mine = account.currency ?? base;
  // Main accounts of the kind chosen, in this account's currency; never Undeposited funds.
  const parents = banks.filter((b) => b.kind === kind && b.is_active && b.id !== account.id && (!mine || b.currency === mine));
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] items-start gap-3">
      <div className="col-span-full"><Message state={state} /></div>
      <input type="hidden" name="id" value={account.id} />
      <div>
        <label className="field-label" htmlFor="money-kind">It is a</label>
        <select className={`field ${state?.fields?.kind ? "!border-bad" : ""}`} id="money-kind" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {Object.entries(MONEY_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor="money-parent">Sub-account of</label>
        <select className={`field ${state?.fields?.parent_id ? "!border-bad" : ""}`} id="money-parent" name="parent_id" defaultValue="" key={kind} aria-describedby="money-parent-hint">
          <option value="">None (an account of its own)</option>
          <AccountOptions accounts={parents} />
        </select>
        <p id="money-parent-hint" className="mt-1 text-[12px] text-muted">
          {parents.length === 0 ? `No ${MONEY_KINDS[kind].toLowerCase()} in ${mine ?? "its currency"} to put it under.` : "Only accounts of this kind, in its currency."}
        </p>
      </div>
      <FieldButton><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : `Make it a ${MONEY_KINDS[kind].toLowerCase()}`}</button></FieldButton>
      <p className="col-span-full text-[13px] text-muted">
        It keeps its code, its balance and every entry made on it, and its General sub-accounts become of its kind too. From then on it is
        offered wherever money is paid from or into and can be reconciled; add its bank details under Banking and cash. This cannot be
        undone, and it is recorded in the audit log.
      </p>
    </ActionForm>
  );
}
