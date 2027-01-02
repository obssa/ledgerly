"use client";

import { Fragment, useActionState, useMemo, useState } from "react";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";
import { ActionForm } from "@/components/ActionForm";
import { AcknowledgedFields } from "@/components/ConfirmEdit";
import type { AckKind } from "@/lib/editWarnings";
import { DateInput } from "@/components/DateInput";
import { LineText } from "@/components/LineText";
import { LineTable } from "@/components/entry/LineTable";
import { Dt } from "@/components/Dt";
import { useStateDraft } from "@/components/FormDrafts";
import Link from "@/components/Link";
import { ADD_NEW, AddAccount, AddBankAccount, AddContact, AddPaymentMethod, withAccount } from "@/components/QuickAdd";
import { methodKey, offeredMethods, withMethod } from "@/lib/paymentMethods";
import { CurrencyRateFields } from "@/components/CurrencyRateFields";
import { Card } from "@/components/ui";
import type { BankAccountOption } from "@/app/(app)/quick-add-actions";
import type { BankDepositDetail, BankDepositOptions, PaymentMethod, PaymentMethodList, TransactionDraftDetail, WaitingPayment } from "@/lib/api";
import type { NewAccountChoice } from "@/lib/chart";
import { todayIn } from "@/lib/dates";
import {
  bankedBad, bankedBody, blankDepositLine, cleanAmount, depositablePayments, depositInBase, depositLinesBody, depositLinesFrom, depositTotals, exchangeDifference, MONEY_KIND,
  ADD_CUSTOMER, ADD_SUPPLIER, addsName, withName, amountsAreOf, depositLineTax, moneyKind, moneyLineNote, newDepositLine, paymentAmount, refusedForDeposit, rowOfSentLine, waitingElsewhereNote, type AmountsAre, type DepositLineInput,
} from "@/lib/deposit";
import { ratesOn } from "@/lib/journal";
import { ALL_COLUMNS, columnsOff, type TrackedColumns } from "@/lib/trackedColumns";
import { toString } from "@/lib/decimal";
import { balanceNote } from "@/lib/accountBalance";
import { methodLabel } from "@/lib/docStatus";
import { formatAmount, formatMoney } from "@/lib/format";
import { treeLabel } from "@/lib/accountTree";
import { AccountOptions } from "@/components/AccountOptions";
import { groupAmount } from "@/lib/amountFormat";
import { field, rows } from "@/lib/transactionDrafts";
import { afterQuickPayment, dismissNote, nameNote, noteDismissed, recordedNotice, waitingFrom, waitingWith, type RecordedPayment } from "@/lib/depositNames";
import { saveDeposit } from "./actions";
import { NameNoteView, QuickReceive, QuickRefund, useOpenForNames } from "./DepositNames";
import { Cur } from "@/components/CompanyCurrency";
import { MoneyInput } from "@/components/MoneyInput";

/** What a deposit line's "+ Add new" may add: money that comes in from income, or goes to an asset such as a loan given. */
const LINE_ACCOUNT_CHOICES: NewAccountChoice[] = ["sales", "other_income", "operating", "cogs", "fixed_asset", "prepayment"];
/** A tracking column's heading, and its name on a phone's card. */
const DIM_LABEL = { class: "Class", project: "Project", location: "Location" } as const;

/**
 * A bank deposit, as on the bank's slip: the account it goes into, the payments waiting in undeposited funds that are
 * banked (ticked), other money banked with them (a line each), cash kept back, and the total. The same form edits a
 * deposit, with the reason; the API keeps the deposit as it was.
 * A deposit is in its account's currency (170). Into an account in another currency than the company's it takes the
 * payments waiting in that currency, at what they were booked at, and its other lines and cash back at its rate; into
 * one in the company's currency it also takes payments in any other, for what the bank gave for them.
 * Other money may carry a VAT or turnover tax code (171), its amounts typed before tax or including it ("Amounts are"):
 * the tax is shown under the line and by rate in the totals, and the API posts it on its own line, as a journal's.
 * A customer or supplier chosen on an other-money line is looked up (step 8): what they have open shows under the line,
 * with Receive against them (a customer's invoices) or Record a refund against it (a supplier's credit or advance), a
 * real payment into undeposited funds that then takes the line's place, ticked; or Keep as other money.
 */
