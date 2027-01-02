"use client";
import { DateInput } from "@/components/DateInput";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";

import { Dt } from "@/components/Dt";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Card } from "@/components/ui";
import type { PayOptions } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { allocationBlock, allocationCheck, alreadyWithheld, amountFollowing, exchangeNote, exchangeOnPayment, inBase, keptLeftOver, openAmounts, openingCurrency, otherCurrencies, otherCurrencyGuess, paymentAccountChoices, paymentCurrencies, paymentInFull, paymentTotals, spreadOverOwed, suggestedWithholding, withholdingBasis, withholdingHint } from "@/lib/payments";
import { PaymentRateFields, usePaymentRate, useRowsInBase } from "@/components/PaymentRate";
import { CurrencyGuess } from "@/components/CurrencyGuess";
import { AllocationSummary } from "@/components/AllocationSummary";
import { OtherCurrencies } from "@/components/OtherCurrencies";
import { itemLabel } from "@/lib/applications";
import { editPaymentMade, payBills } from "../actions";
import { EditingPosted } from "../../payments/EditingPayment";
import type { PaymentEditing } from "@/lib/paymentEdit";
import { todayIn } from "@/lib/dates";
import { treeLabel } from "@/lib/accountTree";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import { TransferFirst } from "@/components/TransferFirst";
import { PayingAccountOptions } from "@/components/PayingAccountOptions";
import { ADD_NEW, AddBankAccount, PaymentMethodSelect, moneyLine, withBank } from "@/components/QuickAdd";
import { KINDS, methodKey, offeredMethods, startingMethod } from "@/lib/paymentMethods";
import type { PaymentMethod, TransactionDraftDetail } from "@/lib/api";
import { formDataOf } from "@/lib/formData";
import { AcknowledgedFields, ConfirmOnSave, useConfirmResubmit } from "@/components/ConfirmEdit";
import { groupAmount, plainAmount } from "@/lib/amountFormat";
import { ThingsToCheck } from "@/components/assist/ThingsToCheck";
import { field, rows } from "@/lib/transactionDrafts";
import { typedById, typedList, type TypedById } from "@/lib/allocations";

/**
 * A payment to the chosen supplier, allocated to their open bills (by due date with one click). What it settles is the
 * amount paid plus the tax withheld; the country pack's withholding rule is offered as a suggestion, worked out on the
 * price before VAT. Anything not allocated is an advance to the supplier. An amount owed to the supplier by journal is
 * paid like a bill (141). Save draft keeps it to finish later (E2);
 * `draft` opens one again with what was saved, and recording it posts the draft.
 * `editing` opens a posted payment to be edited in place (147): the same form, filled in with the payment as it stands,
 * its supplier and currency fixed, each bill owing what it would without this payment, a reason required; amounts owed by
 * journal are applied on the payment's page, not here.
 * A new payment opens on a currency with something open (`askedCurrency`, the address's ?currency=, first), and a note
 * names what is open in the other currencies, with a button to switch.
 * Every amount names its currency. A bill in another currency paid from an account in the company's has a second
 * column, Pay now in the company's currency: the two are one amount at the payment's rate, whichever is typed, and
 * what is typed in birr is what the account moves (components/PaymentRate.tsx). A figure that is too much in the
 * bill's currency and fits in the company's is said so, with a button to take it (lib/payments otherCurrencyGuess),
 * and the line above the save bar says the payment in full, in both currencies.
 */
