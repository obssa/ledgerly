"use client";

import { CountrySelect } from "@/components/CountrySelect";
import { PhoneInput } from "@/components/PhoneInput";
import { dialOf } from "@/lib/countries";
import Link from "@/components/Link";
import { useEffect, useId, useRef, useState, useTransition, type InputHTMLAttributes, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { accountPlaces, bankAccountPlaces, quickAddAccount, quickAddBankAccount, quickAddContact, quickAddDimension, quickAddItem, quickAddPaymentMethod, type AccountPlaces, type Added, type BankAccountOption, type BankPlaces } from "@/app/(app)/quick-add-actions";
import type { DimensionKind, DimensionOption } from "@/lib/dimensions";
import type { PaymentMethod, PaymentTerm } from "@/lib/api";
import { KINDS, WORKS_LIKE, methodKey, offeredMethods, startingMethod, withMethod, type PaymentKind } from "@/lib/paymentMethods";
import { NEW_ACCOUNT_CHOICES, SALE_ACCOUNT_CHOICES, COST_ACCOUNT_CHOICES, type NewAccountChoice } from "@/lib/chart";
import type { AccountOption, ContactOption, ItemOption } from "@/lib/options";
import type { NamedAccount } from "@/lib/accountTree";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import type { OpeningStockChoices } from "@/lib/openingStock";
import { OpeningStock } from "@/components/OpeningStock";
import { AccountOptions } from "@/components/AccountOptions";
import { afterCurrencyChange, currencyChoices, currencyNote, mainAccountsFor, movedNote } from "@/lib/bankAccountForm";

/** The value of the "+ Add new" choice at the top of a customer, supplier, product/service or account list. */
export const ADD_NEW = "__add_new__";

/**
 * The "+ Add new": a small dialog over the form that adds what is missing and hands it back, chosen.
 * It is rendered at the end of the page, not inside the document's form (a form cannot hold another form), and its
 * submit stops here so the document is not saved with it.
 * Also a small payment recorded from a deposit line (step 8): `focus` names the field a person starts in, and `blocked`
 * keeps the save button off while the form says why.
 */
export function QuickDialog({ title, intro, submit, pending, state, onSave, onClose, more, focus = "input[name=name]", blocked = false, children }: {
  title: string; intro: string; submit: string; pending: boolean; state: Added<unknown> | undefined;
  onSave: (form: FormData) => void; onClose: () => void; more?: ReactNode; focus?: string; blocked?: boolean; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const d = dialog.current;
    if (!d || d.open) return;
    d.showModal();
    // showModal focuses the first control, the close button; the name is where a person starts.
    d.querySelector<HTMLInputElement>(focus)?.focus();
  }, [focus]);
  return createPortal(
    // React passes a dialog's close up through portals too: a New account dialog over New product or service closing
    // must not close the one under it, so each dialog answers only its own.
    <dialog ref={dialog} aria-labelledby={heading} onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(560px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[#0c2420]/40 backdrop:backdrop-blur-[2px]">
      <form noValidate className="flex max-h-[calc(100dvh-32px)] flex-col" onSubmit={(e) => {
        e.preventDefault();
        e.stopPropagation();   // a portal still passes React events to the document's form; this one is not its submit
        onSave(new FormData(e.currentTarget));
      }}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id={heading} className="text-[17px] font-bold">{title}</h2>
            <p className="mt-0.5 text-[13px] text-muted">{intro}</p>
          </div>
          <button type="button" className="rounded-md px-2 text-xl leading-none text-muted hover:text-ink" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
          {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
          <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">{children}</div>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-canvas px-5 py-3">
          {more}
          <span className="ml-auto" />
          <button type="button" className="btn" onClick={() => dialog.current?.close()}>Cancel</button>
          <button type="submit" className="btn btn-primary" disabled={pending || blocked}>{pending ? "Saving…" : submit}</button>
        </div>
      </form>
    </dialog>,
    document.body,
  );
}

function Text({ id, name, label, state, wide, ...rest }: { id: string; name: string; label: string; state: Added<unknown> | undefined; wide?: boolean } & InputHTMLAttributes<HTMLInputElement>) {
  const bad = Boolean(state?.fields?.[name]);
  return (
    <div className={wide ? "col-span-full" : undefined}>
      <label className="field-label" htmlFor={id}>{label}</label>
      <input className={`field ${bad ? "!border-bad" : ""}`} id={id} name={name} aria-invalid={bad || undefined} {...rest} />
      {bad && <p className="mt-1 text-[12px] text-bad">{state?.fields?.[name]?.[0]}</p>}
    </div>
  );
}

/** A new customer (sales forms) or supplier (purchase forms): the details a document needs; the rest on their page. */
export function AddContact({ side, terms, currencies, baseCurrency, country: home, onAdded, onClose }: {
  side: "customer" | "supplier"; terms: PaymentTerm[]; currencies: string[]; baseCurrency: string;
  /** The company's country: the new contact's until another is picked, and the phone's calling code. */
  country?: string;
  onAdded: (contact: ContactOption) => void; onClose: () => void;
}) {
  const [country, setCountry] = useState(home ?? "");
  const [state, setState] = useState<Added<ContactOption>>();
  const [pending, start] = useTransition();
  const id = useId();
  const active = terms.filter((t) => t.is_active);
  const usual = active.find((t) => t.kind === "days" && t.days === 30)?.id ?? "";
  const who = side === "customer" ? "customer" : "supplier";
  return (
    <QuickDialog title={`New ${who}`} intro={`Added to your ${who}s and chosen on this form.`} submit={`Save ${who}`} pending={pending} state={state} onClose={onClose}
      more={<Link href={`/${who}s/new`} target="_blank" className="text-[13px] font-semibold text-primary hover:underline">All details ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddContact(side, form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      <Text id={`${id}-name`} name="name" label={side === "customer" ? "Customer display name" : "Supplier display name"} state={state} wide required maxLength={200} />
      <Text id={`${id}-email`} name="email" label="Email" state={state} type="email" inputMode="email" maxLength={190} />
      <div>
        <label className="field-label" htmlFor={`${id}-phone`}>Phone</label>
        <PhoneInput id={`${id}-phone`} name="phone" dial={dialOf(country || home)} invalid={Boolean(state?.fields?.phone)} />
        {state?.fields?.phone?.[0] && <span className="mt-1 block text-[12px] text-bad">{state.fields.phone[0]}</span>}
      </div>
      <Text id={`${id}-tin`} name="tax_id" label="TIN" state={state} maxLength={30} />
      {active.length > 0 && (
        <div>
          <label className="field-label" htmlFor={`${id}-terms`}>Terms</label>
          <select className="field" id={`${id}-terms`} name="payment_terms_id" defaultValue={usual}>
            {!usual && <option value="">Net 30</option>}
            {active.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </div>
      )}
      <Text id={`${id}-line1`} name="address.line1" label={side === "customer" ? "Billing address" : "Address"} state={state} maxLength={200} />
      <Text id={`${id}-city`} name="address.city" label="City" state={state} maxLength={100} />
      <div>
        <label className="field-label" htmlFor={`${id}-country`}>Country</label>
        <CountrySelect id={`${id}-country`} name="address.country" value={country} onChange={setCountry} invalid={Boolean(state?.fields?.["address.country"])} />
      </div>
      {currencies.length > 1 && (
        <div>
          <label className="field-label" htmlFor={`${id}-currency`}>{side === "customer" ? "Invoice currency" : "Bill currency"}</label>
          <select className="field" id={`${id}-currency`} name="currency" defaultValue="">
            <option value="">The company&apos;s currency ({baseCurrency})</option>
            {currencies.filter((c) => c !== baseCurrency).map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}
    </QuickDialog>
  );
}

const ITEM_TYPES: [string, string][] = [["service", "Service"], ["non_inventory", "Non-stock product"], ["inventory", "Stock product"]];

/** A new product or service: what it is, its price (or cost) and where it posts; units and stock on its own page. */
export function AddItem({ side, accounts, above, account, stock, warehouseId, onAdded, onAccountAdded, onClose }: {
  side: "sale" | "purchase"; accounts: AccountOption[]; account: string;
  /** The main accounts above the listed ones that the list leaves out, shown as headings. */
  above?: NamedAccount[];
  /** A sales form, for a person who may record stock: a stock product's quantity on hand, in the form's warehouse at first. */
  stock?: OpeningStockChoices; warehouseId?: string;
  onAdded: (item: ItemOption) => void; onAccountAdded?: (account: AccountOption) => void; onClose: () => void;
}) {
  const [state, setState] = useState<Added<ItemOption>>();
  const [pending, start] = useTransition();
  const [type, setType] = useState("service");
  const id = useId();
  return (
    <QuickDialog title="New product or service" intro="Added to Products and services and put on this line." submit="Save product or service" pending={pending} state={state} onClose={onClose}
      more={<Link href="/products/new" target="_blank" className="text-[13px] font-semibold text-primary hover:underline">All details ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddItem(side, form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      <Text id={`${id}-name`} name="name" label="Name" state={state} wide required maxLength={200} />
      <div>
        <label className="field-label" htmlFor={`${id}-type`}>Type</label>
        <select className="field" id={`${id}-type`} name="type" value={type} required onChange={(e) => setType(e.target.value)}>
          {ITEM_TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <Text id={`${id}-sku`} name="sku" label="SKU" state={state} maxLength={60} />
      <Text id={`${id}-price`} name="price" label={side === "sale" ? "Sales price" : "Cost"} state={state} inputMode="decimal" placeholder="0.00" />
      <AccountSelect id={`${id}-account`} name="account_id" label={side === "sale" ? "Income account" : "Expense account"} accounts={accounts} above={above}
        defaultValue={account} choices={side === "sale" ? SALE_ACCOUNT_CHOICES : COST_ACCOUNT_CHOICES} invalid={Boolean(state?.fields?.account_id)}
        onAdded={onAccountAdded} />
      {side === "sale" && stock && stock.warehouses.length > 0 ? (
        <OpeningStock id={`${id}-opening`} stock={stock} hidden={type !== "inventory"} warehouseId={warehouseId} fields={state?.fields} messages />
      ) : type === "inventory" && (
        <p className="col-span-full text-[13px] text-muted">{side === "sale"
          ? "Its stock starts at zero: it goes up when a bill or goods received note is recorded, or an accountant records its opening stock."
          : "Its stock starts at zero and goes up when its bill or goods received note is recorded."}</p>
      )}
    </QuickDialog>
  );
}

const byCode = (a: AccountOption, b: AccountOption) => a.code.localeCompare(b.code, undefined, { numeric: true });

/** Adds a new account to a list and keeps it in code order; AccountOptions shows it under the account it sits under. */
export const withAccount = (list: AccountOption[], added: AccountOption) => [...list.filter((a) => a.id !== added.id), added].sort(byCode);

/**
 * A new account, the "+ Add new" in an account list: its name, its kind (income on a sales form; expense,
 * cost of sales or asset on a purchase form) and its code, the next free one unless typed. The rest (the account it
 * sits under) on the chart of accounts.
 */
export function AddAccount({ choices, onAdded, onClose }: {
  choices: NewAccountChoice[]; onAdded: (account: AccountOption) => void; onClose: () => void;
}) {
  const [state, setState] = useState<Added<AccountOption>>();
  const [pending, start] = useTransition();
  const [choice, setChoice] = useState<NewAccountChoice>(choices[0]);
  const [parentId, setParentId] = useState("");
  const [places, setPlaces] = useState<AccountPlaces | null>(null);
  const id = useId();
  useEffect(() => {
    let live = true;
    accountPlaces(choices).then((p) => { if (live) setPlaces(p); }).catch(() => undefined);
    return () => { live = false; };
  }, [choices]);
  const type: string | undefined = NEW_ACCOUNT_CHOICES[choice]?.type;
  const kind: string | undefined = NEW_ACCOUNT_CHOICES[choice]?.kind;
  // A sub-account takes its main account's kind: only main accounts of the chosen kind, or General ones, can hold it.
  const parents = (places?.parents ?? []).filter((a) => a.type === type && (a.kind === null || a.kind === kind));
  const parent = parents.find((a) => a.id === parentId);
  // Another currency only for money owed or held (a fixed asset, a prepayment), and a sub-account is in its parent's.
  const foreign = places && places.currencies.length > 0 && (type === "asset" || type === "liability");
  return (
    <QuickDialog title="New account" intro="Added to your chart of accounts and chosen here." submit="Save account" pending={pending} state={state} onClose={onClose}
      more={<Link href="/accounts" target="_blank" className="text-[13px] font-semibold text-primary hover:underline">Chart of accounts ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddAccount(choices, form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      <Text id={`${id}-name`} name="name" label="Account name" state={state} wide required maxLength={120} />
      <div>
        <label className="field-label" htmlFor={`${id}-choice`}>Account type</label>
        <select className={`field ${state?.fields?.choice ? "!border-bad" : ""}`} id={`${id}-choice`} name="choice" value={choice} required
          onChange={(e) => { setChoice(e.target.value as NewAccountChoice); setParentId(""); }}>
          {choices.map((c) => <option key={c} value={c}>{NEW_ACCOUNT_CHOICES[c].label}</option>)}
        </select>
      </div>
      <Text id={`${id}-code`} name="code" label="Code" state={state} maxLength={20} placeholder="Next free code" />
      {parents.length > 0 && (
        <div>
          <label className="field-label" htmlFor={`${id}-parent`}>Sub-account of</label>
          <select className={`field ${state?.fields?.parent_id ? "!border-bad" : ""}`} id={`${id}-parent`} name="parent_id" value={parentId}
            onChange={(e) => setParentId(e.target.value)}>
            <option value="">None (top level)</option>
            <AccountOptions accounts={parents} all={[...(places?.parents ?? []), ...(places?.above ?? [])]} />
          </select>
          {state?.fields?.parent_id ? <p className="mt-1 text-[12px] text-bad">{state.fields.parent_id[0]}</p>
            : <p className="mt-1 text-[12px] text-muted">Main accounts of this kind or General ones: a sub-account takes its main account&apos;s kind.</p>}
        </div>
      )}
      {foreign && places && (
        <div>
          <label className="field-label" htmlFor={`${id}-currency`}>Currency</label>
          {parent ? (
            <input className="field" id={`${id}-currency`} value={parent.currency} readOnly aria-describedby={`${id}-currency-hint`} />
          ) : (
            <select className={`field ${state?.fields?.currency ? "!border-bad" : ""}`} id={`${id}-currency`} name="currency" defaultValue={places.base}>
              <option value={places.base}>{places.base} (the company&apos;s currency)</option>
              {places.currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          )}
          {state?.fields?.currency ? <p className="mt-1 text-[12px] text-bad">{state.fields.currency[0]}</p>
            : parent ? <p id={`${id}-currency-hint`} className="mt-1 text-[12px] text-muted">As the account it sits under.</p> : null}
        </div>
      )}
    </QuickDialog>
  );
}

/**
 * An account list with the "+ Add new" at its top: the new account joins the list and is chosen. For forms
 * whose fields are read when they are sent; a document's lines keep their own state and use AddAccount directly.
 */
export function AccountSelect({ id, name, label, accounts, above, defaultValue = "", choices, none, canAdd = true, required, invalid, hint, onAdded, className }: {
  id: string; name: string; label: string; accounts: AccountOption[]; defaultValue?: string; choices: NewAccountChoice[];
  /** The main accounts above the listed ones that the list leaves out (another kind, archived): shown as headings. */
  above?: NamedAccount[];
  /** The empty choice's words, when the account may be left empty. */
  none?: string; canAdd?: boolean; required?: boolean; invalid?: boolean; hint?: ReactNode; onAdded?: (account: AccountOption) => void; className?: string;
}) {
  const [list, setList] = useState(accounts);
  const [value, setValue] = useState(defaultValue || (none === undefined ? accounts[0]?.id ?? "" : ""));
  const [adding, setAdding] = useState(false);
  return (
    <div className={className}>
      <label className="field-label" htmlFor={id}>{label}</label>
      <select className={`field ${invalid ? "!border-bad" : ""}`} id={id} name={name} value={value} required={required} aria-invalid={invalid || undefined}
        onChange={(e) => (e.target.value === ADD_NEW ? setAdding(true) : setValue(e.target.value))}>
        {/* Nothing chosen yet (an empty list): a blank first choice, so "+ Add new" is never sent as the account. */}
        {(none !== undefined || value === "") && <option value="">{none ?? "Choose an account"}</option>}
        {canAdd && <option value={ADD_NEW}>+ Add new</option>}
        <AccountOptions accounts={list} all={above} />
      </select>
      {hint}
      {adding && (
        <AddAccount choices={choices} onClose={() => setAdding(false)}
          onAdded={(a) => {
            setList((l) => withAccount(l, a));
            setValue(a.id);
            setAdding(false);
            onAdded?.(a);
          }} />
      )}
    </div>
  );
}

/** A class or location added to a list, in code order as Settings lists them. */
export const withDimension = (list: DimensionOption[], added: DimensionOption) =>
  [...list.filter((d) => d.id !== added.id), added].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

/** The "+ Add new" in a class or location list: its name, and a code made from it unless typed. */
export function AddDimension({ kind, onAdded, onClose }: { kind: DimensionKind; onAdded: (d: DimensionOption) => void; onClose: () => void }) {
  const [state, setState] = useState<Added<DimensionOption>>();
  const [pending, start] = useTransition();
  const id = useId();
  const word = kind === "class" ? "class" : "location";
  return (
    <QuickDialog title={`New ${word}`} intro={`Added to your ${word === "class" ? "classes" : "locations"} and chosen here.`} submit={`Save ${word}`} pending={pending} state={state} onClose={onClose}
      more={<Link href="/settings/tracking" target="_blank" className="text-[13px] font-semibold text-primary hover:underline">All {word === "class" ? "classes" : "locations"} ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddDimension(kind, form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      <Text id={`${id}-name`} name="name" label={kind === "class" ? "Class name" : "Location name"} state={state} wide required maxLength={120}
        placeholder={kind === "class" ? "Retail, Wholesale, Export …" : "Head office, Bole shop …"} />
      <Text id={`${id}-code`} name="code" label="Code" state={state} maxLength={20} placeholder="Made from the name" />
    </QuickDialog>
  );
}

/**
 * A class or location list with the "+ Add new": the new one joins the list and is chosen. For a document's
 * header (one to each transaction); per-line lists keep their own state and use AddDimension.
 */
export function DimensionSelect({ id, name, kind, options, defaultValue = "", canAdd = true, invalid, onAdded }: {
  id: string; name: string; kind: DimensionKind; options: DimensionOption[]; defaultValue?: string; canAdd?: boolean; invalid?: boolean;
  onAdded?: (d: DimensionOption) => void;
}) {
  const [list, setList] = useState(options);
  const [value, setValue] = useState(defaultValue);
  const [adding, setAdding] = useState(false);
  return (
    <div>
      <label className="field-label" htmlFor={id}>{kind === "class" ? "Class" : "Location"}</label>
      <select className={`field ${invalid ? "!border-bad" : ""}`} id={id} name={name} value={value} aria-invalid={invalid || undefined}
        onChange={(e) => (e.target.value === ADD_NEW ? setAdding(true) : setValue(e.target.value))}>
        <option value="">—</option>
        {canAdd && <option value={ADD_NEW}>+ Add new</option>}
        {list.map((d) => <option key={d.id} value={d.id}>{d.code} {d.name}</option>)}
      </select>
      {adding && (
        <AddDimension kind={kind} onClose={() => setAdding(false)}
          onAdded={(d) => {
            setList((l) => withDimension(l, d));
            setValue(d.id);
            setAdding(false);
            onAdded?.(d);
          }} />
      )}
    </div>
  );
}

/**
 * 173: the "+ Add new" in a payment method list: a method of the company's own, named as it is known ("Telebirr
 * business"), working like one of the kinds the form takes, for good. Renamed or switched off in Settings, Sales.
 */
export function AddPaymentMethod({ kinds = KINDS, worksLike, onAdded, onClose }: {
  kinds?: readonly string[]; worksLike?: string; onAdded: (m: PaymentMethod) => void; onClose: () => void;
}) {
  const [state, setState] = useState<Added<PaymentMethod>>();
  const [pending, start] = useTransition();
  const id = useId();
  const offered = KINDS.filter((k) => kinds.includes(k));
  const bad = Boolean(state?.fields?.works_like);
  return (
    <QuickDialog title="New payment method" intro="Added to your company's payment methods and chosen here. What it works like stays for good."
      submit="Save method" pending={pending} state={state} onClose={onClose}
      more={<Link href="/settings/sales#payment-methods" target="_blank" className="text-[13px] font-semibold text-primary hover:underline">All payment methods ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddPaymentMethod(form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      <Text id={`${id}-name`} name="name" label="Method name" state={state} wide required maxLength={40} placeholder="Telebirr business, CBE Birr, Dashen cheque …" />
      <div className="col-span-full">
        <label className="field-label" htmlFor={`${id}-works`}>Works like</label>
        <select className={`field ${bad ? "!border-bad" : ""}`} id={`${id}-works`} name="works_like" defaultValue={worksLike && offered.includes(worksLike as PaymentKind) ? worksLike : "mobile_money"}
          aria-invalid={bad || undefined} aria-describedby={`${id}-works-hint`}>
          {offered.map((k) => <option key={k} value={k}>{WORKS_LIKE[k]}</option>)}
        </select>
        <p id={`${id}-works-hint`} className="mt-1 text-[12px] text-muted">
          {bad ? state?.fields?.works_like?.[0] : "It follows that kind's rules: a cheque needs its number, a bank transfer goes in the bank file, cash gets the cash limit's warning."}
        </p>
      </div>
    </QuickDialog>
  );
}

/**
 * 173: how money was paid, as one of the company's payment methods, with the "+ Add new" for whoever may add one. The
 * form sends the method's id (payment_method_id) and its kind (`kindName`: "method", or an expense's and a cash sale's
 * "payment_method"), so every rule tied to a cheque or to cash reads the kind as it always has. Without the company's
 * list (the demo, or a role that cannot read it) it offers the six kinds and sends the kind alone. `kinds` are those the
 * form takes; a method the row already has stays offered, switched off since or not. Controlled with `value` (a
 * method's key) and `onChange`, else it starts on `defaultId`, or the built-in of `defaultKind`. The list itself is sent
 * as `payment_method_choice` (the method's key), which no action reads: it is there so a form kept in this browser
 * until it is saved (components/FormDrafts.tsx) opens again on the method chosen.
 */
export function PaymentMethodSelect({ id, label = "Payment method", ariaLabel, kindName = "method", methods, kinds = KINDS, value, defaultId, defaultKind, onChange,
  canAdd = false, invalid, className, describedBy }: {
  id: string; label?: string | null; ariaLabel?: string; kindName?: string; methods: readonly PaymentMethod[]; kinds?: readonly string[];
  value?: string; defaultId?: string | null; defaultKind?: string | null; onChange?: (m: PaymentMethod) => void;
  canAdd?: boolean; invalid?: boolean; className?: string; describedBy?: string;
}) {
  const [added, setAdded] = useState<PaymentMethod[]>([]);
  const all = added.reduce((list, m) => withMethod(list, m), [...methods]);
  const offered = offeredMethods(all, kinds, defaultId);
  const [own, setOwn] = useState(() => {
    const start = startingMethod(offered, defaultId, defaultKind);
    return start ? methodKey(start) : "";
  });
  const [adding, setAdding] = useState(false);
  const key = value ?? own;
  const chosen = offered.find((m) => methodKey(m) === key) ?? startingMethod(offered, defaultId, defaultKind);
  const choose = (m: PaymentMethod) => {
    setOwn(methodKey(m));
    onChange?.(m);
  };
  return (
    <div className={className}>
      {label && <label className="field-label" htmlFor={id}>{label}</label>}
      <select className={`field ${invalid ? "!border-bad" : ""}`} id={id} name="payment_method_choice" value={chosen ? methodKey(chosen) : ""} aria-label={label ? undefined : ariaLabel}
        aria-invalid={invalid || undefined} aria-describedby={describedBy} required
        onChange={(e) => {
          if (e.target.value === ADD_NEW) return setAdding(true);
          const m = offered.find((o) => methodKey(o) === e.target.value);
          if (m) choose(m);
        }}>
        {canAdd && methods.length > 0 && <option value={ADD_NEW}>+ Add new</option>}
        {offered.map((m) => <option key={methodKey(m)} value={methodKey(m)}>{m.name}{m.active ? "" : " (switched off)"}</option>)}
      </select>
      <input type="hidden" name="payment_method_id" value={chosen?.id ?? ""} />
      <input type="hidden" name={kindName} value={chosen?.works_like ?? ""} />
      {adding && (
        <AddPaymentMethod kinds={kinds} worksLike={chosen?.works_like} onClose={() => setAdding(false)}
          onAdded={(m) => {
            setAdded((list) => withMethod(list, m));
            choose(m);
            setAdding(false);
          }} />
      )}
    </div>
  );
}

const BANK_KINDS = { bank: "Bank account", mobile_money: "Mobile-money wallet", cash: "Cash box or petty cash" } as const;

/**
 * A new bank, wallet or cash account, the "+ Add new" in a list of accounts money is paid from or into (a deposit, a
 * payment, an expense, a cash sale, a refund, a lease or tax payment): its name, kind and details, its currency, and,
 * when it sits under another (a savings account under the current account) of the same currency, that account, whose
 * code it takes the place beside. Any currency: one not on yet is turned on as it opens, by an owner or admin
 * (lib/bankAccountForm). Banking's own form, in a dialog: the same API call, permission and audit record.
 *
 * `currency` is the one it starts in (a payment's); `lockCurrency` keeps it there, for a list that takes no other.
 */
export function AddBankAccount({ banks: given, currency: first, lockCurrency = false, onAdded, onClose }: {
  banks?: BankAccountOption[]; currency?: string; lockCurrency?: boolean; onAdded: (account: BankAccountOption) => void; onClose: () => void;
}) {
  const [state, setState] = useState<Added<BankAccountOption>>();
  const [pending, start] = useTransition();
  const [kind, setKind] = useState<keyof typeof BANK_KINDS>("bank");
  const [parentId, setParentId] = useState("");
  const [places, setPlaces] = useState<BankPlaces | null>(null);
  const id = useId();
  useEffect(() => {
    let live = true;
    bankAccountPlaces().then((p) => { if (live) setPlaces(p); }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  const base = places?.base;
  const [currency, setCurrency] = useState(first ?? "");
  const chosenCurrency = currency || base || "";
  const banks = places?.banks ?? given ?? [];
  const [moved, setMoved] = useState<BankAccountOption | null>(null);
  // Main accounts of the kind, in the chosen currency: a sub-account keeps its main account's (129).
  const parents = base ? mainAccountsFor(banks, kind, chosenCurrency, base) : [];
  const parent = parents.find((b) => b.id === parentId);
  const code = parent ? places?.banks.find((b) => b.id === parent.id)?.next_sub_code : places?.nextCodes[kind];
  const choices = base ? currencyChoices(base, places?.currencies ?? [], places?.allCurrencies ?? []) : null;
  const note = base ? currencyNote(chosenCurrency, base, choices?.on ?? [], places?.canTurnOn ?? false) : null;
  const changeCurrency = (next: string) => {
    const after = afterCurrencyChange(parent, next, base ?? next);
    setCurrency(next);
    setParentId(after.parentId);
    setMoved(after.moved);
  };
  return (
    <QuickDialog title="New bank, wallet or cash account" intro="Added to Banking and cash and chosen here." submit="Save account" pending={pending} state={state} onClose={onClose}
      more={<Link href="/banking?tab=new" target="_blank" className="text-[13px] font-semibold text-primary hover:underline">Banking and cash ↗</Link>}
      onSave={(form) => start(async () => {
        const result = await quickAddBankAccount(form);
        if (result.added) onAdded(result.added);
        else setState(result);
      })}>
      {base && <input type="hidden" name="base" value={base} />}
      <Text id={`${id}-name`} name="name" label="Account name" state={state} wide required maxLength={120} placeholder="CBE Bole current account" />
      <div>
        <label className="field-label" htmlFor={`${id}-kind`}>Kind</label>
        <select className={`field ${state?.fields?.kind ? "!border-bad" : ""}`} id={`${id}-kind`} name="kind" value={kind} required
          onChange={(e) => { setKind(e.target.value as keyof typeof BANK_KINDS); setParentId(""); setMoved(null); }}>
          {Object.entries(BANK_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {kind === "bank" && <Text id={`${id}-bank`} name="bank_name" label="Bank" state={state} maxLength={100} placeholder="Commercial Bank of Ethiopia" />}
      {kind === "bank" && <Text id={`${id}-number`} name="account_number" label="Account number" state={state} maxLength={40} inputMode="numeric" />}
      {kind === "mobile_money" && <Text id={`${id}-provider`} name="provider" label="Wallet provider" state={state} maxLength={40} placeholder="telebirr" />}
      {kind === "mobile_money" && <Text id={`${id}-wallet`} name="wallet_number" label="Wallet number" state={state} maxLength={30} type="tel" />}
      {choices && (
        <div>
          <label className="field-label" htmlFor={`${id}-currency`}>Currency</label>
          {lockCurrency ? (
            <>
              <input type="hidden" name="currency" value={chosenCurrency} />
              <input className="field" id={`${id}-currency`} value={chosenCurrency} readOnly />
            </>
          ) : (
            <select className={`field ${state?.fields?.currency || note?.refused ? "!border-bad" : ""}`} id={`${id}-currency`} name="currency" value={chosenCurrency}
              onChange={(e) => changeCurrency(e.target.value)}>
              <option value={choices.base}>{choices.base} (the company&apos;s currency)</option>
              {choices.on.length > 0 && <optgroup label="In use">{choices.on.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>}
              {choices.others.length > 0 && (
                <optgroup label={places?.canTurnOn ? "Turn on and use" : "Not turned on yet"}>{choices.others.map((c) => <option key={c} value={c}>{c}</option>)}</optgroup>
              )}
            </select>
          )}
          {state?.fields?.currency ? <p className="mt-1 text-[12px] text-bad">{state.fields.currency[0]}</p>
            : note ? <p className={`mt-1 text-[12px] ${note.refused ? "font-semibold text-bad" : "text-muted"}`}>{note.text}</p> : null}
        </div>
      )}
      <div>
        <label className="field-label" htmlFor={`${id}-parent`}>Sub-account of</label>
        <select className={`field ${state?.fields?.parent_id ? "!border-bad" : ""}`} id={`${id}-parent`} name="parent_id" value={parentId}
          onChange={(e) => { setParentId(e.target.value); setMoved(null); }}>
          <option value="">None (a main account)</option>
          <AccountOptions accounts={parents} />
        </select>
        {state?.fields?.parent_id ? <p className="mt-1 text-[12px] text-bad">{state.fields.parent_id[0]}</p>
          : moved && base ? <p className="mt-1 text-[12px] text-muted">{movedNote(moved, chosenCurrency, base)}</p>
          : parents.length === 0 ? <p className="mt-1 text-[12px] text-muted">No {BANK_KINDS[kind].toLowerCase()} in {chosenCurrency} to put it under yet.</p> : null}
      </div>
      {code !== undefined && (
        <p className="col-span-full text-[13px] text-muted">
          {code ? <>It takes code <span className="num font-semibold text-ink">{code}</span>{parent ? `, beside ${parent.code} ${parent.name}` : ""}.</> : "No free code is left for it: re-code an account in the chart first."}
        </p>
      )}
    </QuickDialog>
  );
}

/** A money account added to a list, in code order. */
export const withBank = <T extends { id: string; code: string }>(list: T[], added: T) =>
  [...list.filter((a) => a.id !== added.id), added].sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));

/** A money account added by "+ Add new", as a Paid from or Received into list holds it (its currency null: the company's). */
export const moneyLine = (b: BankAccountOption) => ({ id: b.id, code: b.code, name: b.name, parent_id: b.parent_id, currency: b.currency ?? null });

/**
 * A Paid from or Received into list with "+ Add new" at its top, for a short form that sends the field as it stands:
 * the account opened in the dialog joins the list and is chosen.
 */
export function MoneyAccountSelect({ id, name, label, accounts, placeholder, required, currency, className, amount, direction = "out" }: {
  id: string; name: string; label: string; accounts: NamedAccount[]; placeholder?: string; required?: boolean; currency?: string; className?: string;
  /** Step 9: the amount this payment moves, for "after this payment" under the list (the balance alone without it). */
  amount?: string; direction?: "out" | "in";
}) {
  const [list, setList] = useState(accounts);
  const [value, setValue] = useState("");
  const [adding, setAdding] = useState(false);
  return (
    <div className={className}>
      <label className="field-label" htmlFor={id}>{label}</label>
      <select className="field" id={id} name={name} value={value} required={required}
        onChange={(e) => (e.target.value === ADD_NEW ? setAdding(true) : setValue(e.target.value))}>
        <option value="" disabled={required}>{placeholder ?? "Choose an account"}</option>
        <option value={ADD_NEW}>+ Add new</option>
        <AccountOptions accounts={list} />
      </select>
      <AccountBalanceHint accounts={list.map((a) => ({ ...a, money: true, balance_currency: a.balance_currency ?? (a as { currency?: string }).currency ?? currency }))}
        selectId={id} amount={amount ?? ""} direction={direction} />
      {adding && (
        <AddBankAccount currency={currency} onClose={() => setAdding(false)}
          onAdded={(b) => {
            setList((l) => withBank(l, moneyLine(b)));
            setValue(b.id);
            setAdding(false);
          }} />
      )}
    </div>
  );
}