export function DepositForm({ options, deposit, saved, draft, acknowledged = [], columns = ALL_COLUMNS }: {
  /** With the company's payment methods (173; none: the kinds), for the lines and the waiting payments' names. */
  options: BankDepositOptions & { paymentMethods?: PaymentMethodList }; deposit?: BankDepositDetail; saved?: string | null; draft?: TransactionDraftDetail | null;
  /** What the person confirmed in the pop-up on the deposit's page before coming to edit it (sent with the save). */
  acknowledged?: AckKind[];
  /** The class, location and project columns the company shows on this form (Settings › Forms): one turned off is not asked and not sent. */
  columns?: TrackedColumns;
}) {
  const [state, action, pending] = useActionState(saveDeposit, undefined);
  const base = options.base_currency;
  // A deposit saved as a draft (E2) opens again with what was saved: the body the form sent.
  const kept = (n: string) => field(draft?.payload, n);
  const [banks, setBanks] = useState<BankAccountOption[]>(options.bank_accounts);
  const [bankId, setBankId] = useState(deposit?.bank_account.id ?? kept("bank_account_id") ?? options.bank_accounts.find((b) => b.kind === "bank")?.id ?? options.bank_accounts[0]?.id ?? "");
  const [date, setDate] = useState(deposit?.date ?? kept("date") ?? todayIn());
  // The rate an edit was posted at, or a draft kept, is kept until the account's currency changes; else it is looked up.
  const [rate, setRate] = useState(deposit && deposit.currency !== base ? deposit.fx_rate ?? "" : kept("fx_rate") ?? "");
  const [rateKept, setRateKept] = useState(deposit ? deposit.currency !== base : kept("fx_rate") !== undefined);
  // What the bank gave, as typed, for each payment in another currency on a deposit in the company's (by payment id).
  const [banked, setBanked] = useState<Record<string, string>>(() => {
    if (deposit) return Object.fromEntries(deposit.lines.filter((l) => l.payment_id && l.payment).map((l) => [l.payment_id as string, groupAmount(l.amount)]));
    const sent = draft?.payload.banked;
    return sent && typeof sent === "object" && !Array.isArray(sent)
      ? Object.fromEntries(Object.entries(sent as Record<string, unknown>).filter(([, v]) => typeof v === "string").map(([k, v]) => [k, groupAmount(v as string)])) : {};
  });
  const [addingBank, setAddingBank] = useState(false);
  const [accounts, setAccounts] = useState(options.accounts);
  const [addingFor, setAddingFor] = useState<string | null>(null);   // the line key (or "cash_back") whose list is adding an account
  const [selected, setSelected] = useState<string[]>(deposit ? deposit.lines.filter((l) => l.payment_id).map((l) => l.payment_id as string)
    : Array.isArray(draft?.payload.payments) ? draft.payload.payments.filter((p): p is string => typeof p === "string") : []);
  // The waiting payments shown: all, or those by one method, by its name ("Telebirr business", "Cash").
  const [method, setMethod] = useState("");
  // 173: the company's payment methods, with any added from a line's "+ Add new".
  const [methodList, setMethodList] = useState<PaymentMethod[]>(options.paymentMethods?.data ?? []);
  const [addingMethodFor, setAddingMethodFor] = useState<string | null>(null);   // the line key whose method list is adding one
  // Received from: the company's names, with any customer or supplier added from a line (2 Jan 2027).
  const [nameList, setNameList] = useState(options.names);
  const [addingName, setAddingName] = useState<null | { key: string; side: "customer" | "supplier" }>(null);
  const canAddName = Boolean(options.can.add_contact);
  // 171: an edit opens as the deposit was typed; a draft as it was kept; a new one as the company's documents are.
  const [amountsAre, setAmountsAre] = useState<AmountsAre>(deposit?.amounts_are ?? amountsAreOf(kept("amounts_are"), options.amounts_are ?? "exclusive"));
  const [lines, setLines] = useState<DepositLineInput[]>(() => {
    const str = (v: unknown) => (typeof v === "string" || typeof v === "number" ? String(v) : "");
    const kept = deposit ? depositLinesFrom(deposit.lines, deposit.amounts_are === "inclusive") : rows(draft?.payload, "lines").map((l): DepositLineInput => ({
      ...newDepositLine(), contact_id: str(l.contact_id), account_id: str(l.account_id), description: str(l.description), method: str(l.method), payment_method_id: str(l.payment_method_id),
      reference: str(l.reference), amount: groupAmount(str(l.amount)), location_id: str(l.location_id), class_id: str(l.class_id), project_id: str(l.project_id),
      tax_rate_id: str(l.tax_rate_id),
    }));
    return [...kept, ...Array.from({ length: Math.max(3 - kept.length, 1) }, newDepositLine)];
  });
  const [cashBackAccount, setCashBackAccount] = useState(deposit?.cash_back?.account?.id ?? kept("cash_back_account_id") ?? "");
  const [cashBack, setCashBack] = useState(groupAmount(deposit?.cash_back?.amount ?? kept("cash_back_amount")));
  const [tried, setTried] = useState(false);
  // Lines (by key, or "cash_back") whose account was taken off because it became the account deposited into: why, said there.
  const [cleared, setCleared] = useState<Record<string, string>>({});
  // Step 8: what is open for the names chosen on the lines; the notes put away (by line, for its name); the payment or
  // refund being recorded from a line; those recorded since the form opened, waiting now; and what was last recorded.
  const { openBy, lookUp, forget } = useOpenForNames(lines);
  const [dismissed, setDismissed] = useState<Record<string, string>>({});
  const [quick, setQuick] = useState<{ kind: "receive" | "refund"; key: string } | null>(null);
  const [added, setAdded] = useState<WaitingPayment[]>([]);
  const [recordedSays, setRecordedSays] = useState<string | null>(null);
  const allWaiting = waitingWith(options.waiting, added);
  // Kept in this browser until posted; a reopened draft shows what was saved instead.
  const drafts = [
    useStateDraft("deposit-payments", selected, setSelected, !draft),
    useStateDraft("deposit-lines", lines, setLines, !draft),
    useStateDraft("deposit-banked", banked, setBanked, !draft),
  ];

  const bank = banks.find((b) => b.id === bankId);
  // The deposit's currency is its account's (170).
  const currency = bank?.currency ?? base;
  const foreign = currency !== base;
  const { cross, elsewhere } = depositablePayments(allWaiting, currency, base);
  const waiting = allWaiting.filter((p) => !elsewhere.includes(p));
  const elsewhereNote = waitingElsewhereNote(elsewhere, base);
  const methodName = (p: { method: string; payment_method_id?: string | null }) => methodLabel(p.method, p.payment_method_id, methodList);
  const shown = waiting.filter((p) => !method || methodName(p) === method);
  const methods = [...new Set(waiting.map(methodName))];
  // A line's method: the company's one it has (switched off since or not), else the built-in of its kind; "" for none.
  const lineMethods = (l: DepositLineInput) => offeredMethods(methodList, undefined, l.payment_method_id);
  const lineMethod = (l: DepositLineInput) => {
    const offered = lineMethods(l);
    const m = l.payment_method_id ? offered.find((o) => o.id === l.payment_method_id)
      : offered.find((o) => o.works_like === l.method && o.built_in) ?? offered.find((o) => o.works_like === l.method);
    return m ? methodKey(m) : "";
  };
  const chosen = waiting.filter((p) => selected.includes(p.id));
  // 171: the VAT and turnover tax rates in force on the deposit's date, and a line's own when it has another.
  const allRates = useMemo(() => options.tax_rates ?? [], [options.tax_rates]);
  const showTax = allRates.length > 0;
  const inclusive = showTax && amountsAre === "inclusive";
  // 182: out of scope of tax. The Tax column goes, no line counts or sends its tax code (each keeps it, for when the
  // choice is changed back), and the totals carry no tax, as on an invoice.
  const untaxed = showTax && amountsAre === "out_of_scope";
  const taxColumn = showTax && !untaxed;
  const rates = useMemo(() => (untaxed ? [] : allRates), [untaxed, allRates]);
  const inEffect = ratesOn(rates, date || todayIn());
  const rateChoices = (l: DepositLineInput) => [...inEffect, ...rates.filter((r) => r.id === l.tax_rate_id && !inEffect.includes(r))];
  const totals = depositTotals(chosen.map((p) => paymentAmount(p, currency, banked)), lines, cashBack, rates, inclusive);
  const taxed = totals.taxes.length > 0;
  // What the lines come to as typed: the Amount column's own sum.
  const typed = depositTotals([], lines, "").other;
  // In another currency: what the account takes in the company's, as the API books it.
  const inBase = foreign ? depositInBase(chosen.map((p) => p.booked), lines, cashBack, rate, rates, inclusive) : null;
  const difference = foreign ? "0.00" : exchangeDifference(chosen, currency, banked);
  const sentLines = depositLinesBody(lines, untaxed, columnsOff(columns));
  const nothing = chosen.length === 0 && sentLines.length === 0;
  const notPositive = !nothing && (totals.total.startsWith("-") || totals.total === "0.00");
  const cashBackBad = cleanAmount(cashBack || "0") === null || (cleanAmount(cashBack || "0") ?? "0").startsWith("-");
  const lineBad = (l: DepositLineInput) => !blankDepositLine(l) && (!l.account_id || cleanAmount(l.amount) === null || Number(cleanAmount(l.amount)) === 0);
  const problem = nothing ? "Tick a payment to deposit, or add other money on a line."
    : chosen.some((p) => bankedBad(p, currency, banked)) ? `Enter what the bank gave, in ${base}, for each payment in another currency.`
    : foreign && inBase === null ? `Enter the exchange rate: what 1 ${currency} is in ${base}.`
    : lines.some(lineBad) ? "Each line needs an account and an amount (remove a line you do not need)."
      : cashBackBad ? "Cash back is an amount of zero or more."
        : cashBack && Number(cleanAmount(cashBack)) > 0 && !cashBackAccount ? "Choose where the cash back goes."
          : notPositive ? "What goes into the account must be more than nothing: lower the cash back." : null;

  // The API's messages, mapped to the rows they are about.
  const fields = state?.fields ?? {};
  const lineError = (key: string, field: string) => {
    for (const [k, v] of Object.entries(fields)) {
      const m = /^lines\.(\d+)\.(\w+)$/.exec(k);
      if (m && m[2] === field && rowOfSentLine(lines, Number(m[1])) === key) return v[0];
    }
    return null;
  };
  const paymentError = (id: string) => {
    for (const [k, v] of Object.entries(fields)) {
      const m = /^payments\.(\d+)$/.exec(k);
      if ((m && chosen[Number(m[1])]?.id === id) || k === `banked.${id}`) return v[0];
    }
    return null;
  };

  const unclear = (key: string) => setCleared((c) => (key in c ? Object.fromEntries(Object.entries(c).filter(([k]) => k !== key)) : c));
  const setLine = (key: string, change: Partial<DepositLineInput>) => {
    if (change.account_id !== undefined) unclear(key);
    setLines((ls) => {
      const next = ls.map((l) => (l.key === key ? { ...l, ...change } : l));
      // Typing on the last line opens another.
      return blankDepositLine(next[next.length - 1]) ? next : [...next, newDepositLine()];
    });
  };
  // The bank account being deposited into is not offered, but still heads its own sub-accounts (as do main accounts
  // a deposit may not use).
  const accountOptions = useMemo(() => accounts.filter((a) => a.id !== bankId), [accounts, bankId]);
  const accountsAll = useMemo(() => [...accounts, ...(options.accounts_above ?? [])], [accounts, options.accounts_above]);
  const accountById = useMemo(() => new Map(accounts.map((a) => [a.id, a])), [accounts]);
  // Those kept in a third currency are listed greyed, with why (170).
  const refused = refusedForDeposit(accounts, currency, base);
  // Money accounts say their kind, as the deposit account list does, and an account in another currency says it:
  // "11003 NIB current (Bank)", "11040 Dashen USD (Bank, USD)".
  const lineLabel = (a: (typeof accounts)[number] & { depth: number }) => {
    const kind = moneyKind(a);
    const words = [kind ? MONEY_KIND[kind] : null, a.currency && a.currency !== base ? a.currency : null].filter(Boolean);
    return words.length > 0 ? `${treeLabel(a)} (${words.join(", ")})` : treeLabel(a);
  };
  // A deposit account that a line (or the cash back) already names is taken off it, and the line says why, rather than
  // its list quietly showing "Choose an account" while the account is still sent.
  // So is an account kept in a currency the new deposit account's cannot take (170).
  const chooseBank = (id: string, b = banks.find((x) => x.id === id)) => {
    setBankId(id);
    const named = b ? `${b.code} ${b.name}` : "This account";
    const next = b?.currency ?? base;
    if (next !== currency) {
      setRate("");
      setRateKept(false);
    }
    const refusedNext = refusedForDeposit(accounts, next, base);
    const why = (accountId: string, place: string) => {
      const a = accountById.get(accountId);
      return a && refusedNext[accountId] ? `${a.code} ${a.name} is kept in ${a.currency}, which a deposit in ${next} cannot take, so it was taken off ${place}.` : null;
    };
    const out: Record<string, string> = {};
    for (const l of lines) {
      const off = l.account_id === id ? `${named} is now the account deposited into, so it was taken off this line. Choose where the money came from.` : why(l.account_id, "this line");
      if (off) out[l.key] = off;
    }
    if (Object.keys(out).length > 0) setLines((ls) => ls.map((l) => (l.key in out ? { ...l, account_id: "" } : l)));
    const backOff = cashBackAccount === id ? `${named} is now the account deposited into, so it was taken off the cash back. Choose where the cash back goes.`
      : why(cashBackAccount, "the cash back");
    if (backOff) {
      setCashBackAccount("");
      out.cash_back = backOff;
    }
    setCleared(out);   // notes from an earlier choice of deposit account no longer apply
  };
  // Tracking columns, in the order every form's lines have them: class, project, location. One the company turned off
  // for this form is left out, as one with nothing to choose is.
  const dimsOf = (kind: "class" | "project" | "location") => (columns[kind] ? options.dimensions.filter((d) => d.kind === kind) : []);
  const dims = { class: dimsOf("class"), project: dimsOf("project"), location: dimsOf("location") };
  const dimCols = (Object.keys(dims) as (keyof typeof dims)[]).filter((k) => dims[k].length > 0);
  const nameKind: Record<string, string> = { customer: "Customers", supplier: "Suppliers", other: "Others" };
  // Step 8: the name on a line, and what the deposit says about what is open for them in its currency.
  const nameOn = (l: DepositLineInput) => (l.contact_id ? nameList.find((n) => n.id === l.contact_id) : undefined);
  const noteFor = (l: DepositLineInput) => {
    const named = nameOn(l);
    const open = named && named.kind !== "other" ? openBy[named.id] : undefined;
    return named && open && !noteDismissed(dismissed, l.key, named.id) ? nameNote(open, named.name, currency) : null;
  };
  const chooseName = (key: string, id: string) => {
    setLine(key, { contact_id: id });
    const kind = nameList.find((n) => n.id === id)?.kind;
    if (kind === "customer" || kind === "supplier") lookUp(id, kind);
  };
  const quickLine = quick ? lines.find((l) => l.key === quick.key) : undefined;
  const quickName = quickLine ? nameOn(quickLine) : undefined;
  const quickNote = quickLine ? noteFor(quickLine) : null;
  // The payment or refund just recorded waits in undeposited funds: it is ticked here in the line's place (or the line
  // keeps what is over), and what the name has open is asked for again.
  const recorded = (kind: "payment" | "refund", key: string, who: { id: string; name: string; kind: "customer" | "supplier" }) => (p: RecordedPayment) => {
    const payment = waitingFrom(p, base);
    const next = afterQuickPayment({ lines, selected, waiting: added }, key, payment);
    setAdded(next.waiting);
    setSelected(next.selected);
    setLines(next.lines);
    if (method && method !== payment.method) setMethod("");
    setQuick(null);
    setRecordedSays(recordedNotice(kind, who.name, payment, next.rest));
    forget(who.id);
    if (next.lines.some((l) => l.contact_id === who.id)) lookUp(who.id, who.kind);
  };

  return (
    <ActionForm action={action} state={state} pending={pending} resetOnSuccess={false} draft={!draft} drafts={draft ? [] : drafts} className="flex flex-col gap-4"
      onSubmit={(e) => {
        // Save draft keeps the deposit as it stands, finished or not; posting checks it.
        const by = (e.nativeEvent as unknown as SubmitEvent).submitter;
        if (by instanceof HTMLButtonElement && by.value === "draft") return;
        if (problem) {
          e.preventDefault();
          setTried(true);
        }
      }}>
      {saved && <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">Deposit {saved} is saved and posted. This is a new one.</p>}
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {deposit && <input type="hidden" name="id" value={deposit.id} />}
      {deposit && <AcknowledgedFields kinds={acknowledged} />}
      {draft && <>
        <input type="hidden" name="draft_id" value={draft.id} />
        <input type="hidden" name="draft_version" value={draft.lock_version} />
      </>}
      <input type="hidden" name="payments" value={JSON.stringify(chosen.map((p) => p.id))} />
      <input type="hidden" name="lines" value={JSON.stringify(sentLines)} />
      <input type="hidden" name="banked" value={JSON.stringify(bankedBody(chosen, currency, banked))} />
      {showTax && <input type="hidden" name="amounts_are" value={amountsAre} />}

      <Card label="Deposit">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] items-start gap-4">
          <div>
            <label className="field-label" htmlFor="bank_account_id">Account</label>
            <select className={`field ${fields.bank_account_id ? "!border-bad" : ""}`} id="bank_account_id" name="bank_account_id" value={bankId} required
              aria-describedby="bank_balance" onChange={(e) => (e.target.value === ADD_NEW ? setAddingBank(true) : chooseBank(e.target.value))}>
              {bankId === "" && <option value="">Choose the account</option>}
              <option value={ADD_NEW}>+ Add new</option>
              {/* Every account, each with its currency: the deposit is in it (170). */}
              <AccountOptions accounts={banks} label={(b) => `${treeLabel(b)} (${MONEY_KIND[b.kind]}, ${b.currency ?? base})`}
                note={(b) => balanceNote({ balance: b.balance, balance_currency: b.currency ?? base })} />
            </select>
            <p id="bank_balance" className="mt-1.5 text-[13px] text-muted">
              {fields.bank_account_id ? <span className="text-bad">{fields.bank_account_id[0]}</span> : bank?.balance !== undefined ? <>Balance <span className="num">{formatAmount(bank.balance)}</span> {currency}</> : "Where the money is banked."}
            </p>
          </div>
          <div>
            <label className="field-label" htmlFor="date">Date</label>
            <DateInput className={`field ${fields.date ? "!border-bad" : ""}`} id="date" name="date" defaultValue={date} max={todayIn()} required onValue={setDate} />
            {fields.date && <p className="mt-1 text-[12px] text-bad">{fields.date[0]}</p>}
          </div>
          {foreign && (
            <div>
              {/* Asked again when the account's currency changes; a rate typed, or the one an edit was posted at, stays. */}
              <CurrencyRateFields key={currency} chooseCurrency={false} currencies={[base, currency]} base={base} currency={currency} onCurrency={() => undefined}
                date={date} rate={rate} onRate={setRate} invalidRate={Boolean(fields.fx_rate)} typedAtStart={rateKept} />
              {fields.fx_rate && <p className="mt-1 text-[12px] text-bad">{fields.fx_rate[0]}</p>}
            </div>
          )}
          <div>
            <label className="field-label" htmlFor="slip_number">Deposit slip no.</label>
            <input className={`field ${fields.slip_number ? "!border-bad" : ""}`} id="slip_number" name="slip_number" maxLength={40} autoComplete="off"
              defaultValue={deposit?.slip_number ?? kept("slip_number") ?? ""} placeholder="As on the bank's slip" />
          </div>
          <div className="self-end text-right">
            <div className="text-[13px] text-muted">{deposit ? `Deposit ${deposit.number}, version ${deposit.version + 1}` : `Deposit ${options.next_number}`}</div>
            <div className="text-[13px] font-semibold text-muted">Amount</div>
            <div className="num text-[28px] font-bold leading-tight">{formatAmount(totals.total)} <span className="text-[15px] text-muted">{currency}</span></div>
            {foreign && <div className="num text-[13px] text-muted">{inBase === null ? `In ${base} at the rate` : `${base} ${formatAmount(inBase)}`}</div>}
          </div>
        </div>
      </Card>

      <Card label="Payments waiting" className="!p-2">
        <div className="flex flex-wrap items-end justify-between gap-3 px-3 pt-2">
          <div>
            <h2 className="text-[15px] font-bold">Select the payments included in this deposit</h2>
            <p className="text-[13px] text-muted">
              {foreign ? `Payments in ${currency} received into undeposited funds that are not on a deposit yet.` : "Payments received into undeposited funds that are not on a deposit yet."}
              {cross.length > 0 && ` One in another currency goes in for what the bank gave, in ${base}: the difference from what it was booked at is an exchange gain or loss.`}
            </p>
          </div>
          {methods.length > 1 && (
            <div>
              <label className="field-label" htmlFor="method_filter">Payment method</label>
              <select className="field" id="method_filter" value={method} onChange={(e) => setMethod(e.target.value)}>
                <option value="">All methods</option>
                {methods.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
          )}
        </div>
        {fields.payments && <p role="alert" className="mx-3 mt-2 text-[13px] text-bad">{fields.payments[0]}</p>}
        {recordedSays && <p role="status" className="mx-3 mt-2 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{recordedSays}</p>}
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr>
              <th scope="col" className="w-10">
                <input type="checkbox" className="size-4" aria-label="Select all shown" disabled={shown.length === 0}
                  checked={shown.length > 0 && shown.every((p) => selected.includes(p.id))}
                  onChange={(e) => setSelected((s) => (e.target.checked ? [...new Set([...s, ...shown.map((p) => p.id)])] : s.filter((id) => !shown.some((p) => p.id === id))))} />
              </th>
              <th scope="col">Received from</th><th scope="col">Date</th><th scope="col">Method</th><th scope="col">Ref no.</th><th scope="col" className="!text-right">Amount<Cur code={currency} /></th>
              {cross.length > 0 && <th scope="col" className="w-[10rem] !text-right">Banked ({base})</th>}
            </tr></thead>
            <tbody>
              {shown.length === 0 && (
                <tr><td colSpan={cross.length > 0 ? 7 : 6} className="text-muted">
                  {waiting.length > 0 ? "No payments by this method." : elsewhere.length > 0 ? `No payments in ${currency} are waiting to be deposited.` : "No payments are waiting to be deposited."}
                </td></tr>
              )}
              {shown.map((p) => {
                const bad = paymentError(p.id) ?? (tried && selected.includes(p.id) && bankedBad(p, currency, banked) ? `Enter what the bank gave, in ${base}.` : null);
                const other = p.currency !== currency;
                return (
                  <tr key={p.id} className={bad ? "bg-bad-tint" : undefined}>
                    <td><input type="checkbox" className="size-4" aria-label={`Deposit ${other ? `${p.currency} ` : ""}${formatAmount(p.amount)} from ${p.received_from ?? "a customer"}`}
                      checked={selected.includes(p.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, p.id] : s.filter((id) => id !== p.id)))} /></td>
                    <td>{p.received_from ?? "—"}{bad && <div className="text-[12px] text-bad">{bad}</div>}</td>
                    <td className="num"><Dt v={p.date} /></td>
                    <td>{methodName(p)}</td>
                    <td className="num">{p.reference ?? "—"}</td>
                    <td className="num text-right">{other ? `${p.currency} ` : ""}{formatAmount(p.amount)}</td>
                    {cross.length > 0 && (
                      <td className="num text-right">
                        {other ? <>
                          <input className={`field num text-right ${bad ? "!border-bad" : ""}`} aria-label={`What the bank gave, in ${base}, for ${p.currency} ${formatAmount(p.amount)} from ${p.received_from ?? "a customer"}`}
                            inputMode="decimal" autoComplete="off" value={banked[p.id] ?? ""} placeholder={groupAmount(p.booked)}
                            onChange={(e) => setBanked((b) => ({ ...b, [p.id]: e.target.value }))} />
                          <div className="mt-1 text-[12px] text-muted">Booked at {formatAmount(p.booked)}</div>
                        </> : formatAmount(p.amount)}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
            {waiting.length > 0 && (
              <tfoot><tr className="font-semibold"><td colSpan={cross.length > 0 ? 6 : 5}>{chosen.length} of {waiting.length} selected</td><td className="num text-right">{formatAmount(totals.payments)}</td></tr></tfoot>
            )}
          </table>
        </div>
        {elsewhereNote && <p className="px-3 pb-2 pt-1 text-[13px] text-muted">{elsewhereNote}</p>}
      </Card>

      <Card label="Other funds" className="!p-2">
        <div className="flex flex-wrap items-end justify-between gap-3 px-3 pt-2">
          <div>
            <h2 className="text-[15px] font-bold">Add funds to this deposit</h2>
            <p className="text-[13px] text-muted">Other money banked on the same slip: a loan, a refund from a supplier, money the owner put in. A negative amount takes money out (a bank fee).</p>
          </div>
          {showTax && (
            <div>
              {/* 171: as on an invoice. The amounts typed are before tax, or include it. */}
              <label className="field-label" htmlFor="amounts_are">Amounts are</label>
              <select className={`field ${fields.amounts_are ? "!border-bad" : ""}`} id="amounts_are" value={amountsAre} aria-describedby={untaxed ? "amounts-are-note" : undefined}
                onChange={(e) => setAmountsAre(amountsAreOf(e.target.value))}>
                <option value="exclusive">Exclusive of tax</option>
                <option value="inclusive">Inclusive of tax</option>
                <option value="out_of_scope">Out of scope of tax</option>
              </select>
              {untaxed && <p id="amounts-are-note" className="mt-1.5 max-w-[17rem] text-[13px] text-muted">No tax on any line, and left off the VAT return.</p>}
            </div>
          )}
        </div>
        {/* The lines never scroll sideways (28 Dec 2026): the figures and lists keep a set width, the name, the account
            and the description share the rest, and tracking (class, location, project) is columns of the line, so a
            line is one row. With tracking columns the name and the account take a little less. */}
        <LineTable>
          <table className="tbl tbl-tight line-cards">
            <thead><tr>
              <th scope="col" className="w-8">#</th><th scope="col" className={dimCols.length > 0 ? "w-[15%]" : "w-[17%]"}>Received from</th><th scope="col" className={dimCols.length > 0 ? "w-[18%]" : "w-[22%]"}>Account</th><th scope="col">Description</th>
              <th scope="col" className="w-[9rem]">Method</th><th scope="col" className="w-[8rem]">Ref no.</th><th scope="col" className="w-[9.5rem] !text-right">Amount<Cur code={currency} /></th>
              {taxColumn && <th scope="col" className="w-[10rem]">Tax</th>}
              {dimCols.map((k) => <th key={k} scope="col" className="w-[9.5rem]">{DIM_LABEL[k]}</th>)}
              <th scope="col" className="w-10"><span className="sr-only">Remove</span></th>
            </tr></thead>
            <tbody>
              {lines.map((l, i) => {
                const accountBad = lineError(l.key, "account_id") ?? (tried && !blankDepositLine(l) && !l.account_id ? "Choose the account." : null);
                const amountBad = lineError(l.key, "amount") ?? (tried && !blankDepositLine(l) && (cleanAmount(l.amount) === null || Number(cleanAmount(l.amount)) === 0) ? "Enter the amount." : null);
                const nameBad = lineError(l.key, "contact_id");
                const taxBad = lineError(l.key, "tax_rate_id");
                const methodBad = lineError(l.key, "method") ?? lineError(l.key, "payment_method_id");
                const lineTaxed = depositLineTax(l, rates, inclusive).tax;
                const note = moneyLineNote(accountById.get(l.account_id), bank, l.description);
                const says = noteFor(l);
                const named = nameOn(l);
                return (
                  <Fragment key={l.key}>
                  <tr className={says && named ? "line-has-more" : undefined}>
                    <td className="num text-muted max-sm:hidden">{i + 1}</td>
                    <td data-label="Received from">
                      <select className={`field min-w-[140px] ${nameBad ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} received from`} value={l.contact_id}
                        aria-describedby={says ? `name-note-${l.key}` : undefined}
                        onChange={(e) => {
                          // "+ Add new customer" or "+ Add new supplier" opens the small form; the line keeps its name until one is saved.
                          const side = addsName(e.target.value);
                          if (side) setAddingName({ key: l.key, side });
                          else chooseName(l.key, e.target.value);
                        }}>
                        <option value="">—</option>
                        {canAddName && <option value={ADD_CUSTOMER}>+ Add new customer</option>}
                        {canAddName && <option value={ADD_SUPPLIER}>+ Add new supplier</option>}
                        {(["customer", "supplier", "other"] as const).map((k) => {
                          const names = nameList.filter((n) => n.kind === k);
                          return names.length ? <optgroup key={k} label={nameKind[k]}>{names.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}</optgroup> : null;
                        })}
                      </select>
                      {nameBad && <div className="mt-1 text-[12px] text-bad">{nameBad}</div>}
                    </td>
                    <td data-label="Account" className="line-wide">
                      <select className={`field min-w-[180px] ${accountBad ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} account`} value={l.account_id}
                        aria-invalid={Boolean(accountBad) || undefined}
                        onChange={(e) => (e.target.value === ADD_NEW ? setAddingFor(l.key) : setLine(l.key, { account_id: e.target.value }))}>
                        <option value="">Choose an account</option>
                        <option value={ADD_NEW}>+ Add new</option>
                        <AccountOptions accounts={accountOptions} all={accountsAll} label={lineLabel} refused={refused} />
                      </select>
                      {cleared[l.key] ? <div className={`mt-1 max-w-[320px] text-[12px] ${accountBad ? "text-bad" : "text-muted"}`}>{cleared[l.key]}</div>
                        : accountBad && <div className="mt-1 text-[12px] text-bad">{accountBad}</div>}
                      {note && (
                        <div className={`mt-1 max-w-[320px] text-[12px] ${note.transfer ? "text-warn" : "text-muted"}`}>
                          {note.text}{note.transfer && <> <Link href="/banking?tab=transfer" className="font-semibold underline">Transfer</Link>.</>}
                          {note.capital && <> {note.capital}</>}
                        </div>
                      )}
                    </td>
                    <td data-label="Description" className="line-wide"><LineText className="min-w-[160px]" aria-label={`Line ${i + 1} description`} value={l.description} maxLength={500}
                      onChange={(e) => setLine(l.key, { description: e.target.value })} /></td>
                    <td data-label="Method">
                      <select className={`field ${methodBad ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} method`} value={lineMethod(l)} aria-invalid={Boolean(methodBad) || undefined}
                        onChange={(e) => {
                          if (e.target.value === ADD_NEW) return setAddingMethodFor(l.key);
                          const m = lineMethods(l).find((o) => methodKey(o) === e.target.value);
                          setLine(l.key, m ? { method: m.works_like, payment_method_id: m.id } : { method: "", payment_method_id: "" });
                        }}>
                        <option value="">—</option>
                        {options.paymentMethods?.can.add && <option value={ADD_NEW}>+ Add new</option>}
                        {lineMethods(l).map((m) => <option key={methodKey(m)} value={methodKey(m)}>{m.name}{m.active ? "" : " (switched off)"}</option>)}
                      </select>
                      {methodBad && <div className="mt-1 text-[12px] text-bad">{methodBad}</div>}
                    </td>
                    <td data-label="Ref no."><input className="field" aria-label={`Line ${i + 1} reference`} value={l.reference} maxLength={60}
                      onChange={(e) => setLine(l.key, { reference: e.target.value })} /></td>
                    <td data-label={`Amount (${currency})`}>
                      <input className={`field num text-right ${amountBad ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} amount`} inputMode="decimal" autoComplete="off"
                        value={l.amount} aria-invalid={Boolean(amountBad) || undefined} onChange={(e) => setLine(l.key, { amount: e.target.value })} />
                      {amountBad && <div className="mt-1 text-[12px] text-bad">{amountBad}</div>}
                    </td>
                    {taxColumn && (
                      <td data-label="Tax">
                        <select className={`field ${taxBad ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} tax`} value={l.tax_rate_id}
                          aria-invalid={Boolean(taxBad) || undefined} aria-describedby={lineTaxed !== 0n ? `tax-note-${l.key}` : undefined}
                          onChange={(e) => setLine(l.key, { tax_rate_id: e.target.value })}>
                          <option value="">—</option>
                          {rateChoices(l).map((r) => <option key={r.id} value={r.id}>{r.code} · {r.name}</option>)}
                        </select>
                        {taxBad ? <div className="mt-1 text-[12px] text-bad">{taxBad}</div> : lineTaxed !== 0n && (
                          <span id={`tax-note-${l.key}`} className="mt-1 block text-[12px] text-muted">
                            {inclusive ? "of which tax " : lineTaxed < 0n ? "less tax " : "+ tax "}<span className="num">{formatAmount(toString(lineTaxed < 0n ? -lineTaxed : lineTaxed))}</span>
                          </span>
                        )}
                      </td>
                    )}
                    {dimCols.map((k) => {
                      const col = `${k}_id` as "location_id" | "class_id" | "project_id";
                      return (
                        <td key={k} data-label={DIM_LABEL[k]}>
                          <select className={`field min-w-[8.5rem] ${lineError(l.key, col) ? "!border-bad" : ""}`} aria-label={`Line ${i + 1} ${k}`} value={l[col]}
                            onChange={(e) => setLine(l.key, { [col]: e.target.value })}>
                            <option value="">—</option>
                            {dims[k].map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                          </select>
                        </td>
                      );
                    })}
                    <td className="line-remove">
                      <button type="button" className="rounded px-2 text-lg text-muted hover:text-bad" aria-label={`Remove line ${i + 1}`}
                        onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [newDepositLine()]))}>×</button>
                    </td>
                  </tr>
                  {/* What is open for the line's name (step 8), on a row under the line it belongs to; only these lines have
                      one. The line's tracking is columns of the line itself. */}
                  {says && named && (
                    <tr className="line-more">
                      <td className="max-sm:hidden" />
                      <td colSpan={(taxColumn ? 8 : 7) + dimCols.length} className="line-wide">
                        <div id={`name-note-${l.key}`}>
                          <NameNoteView note={says} contactId={named.id} currency={currency}
                            onReceive={() => setQuick({ kind: "receive", key: l.key })} onRefund={() => setQuick({ kind: "refund", key: l.key })}
                            onKeep={() => setDismissed((d) => dismissNote(d, l.key, named.id))} />
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot><tr className="font-semibold"><td colSpan={6} className="max-sm:hidden">Other funds total</td><td data-label="Other funds total" className="num text-right">{formatAmount(typed)}</td>{taxColumn && <td className="max-sm:hidden" />}<td colSpan={1 + dimCols.length} className="max-sm:hidden" /></tr></tfoot>
          </table>
        </LineTable>
        <div className="flex flex-wrap gap-2 px-3 pb-2">
          <button type="button" className="btn" onClick={() => setLines((ls) => [...ls, newDepositLine(), newDepositLine()])}>Add lines</button>
          <button type="button" className="btn" onClick={() => setLines([newDepositLine(), newDepositLine(), newDepositLine()])}>Clear all lines</button>
        </div>
      </Card>

      <Card label="Memo and cash back">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] items-start gap-6">
          <div>
            <label className="field-label" htmlFor="memo">Memo</label>
            <textarea className="field min-h-[84px] [field-sizing:content]" id="memo" name="memo" maxLength={4000} defaultValue={deposit?.memo ?? kept("memo") ?? ""} />
          </div>
          <div className="grid gap-3">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3">
              <div>
                <label className="field-label" htmlFor="cash_back_account_id">Cash back goes to</label>
                <select className={`field ${fields.cash_back_account_id || (tried && Number(cleanAmount(cashBack) ?? 0) > 0 && !cashBackAccount) ? "!border-bad" : ""}`}
                  id="cash_back_account_id" name="cash_back_account_id" value={cashBackAccount}
                  onChange={(e) => {
                    if (e.target.value === ADD_NEW) return setAddingFor("cash_back");
                    unclear("cash_back");
                    setCashBackAccount(e.target.value);
                  }}>
                  <option value="">—</option>
                  <option value={ADD_NEW}>+ Add new</option>
                  <AccountOptions accounts={accountOptions} all={accountsAll} label={lineLabel} refused={refused} />
                </select>
                {cleared.cash_back && <p className="mt-1 text-[12px] text-muted">{cleared.cash_back}</p>}
              </div>
              <div>
                <label className="field-label" htmlFor="cash_back_amount">Cash back amount</label>
                <MoneyInput currency={currency} className={`text-right ${fields.cash_back_amount || (tried && cashBackBad) ? "!border-bad" : ""}`} id="cash_back_amount" name="cash_back_amount"
 value={cashBack} onChange={(e) => setCashBack(e.target.value)} />
                {fields.cash_back_amount && <p className="mt-1 text-[12px] text-bad">{fields.cash_back_amount[0]}</p>}
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="cash_back_memo">Cash back memo</label>
              <input className="field" id="cash_back_memo" name="cash_back_memo" maxLength={255} defaultValue={deposit?.cash_back?.memo ?? kept("cash_back_memo") ?? ""} />
            </div>
          </div>
        </div>
        <dl data-assist="deposit-totals" className="ml-auto mt-4 grid w-full max-w-[360px] grid-cols-[1fr_auto] gap-x-6 gap-y-1 text-sm">
          <dt className="text-muted">Payments</dt><dd className="num text-right">{formatAmount(totals.payments)}</dd>
          <dt className="text-muted">{taxed ? "Other funds before tax" : "Other funds"}</dt><dd className="num text-right">{formatAmount(totals.other)}</dd>
          {/* 171: before tax, then each rate's tax on what is at it, as a document's totals show it. */}
          {taxed && <>
            <dt className="border-t border-line pt-1 text-muted">Subtotal</dt><dd className="num border-t border-line pt-1 text-right">{formatAmount(totals.subtotal)}</dd>
            {totals.taxes.map((t) => (
              <Fragment key={t.id}><dt className="text-muted">{t.name} on {formatAmount(t.taxable)}</dt><dd className="num text-right">{formatAmount(t.tax)}</dd></Fragment>
            ))}
          </>}
          <dt className="text-muted">Cash back</dt><dd className="num text-right">{totals.cashBack === "0.00" ? "0.00" : `−${formatAmount(totals.cashBack)}`}</dd>
          <dt className="border-t-2 border-ink pt-1 font-bold">Total banked</dt>
          <dd className="num border-t-2 border-ink pt-1 text-right font-bold">{formatMoney(totals.total, currency)}</dd>
          {foreign && <>
            <dt className="text-muted">In {base}{inBase !== null && `, at ${rate.trim()}`}</dt><dd className="num text-right">{inBase === null ? "—" : formatAmount(inBase)}</dd>
          </>}
        </dl>
        {difference !== "0.00" && (
          <p className="ml-auto mt-2 max-w-[360px] text-right text-[13px] text-muted">
            {difference.startsWith("-")
              ? `The bank gave ${formatAmount(difference.slice(1))} less than these payments were booked at: an exchange loss.`
              : `The bank gave ${formatAmount(difference)} more than these payments were booked at: an exchange gain.`}
          </p>
        )}
      </Card>

      {deposit && (
        <Card label="Reason">
          <label className="field-label" htmlFor="reason">What changed and why</label>
          <textarea className={`field min-h-[64px] [field-sizing:content] ${fields.reason ? "!border-bad" : ""}`} id="reason" name="reason" required minLength={3} maxLength={500}
            placeholder="The second cheque was banked the next week" />
          {fields.reason && <p className="mt-1 text-[12px] text-bad">{fields.reason[0]}</p>}
          <p className="mt-1.5 text-[13px] text-muted">The deposit keeps its number and shows the new figures; the version before stays in its History. Nothing is deleted.</p>
        </Card>
      )}

      {tried && problem && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem}</p>}
      <EntryBar cancel={deposit ? `/banking/deposits/${encodeURIComponent(deposit.id)}` : "/banking/deposits"}>
        {/* E2: a new deposit may be kept as a draft to finish later; nothing is in the books until it is posted. A
            reopened draft is posted and opens; a posted deposit being edited is saved or left as it is. */}
        <SaveButtons intent="post" pending={pending} draft={deposit ? false : "free"} andNew={!deposit && !draft} />
      </EntryBar>

      {addingBank && (
        <AddBankAccount banks={banks} onClose={() => setAddingBank(false)}
          onAdded={(b) => {
            setBanks((l) => [...l.filter((x) => x.id !== b.id), b].sort((x, y) => x.code.localeCompare(y.code, undefined, { numeric: true })));
            chooseBank(b.id, b);
            setAddingBank(false);
          }} />
      )}
      {quick?.kind === "receive" && quickLine && quickName && quickName.kind === "customer" && quickNote && (
        <QuickReceive customer={quickName} owed={quickNote.owed} currency={currency} base={base} date={date} rate={rate} line={quickLine}
          methods={methodList} canAddMethod={Boolean(options.paymentMethods?.can.add)}
          onClose={() => setQuick(null)} onRecorded={recorded("payment", quickLine.key, { id: quickName.id, name: quickName.name, kind: "customer" })} />
      )}
      {quick?.kind === "refund" && quickLine && quickName && quickName.kind === "supplier" && quickNote && quickNote.credits.length > 0 && (
        <QuickRefund supplier={quickName} credits={quickNote.credits} currency={currency} base={base} date={date} rate={rate} line={quickLine}
          methods={methodList} canAddMethod={Boolean(options.paymentMethods?.can.add)}
          onClose={() => setQuick(null)} onRecorded={recorded("refund", quickLine.key, { id: quickName.id, name: quickName.name, kind: "supplier" })} />
      )}
      {addingFor && (
        <AddAccount choices={LINE_ACCOUNT_CHOICES} onClose={() => setAddingFor(null)}
          onAdded={(a) => {
            const added = { ...a, type: "", subtype: null, system_key: null, parent_id: null, currency: base };
            setAccounts((l) => withAccount(l, added) as typeof l);
            if (addingFor === "cash_back") {
              unclear("cash_back");
              setCashBackAccount(a.id);
            } else setLine(addingFor, { account_id: a.id });
            setAddingFor(null);
          }} />
      )}
      {addingName && (
        <AddContact side={addingName.side} terms={options.payment_terms ?? []} currencies={options.currencies ?? [base]} baseCurrency={base} country={options.country}
          onClose={() => setAddingName(null)}
          onAdded={(c) => {
            // Listed with the others of its kind and chosen on the line it was added from. Nothing is open for a new name, so nothing is looked up.
            setNameList((list) => withName(list, { id: c.id, name: c.name, kind: addingName.side }));
            setLine(addingName.key, { contact_id: c.id });
            setAddingName(null);
          }} />
      )}
      {addingMethodFor && (
        <AddPaymentMethod onClose={() => setAddingMethodFor(null)}
          onAdded={(m) => {
            setMethodList((list) => withMethod(list, m));
            setLine(addingMethodFor, { method: m.works_like, payment_method_id: m.id });
            setAddingMethodFor(null);
          }} />
      )}
    </ActionForm>
  );
}