export function PayForm({ options, draft, editing, askedCurrency }: { options: PayOptions & { supplier: NonNullable<PayOptions["supplier"]> }; draft?: TransactionDraftDetail | null; editing?: PaymentEditing | null; askedCurrency?: string | null }) {
  const [state, action, pending] = useActionState(editing ? editPaymentMade : payBills, undefined);
  const today = todayIn();
  const saved = editing?.payload ?? draft?.payload;
  const kept = (n: string) => field(saved, n);
  // Checks before saving (components/assist/ThingsToCheck.tsx): the date and the rate as typed, asked for only once
  // the person has changed something.
  const [changed, setChanged] = useState(false);
  const [paidOn, setPaidOn] = useState(kept("payment_date") ?? today);
  // The supplier's currency, or that of their open bills (a supplier with no currency of their own may still owe in dollars).
  const owedByJournal = editing ? [] : (options.openItems?.owed ?? []).filter((o) => o.kind === "journal");
  const choices = editing ? [kept("currency") ?? options.baseCurrency] : paymentCurrencies(options.supplier.currency, [...options.bills, ...owedByJournal], options.baseCurrency, options.currencies);
  // Everything open, in every currency: a new payment opens on one with something open, and the rest are named.
  const open = editing ? [] : openAmounts(options.bills, owedByJournal);
  const [currency, setCurrency] = useState(choices.find((c) => c === kept("currency")) ?? openingCurrency(choices, open, options.supplier.currency, askedCurrency) ?? options.baseCurrency);
  const others = otherCurrencies(open, currency, choices);
  const bills = options.bills.filter((b) => b.currency === currency);
  // 141: what is owed to the supplier by journal in this currency, listed after the bills and paid like one.
  const journals = owedByJournal.filter((o) => o.currency === currency);
  const owedCount = bills.length + journals.length;
  const advice = options.advice;

  // The amount as typed. Until something is typed in it, it follows what is allocated (amountFollowing, below).
  const [typedAmount, setTypedAmount] = useState(groupAmount(kept("amount")));
  const [amountTyped, setAmountTyped] = useState(Boolean(kept("amount")));
  const [amountAsked, setAmountAsked] = useState(false);
  // Money left over is kept as an advance to the supplier only on purpose: the tick, for at least what is left. An
  // edited payment's advance was kept once already, and a draft saved ticked keeps its tick.
  const [keptUpTo, setKeptUpTo] = useState<string | null>(() => keptLeftOver(saved, Boolean(editing)));
  // An account in the payment's currency, or in the company's: through a birr account, what it moved is entered.
  // With any opened here by "+ Add new" (Banking's form in a dialog). One in another currency is listed greyed, with why.
  const [addedBanks, setAddedBanks] = useState<PayOptions["accounts"]>([]);
  const [addingBank, setAddingBank] = useState(false);
  const listing = paymentAccountChoices(addedBanks.reduce(withBank, options.accounts), currency, options.baseCurrency);
  const usable = listing.usable;
  // The banks first, so the list starts at one, then the other accounts marked as able to pay bills (152).
  const accounts = [...usable.filter((a) => a.bank), ...usable.filter((a) => !a.bank)];
  const [accountId, setAccountId] = useState(kept("account_id") ?? accounts[0]?.id ?? "");
  // An edit never falls back to the first account: the payment's own is in the list (the page puts it there), or one is chosen.
  const account = accounts.find((a) => a.id === accountId) ?? (editing ? undefined : accounts[0]);
  const cross = currency !== options.baseCurrency && (account?.currency ?? options.baseCurrency) === options.baseCurrency;
  const [fee, setFee] = useState(groupAmount(kept("fee")));
  const [withholding, setWithholding] = useState(groupAmount(kept("withholding")));
  // 173: one of the company's payment methods ("Dashen cheque"), and the kind it works like, which the rules below read.
  const methods = options.paymentMethods?.data ?? [];
  const [chosenMethod, setMethod] = useState<PaymentMethod | undefined>(() =>
    startingMethod(offeredMethods(methods, KINDS, kept("payment_method_id")), kept("payment_method_id"), kept("method") ?? "bank_transfer"));
  // Paid from an account that is not a bank, wallet or cash account: there is no cheque and no bank fee.
  const noBank = account !== undefined && !account.bank;
  const payKinds = noBank ? KINDS.filter((k) => k !== "cheque") : KINDS;
  const methodChoice = noBank && chosenMethod?.works_like === "cheque" ? startingMethod(offeredMethods(methods, payKinds), null, "other") : chosenMethod;
  const method = methodChoice?.works_like ?? "bank_transfer";
  // What is typed against each row is kept by its id (lib/allocations.ts): when a credit is applied above and the list
  // is drawn again with what is left, every amount stays with its own row and nothing typed in the form is lost.
  const [allocBy, setAllocBy] = useState<TypedById>(() => {
    // A draft's allocations, by bill; a bill since paid or no longer open is left out.
    const was = new Map(rows(saved, "allocations").map((a) => [String(a.bill_id ?? ""), String(a.amount ?? "")]));
    return Object.fromEntries(bills.map((b) => [b.id, groupAmount(was.get(b.id))]));
  });
  const [itemBy, setItemBy] = useState<TypedById>(() => {
    const was = new Map(rows(saved, "items").map((a) => [String(a.item_id ?? ""), String(a.amount ?? "")]));
    return Object.fromEntries(journals.map((j) => [j.id, groupAmount(was.get(j.id))]));
  });
  const alloc = typedList(allocBy, bills.map((b) => b.id));
  const itemAlloc = typedList(itemBy, journals.map((j) => j.id));
  const setAlloc = (list: string[]) => setAllocBy(typedById(bills.map((b) => b.id), list));
  const setItemAlloc = (list: string[]) => setItemBy(typedById(journals.map((j) => j.id), list));
  // What each row still owes and what is typed against it: allocated against paid, checked while typing.
  const settleRows = [
    ...bills.map((b, i) => ({ label: b.number ?? "The bill", owed: b.amount_due, typed: alloc[i] ?? "" })),
    ...journals.map((j, i) => ({ label: itemLabel(j), owed: j.open, typed: itemAlloc[i] ?? "" })),
  ];
  const amount = amountTyped ? typedAmount : amountFollowing(allocationCheck("0", "0", settleRows).allocated, withholding);
  const setAmount = (v: string) => { setTypedAmount(v); setAmountTyped(true); setAmountAsked(false); };
  const totals = allocationCheck(amount, withholding, settleRows, currency);
  // Through a birr account a row may be typed in birr: kept by row, and what those rows add up to is what the account moved.
  const inBaseRows = useRowsInBase();
  const rowIds = [...bills.map((b) => b.id), ...journals.map((j) => j.id)];
  // In another currency: the rate for the date, filled in; through a birr account, the birr amount at it (or the rate
  // worked out from the birr amount typed from the bank slip, or against the rows). components/PaymentRate.tsx.
  const found = usePaymentRate({ base: options.baseCurrency, currency, date: paidOn, amount, cross,
    keptRate: kept("fx_rate"), keptMoved: kept("account_amount"), editing: Boolean(editing),
    inBase: cross ? { rows: settleRows.map((r, i) => ({ amount: r.typed, base: inBaseRows.standing(rowIds[i], r.typed) })), withholding, left: totals.left } : null });
  // A rate or a slip's total typed takes over from the rows typed in birr: they show their amounts at the rate again.
  const rate = { ...found, onRate: (v: string) => { inBaseRows.reset(); found.onRate(v); }, onMoved: (v: string) => { inBaseRows.reset(); found.onMoved(v); } };
  const base = options.baseCurrency;
  const canConvert = inBase("1", rate.quote, base) !== null;
  /** A figure that is too much in the payment's currency and fits in the company's: said under its field. */
  const guess = (typed: string, limit: string) => (rate.foreign ? otherCurrencyGuess({ typed, limit, rate: rate.quote, currency, base }) : null);
  // Another currency, from the select or the note: its own accounts and open items, nothing typed against the last one's.
  const switchTo = (c: string) => { setCurrency(c); setAccountId(""); rate.reset(); inBaseRows.reset(); setAllocBy({}); setItemBy({}); setKeptUpTo(null); };
  const blocked = allocationBlock(totals, keptUpTo, "bill");
  const over = new Map(totals.rowsOver.map((r) => [r.index, r.text]));
  // The exchange gain or loss the payment will book: each bill cleared at the rate it was entered at.
  const settledAt = [
    ...bills.map((b, i) => ({ number: b.number, amount: alloc[i] ?? "", rate: b.fx_rate ?? "" })),
    ...journals.map((j, i) => ({ number: itemLabel(j), amount: itemAlloc[i] ?? "", rate: j.fx_rate })),
  ];
  const fxNote = rate.foreign ? exchangeNote(exchangeOnPayment({ direction: "out", amount, fee: noBank ? "" : fee, withholding, rate: rate.rate,
    moved: rate.cross ? rate.moved : null, settled: settledAt }), options.baseCurrency, settledAt, "bill") : null;
  // The payment in full, above the save bar: what it pays of which bills, and what leaves the account, in both currencies.
  const said = rate.foreign ? paymentInFull({ direction: "out", currency, base, noun: "bill", settled: settleRows.map((r) => ({ label: r.label, amount: r.typed })),
    amount, withholding, fee: noBank ? "" : fee, rate: rate.rate, moved: rate.cross ? rate.moved : null, accountName: account?.name }) : null;
  const owedInAll = paymentTotals("0", "0", settleRows.map((r) => r.owed)).allocated;
  const [problem, setProblem] = useState<string | null>(null);
  // Submitted by hand: the fields keep what was typed when a save is refused. Recording needs an amount (asked for
  // beside it) and the money allocated, or what is left kept on purpose (Record is off until then); Save draft keeps it
  // as it stands, finished or not.
  // The save may be asked to be confirmed first: the same data is then sent again with what was confirmed.
  const confirm = useConfirmResubmit(state, (data) => startTransition(() => action(data)));
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const by = (e.nativeEvent as unknown as SubmitEvent).submitter;
    const keeping = by instanceof HTMLButtonElement && by.value === "draft";
    if (!keeping && amount.trim() === "") {
      setAmountAsked(true);
      e.currentTarget.querySelector<HTMLInputElement>("#amount")?.focus();
      return;
    }
    const why = keeping ? null : allocationBlock(totals, keptUpTo, "bill");
    setProblem(why);
    if (why) return;
    const data = formDataOf(e.currentTarget, by);
    confirm.sent(data);
    startTransition(() => action(data));
  };
  // Goods and services of what is being paid, before VAT: each has its own threshold (lib/payments.ts).
  const basis = withholdingBasis(alloc, bills);
  // 180: a bill that carries its own tax withheld is left out of it, and the field says so.
  const carried = alreadyWithheld(alloc, bills);
  // Exact decimals: the amount less the limit, positive when over it.
  const overBy = advice?.cash_limit ? paymentTotals(amount, "0", [advice.cash_limit]).credit : "-1";
  const overCash = method === "cash" && currency === options.baseCurrency && !overBy.startsWith("-") && overBy !== "0.00";
  const bad = (name: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === name || k.startsWith(`${name}.`)));

  /** Pays every open bill by due date; with the suggested withholding, what leaves the bank is the rest. */
  const payAll = () => {
    const full = bills.map((b) => b.amount_due);
    const fullItems = journals.map((j) => j.open);
    setAlloc(full);
    setItemAlloc(fullItems);
    const wht = advice?.applies ? suggestedWithholding(advice, withholdingBasis(full, bills), rate.foreign ? rate.rate : null) : "";   // 172: thresholds in birr
    setWithholding(wht);
    const due = paymentTotals("0", "0", [...full, ...fullItems]).allocated;
    setAmount(paymentTotals(due, "0", [wht || "0"]).credit);   // what leaves the bank: the bills less the tax withheld
  };
  /** What the payment settles, over the bills and the journals' amounts together: the earliest due first. */
  const spread = () => {
    const [toBills, toJournals] = spreadOverOwed(totals.settles, [
      bills.map((b) => ({ due: b.due_date ?? b.issue_date, open: b.amount_due })),
      journals.map((j) => ({ due: j.due_date ?? j.date, open: j.open })),
    ]);
    setAlloc(toBills);
    setItemAlloc(toJournals);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" onChangeCapture={() => { if (!changed) setChanged(true); }}>
      {/* A posted payment that is reconciled, matched or in closed books: asked on Save if the server still asks. */}
      <ConfirmOnSave confirm={confirm} />
      {(problem ?? state?.error) && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem ?? state?.error}</p>}
      <input type="hidden" name="contact_id" value={options.supplier.id} />
      <input type="hidden" name="currency" value={currency} />
      {editing && <>
        <input type="hidden" name="id" value={editing.id} />
        <input type="hidden" name="lock_version" value={editing.lockVersion} />
        <AcknowledgedFields kinds={editing.acknowledged ?? []} />
      </>}
      {draft && !editing && <>
        <input type="hidden" name="draft_id" value={draft.id} />
        <input type="hidden" name="draft_version" value={draft.lock_version} />
      </>}
      {choices.length > 1 && (
        <div className="max-w-[240px]">
          <label className="field-label" htmlFor="currency_choice">Bills in</label>
          <select className="field" id="currency_choice" value={currency} required onChange={(e) => switchTo(e.target.value)}>
            {choices.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}

      {editing && <EditingPosted noun="payment" invalid={bad("reason")} placeholder="The transfer was 5,000, on the 13th">Each bill below shows what it would owe without this payment.</EditingPosted>}
      <Card className="!p-2" label="Bills to pay">
        {owedCount > 0 && <OtherCurrencies items={others} noun="bill" base={base} onSwitch={switchTo} className="m-1 mb-2" />}
        {owedCount === 0 ? (
          <div className="p-3">
            <p className="text-sm text-muted">No open bills in {currency}: the payment becomes an advance to the supplier.</p>
            <OtherCurrencies items={others} noun="bill" base={base} onSwitch={switchTo} empty className="mt-2" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Ref</th><th scope="col">Bill no.</th><th scope="col">Due date</th><th scope="col" className="!text-right">Open balance ({currency})</th><th scope="col" className="!text-right">Pay now ({currency})</th>
                  {cross && <th scope="col" className="!text-right">Pay now ({base})</th>}</tr>
              </thead>
              <tbody>
                {bills.map((b, i) => (
                  <tr key={b.id} className={bad(`allocations.${i}`) ? "bg-bad-tint" : ""}>
                    <td className="num font-semibold">{b.number}</td>
                    <td className="num">{b.reference ?? "—"}</td>
                    <td className={`num ${b.due_date !== null && b.due_date < today ? "font-semibold text-bad" : ""}`}><Dt v={b.due_date} /></td>
                    <td className="num text-right">{formatAmount(b.amount_due)}</td>
                    <td className="text-right">
                      <input aria-label={`Pay ${b.number}`} inputMode="decimal" className={`field num ml-auto w-[130px] text-right ${over.has(i) ? "!border-bad" : ""}`} name={`alloc:${b.id}`}
                        aria-invalid={over.has(i) || undefined} aria-describedby={over.has(i) ? `over-${b.id}` : undefined}
                        value={alloc[i] ?? ""} onChange={(e) => { setAllocBy((a) => ({ ...a, [b.id]: e.target.value })); setProblem(null); }} />
                      {over.has(i) && <p id={`over-${b.id}`} className="mt-1 text-[12px] font-semibold text-bad">{over.get(i)}</p>}
                      <CurrencyGuess guess={guess(alloc[i] ?? "", b.amount_due)} onUse={(v) => { setAllocBy((a) => ({ ...a, [b.id]: v })); setProblem(null); }} />
                    </td>
                    {cross && (
                      <td className="text-right">
                        <input aria-label={`Pay ${b.number} in ${base}`} inputMode="decimal" className="field num ml-auto w-[140px] text-right disabled:opacity-50" disabled={!canConvert}
                          value={inBaseRows.shown(b.id, alloc[i] ?? "", rate.quote)}
                          onChange={(e) => { const v = inBaseRows.type(b.id, e.target.value, rate.quote); setAllocBy((a) => ({ ...a, [b.id]: v })); setProblem(null); }} />
                      </td>
                    )}
                  </tr>
                ))}
                {journals.map((j, i) => (
                  <tr key={j.id} className={bad(`items.${i}`) ? "bg-bad-tint" : ""}>
                    <td className="num font-semibold">{itemLabel(j)}</td>
                    <td>{j.memo ?? "—"}</td>
                    <td className={`num ${j.due_date !== null && j.due_date < today ? "font-semibold text-bad" : ""}`}><Dt v={j.due_date} /></td>
                    <td className="num text-right">{formatAmount(j.open)}</td>
                    <td className="text-right">
                      <input aria-label={`Pay ${itemLabel(j)}`} inputMode="decimal" className={`field num ml-auto w-[130px] text-right ${over.has(bills.length + i) ? "!border-bad" : ""}`} name={`item:${j.id}`}
                        aria-invalid={over.has(bills.length + i) || undefined} aria-describedby={over.has(bills.length + i) ? `over-${j.id}` : undefined}
                        value={itemAlloc[i] ?? ""} onChange={(e) => { setItemBy((a) => ({ ...a, [j.id]: e.target.value })); setProblem(null); }} />
                      {over.has(bills.length + i) && <p id={`over-${j.id}`} className="mt-1 text-[12px] font-semibold text-bad">{over.get(bills.length + i)}</p>}
                      <CurrencyGuess guess={guess(itemAlloc[i] ?? "", j.open)} onUse={(v) => { setItemBy((a) => ({ ...a, [j.id]: v })); setProblem(null); }} />
                    </td>
                    {cross && (
                      <td className="text-right">
                        <input aria-label={`Pay ${itemLabel(j)} in ${base}`} inputMode="decimal" className="field num ml-auto w-[140px] text-right disabled:opacity-50" disabled={!canConvert}
                          value={inBaseRows.shown(j.id, itemAlloc[i] ?? "", rate.quote)}
                          onChange={(e) => { const v = inBaseRows.type(j.id, e.target.value, rate.quote); setItemBy((a) => ({ ...a, [j.id]: v })); setProblem(null); }} />
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            {cross && <p className="px-3 pt-2 text-[12px] text-muted" data-pay-in-base="">
              {canConvert
                ? `Type either column: a ${base} figure is turned into ${currency} at the rate below, and what you type in ${base} is what ${account?.name ?? "the account"} pays.`
                : `Enter the rate below to type what you pay in ${base}.`}
            </p>}
          </div>
        )}
        <AllocationSummary c={totals} currency={currency} kind="bill" contactName={options.supplier.name} keptUpTo={keptUpTo}
          onKeep={(upTo) => { setKeptUpTo(upTo); setProblem(null); }}>
          {owedCount > 0 && (
            <div className="flex flex-wrap gap-2">
              <button type="button" data-assist="pay-all" className="btn" onClick={() => { payAll(); setProblem(null); }}>Pay all, with withholding</button>
              <button type="button" className="btn" onClick={() => { spread(); setProblem(null); }}>Spread the amount</button>
            </div>
          )}
        </AllocationSummary>
      </Card>

      <Card label="Payment">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <Field name="amount" label={`Amount paid (${currency})`} value={amount} onChange={setAmount} required invalid={bad("amount") || amountAsked}
            hint={amountAsked ? "Type the amount paid." : !amountTyped && amount !== "" ? "What is paid above, less the tax withheld, until you type it" : "What reaches the supplier"}
            note={owedCount > 0 && amountTyped && <CurrencyGuess guess={guess(amount, owedInAll)} onUse={setAmount} />} />
          <Field name="withholding" label={`Tax withheld (${currency})`} value={withholding} onChange={setWithholding} invalid={bad("withholding")}
            hint={[advice?.applies ? withholdingHint(advice, basis, rate.foreign ? rate.rate : null) : advice?.note, carried].filter(Boolean).join(" ") || undefined}
            disabled={advice !== null && !advice.applies && advice.note.startsWith("Exempt")}
            note={rate.foreign && <><InBase text={inBase(withholding, rate.rate, base)} /><CurrencyGuess guess={guess(withholding, totals.allocated)} onUse={setWithholding} /></>} />
          <Field name="withholding_certificate" label="Withholding receipt number" invalid={bad("withholding_certificate")} hint="Given to the supplier" defaultValue={kept("withholding_certificate")} />
          {!noBank && <Field name="fee" label={`Bank fee (${currency})`} invalid={bad("fee")} value={fee} onChange={setFee}
            note={rate.foreign && <><InBase text={inBase(fee, rate.rate, base)} /><CurrencyGuess guess={guess(fee, amount)} onUse={setFee} /></>} />}
          <div>
            <label className="field-label" htmlFor="payment_date">Date</label>
            <DateInput className={`field ${bad("payment_date") ? "!border-bad" : ""}`} id="payment_date" name="payment_date" defaultValue={kept("payment_date") ?? today} required onValue={setPaidOn} />
          </div>
          <PaymentMethodSelect id="method" methods={methods} kinds={payKinds} value={methodChoice ? methodKey(methodChoice) : undefined} onChange={setMethod}
            defaultId={kept("payment_method_id")} defaultKind={kept("method") ?? "bank_transfer"} canAdd={Boolean(options.paymentMethods?.can.add) && !options.demo}
            invalid={bad("method") || bad("payment_method_id")} />
          <div>
            <label className="field-label" htmlFor="account_id">Paid from</label>
            <select className={`field ${bad("account_id") ? "!border-bad" : ""}`} id="account_id" name="account_id" value={account?.id ?? ""} required aria-describedby={noBank ? "account_id-hint" : undefined}
              onChange={(e) => (e.target.value === ADD_NEW ? setAddingBank(true) : setAccountId(e.target.value))}>
              {!account && <option value="">Choose an account</option>}
              {!options.demo && <option value={ADD_NEW}>+ Add new</option>}
              <PayingAccountOptions accounts={listing.listed} refused={listing.refused} above={options.above}
                label={(a) => `${treeLabel(a)}${(a.currency ?? options.baseCurrency) !== currency ? ` (${a.currency ?? options.baseCurrency})` : ""}`} />
            </select>
            {!noBank && <AccountBalanceHint accounts={accounts} selectId="account_id" amount={amount} currency={currency} direction="out" />}
            {noBank && <p id="account_id-hint" className="mt-1.5 text-[13px] text-muted">No money leaves your bank: the bill is settled and the amount goes to {account.code} {account.name}.</p>}
            <TransferFirst accounts={listing.listed} refused={listing.refused} base={options.baseCurrency} to={account?.id} />
          </div>
          {method === "cheque" && <Field name="cheque_number" label="Cheque number" hint="From the cheque book; each number once per account" invalid={bad("cheque_number")} defaultValue={kept("cheque_number")} />}
          <Field name="reference" label={method === "cheque" ? "Reference" : "Reference (transfer number)"} defaultValue={kept("reference")} />
          <PaymentRateFields r={rate} base={options.baseCurrency} currency={currency} amount={amount} verb="paid" accountName={account?.name}
            invalidRate={bad("fx_rate")} invalidMoved={bad("account_amount")} rows="bills">
            {fxNote && <p className="mt-1 text-muted" data-exchange-note="">{fxNote}</p>}
          </PaymentRateFields>
        </div>
        {advice?.applies && <p className="mt-3 text-[13px] text-muted">{advice.note} Goods above {formatMoney(advice.goods_above ?? "0", base)}, services above {formatMoney(advice.services_above ?? "0", base)}, each counted on its own. A bill line is goods when its product is not a service, or when it goes to cost of goods sold or a fixed asset; any other line is a service.</p>}
        {overCash && <p role="status" className="mt-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Cash above {formatMoney(advice!.cash_limit!, base)} must go through a bank or an authorised electronic channel.</p>}
      </Card>

      {said && <p role="status" className="rounded-lg bg-canvas px-3 py-2 text-[13px] font-semibold" data-payment-in-full="">{said}</p>}
      <ThingsToCheck form="payment_made" values={changed && /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? {
        contact_id: options.supplier.id, date: paidOn, total: amount.trim() ? plainAmount(amount) : null, currency,
        fx_rate: currency === options.baseCurrency || !rate.rate.trim() ? null : plainAmount(rate.rate),
      } : null} />
      {!options.demo && (
        <EntryBar info={blocked && <span role="status" className="text-[13px] font-semibold text-bad" data-save-blocked="">{blocked}</span>}>
          {/* E2: kept as a draft to finish later; nothing is in the books until it is recorded. Saving records it. A
              posted payment being edited is saved or left as it is. */}
          <SaveButtons intent="post" pending={pending} blocked={accounts.length === 0 || Boolean(blocked)} draft={editing ? false : "free"} andNew={!editing}
            saving={editing ? "Saving…" : "Recording…"} />
        </EntryBar>
      )}
      {accounts.length === 0 && <p className="text-sm text-muted">No bank, cash or mobile-money account in {currency} or {options.baseCurrency}.</p>}
      {addingBank && (
        <AddBankAccount currency={currency} onClose={() => setAddingBank(false)}
          onAdded={(b) => {
            setAddedBanks((l) => withBank(l, { ...moneyLine(b), bank: true }));
            setAccountId(b.id);
            setAddingBank(false);
          }} />
      )}
    </form>
  );
}

/** "= ETB 4,500.00" under an amount of a payment in another currency. */
function InBase({ text }: { text: string | null }) {
  return text ? <p className="num mt-1 text-[12px] text-muted" data-in-base="">{text}</p> : null;
}

function Field({ name, label, value, onChange, required, invalid, hint, disabled, defaultValue, note }: {
  name: string; label: string; value?: string; onChange?: (v: string) => void; required?: boolean; invalid?: boolean; hint?: string; disabled?: boolean; defaultValue?: string;
  /** Under the hint: the amount in the company's currency, a figure read in the other currency. */
  note?: ReactNode;
}) {
  const controlled = value !== undefined && onChange !== undefined;
  return (
    <div>
      <label className="field-label" htmlFor={name}>{label}</label>
      <input className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} disabled={disabled}
        inputMode={["reference", "withholding_certificate", "cheque_number"].includes(name) ? undefined : "decimal"}
        data-format={name === "fx_rate" ? "off" : undefined}
        {...(controlled ? { value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value) } : { defaultValue })}
        required={required} aria-invalid={invalid || undefined} aria-describedby={hint ? `${name}-hint` : undefined} />
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
      {note}
    </div>
  );
}
