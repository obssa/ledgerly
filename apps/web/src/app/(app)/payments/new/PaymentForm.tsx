"use client";
import { DateInput } from "@/components/DateInput";
import { EntryBar } from "@/components/entry/EntryBar";
import { SaveButtons } from "@/components/entry/SaveButtons";

import { Dt } from "@/components/Dt";

import { startTransition, useActionState, useState, type FormEvent, type ReactNode } from "react";
import { Card } from "@/components/ui";
import type { ReceiveOptions } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { allocationBlock, allocationCheck, alreadyWithheld, amountFollowing, exchangeNote, exchangeOnPayment, inBase, keptLeftOver, openAmounts, openingCurrency, otherCurrencies, otherCurrencyGuess, paymentAccountChoices, paymentCurrencies, paymentInFull, paymentTotals, spreadOverOwed, withholdingBasis, withholdingHint } from "@/lib/payments";
import { PaymentRateFields, usePaymentRate, useRowsInBase } from "@/components/PaymentRate";
import { CurrencyGuess } from "@/components/CurrencyGuess";
import { AllocationSummary } from "@/components/AllocationSummary";
import { OtherCurrencies } from "@/components/OtherCurrencies";
import { itemLabel } from "@/lib/applications";
import { editPayment, receivePayment } from "../actions";
import { EditingPosted } from "../EditingPayment";
import type { PaymentEditing } from "@/lib/paymentEdit";
import { todayIn } from "@/lib/dates";
import { treeLabel } from "@/lib/accountTree";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import { AccountOptions } from "@/components/AccountOptions";
import { ADD_NEW, AddBankAccount, PaymentMethodSelect, moneyLine, withBank } from "@/components/QuickAdd";
import type { TransactionDraftDetail } from "@/lib/api";
import { formDataOf } from "@/lib/formData";
import { AcknowledgedFields, ConfirmOnSave, useConfirmResubmit } from "@/components/ConfirmEdit";
import { groupAmount, plainAmount } from "@/lib/amountFormat";
import { ThingsToCheck } from "@/components/assist/ThingsToCheck";
import { field, rows } from "@/lib/transactionDrafts";
import { typedById, typedList, type TypedById } from "@/lib/allocations";


/**
 * A payment from the chosen customer, allocated to their open invoices (oldest first with one click). What it settles
 * is the amount received plus the tax the customer withheld; anything left stays as the customer's credit. An amount
 * the customer owes by journal is settled like an invoice (141). Save draft
 * keeps it to finish later (E2); `draft` opens one again with what was saved, and recording it posts the draft.
 * `editing` opens a posted payment to be edited in place (147): the same form, filled in with the payment as it stands,
 * its customer and currency fixed, each invoice owing what it would without this payment, a reason required; amounts owed by
 * journal are applied on the payment's page, not here.
 * A new payment opens on a currency with something open (`askedCurrency`, the address's ?currency=, first), and a note
 * names what is open in the other currencies, with a button to switch.
 * Every amount names its currency. An invoice in another currency received into an account in the company's has a
 * second column, Settle in the company's currency: the two are one amount at the payment's rate, whichever is typed,
 * and what is typed in birr is what the account receives (components/PaymentRate.tsx). A figure that is too much in
 * the invoice's currency and fits in the company's is said so, with a button to take it, and the line above the save
 * bar says the payment in full, in both currencies.
 */
export function PaymentForm({ options, draft, editing, askedCurrency }: { options: ReceiveOptions & { customer: NonNullable<ReceiveOptions["customer"]> }; draft?: TransactionDraftDetail | null; editing?: PaymentEditing | null; askedCurrency?: string | null }) {
  const [state, action, pending] = useActionState(editing ? editPayment : receivePayment, undefined);
  const today = todayIn();
  const saved = editing?.payload ?? draft?.payload;
  const kept = (n: string) => field(saved, n);
  // Checks before saving (components/assist/ThingsToCheck.tsx): the date and the rate as typed, asked for only once
  // the person has changed something.
  const [changed, setChanged] = useState(false);
  const [paidOn, setPaidOn] = useState(kept("payment_date") ?? today);
  // The customer's currency, or that of their open invoices (a customer with no currency of their own may still owe in dollars).
  const owedByJournal = editing ? [] : (options.openItems?.owed ?? []).filter((o) => o.kind === "journal");
  const choices = editing ? [kept("currency") ?? options.baseCurrency] : paymentCurrencies(options.customer.currency, [...options.invoices, ...owedByJournal], options.baseCurrency, options.currencies);
  // Everything open, in every currency: a new payment opens on one with something open, and the rest are named.
  const open = editing ? [] : openAmounts(options.invoices, owedByJournal);
  const [currency, setCurrency] = useState(choices.find((c) => c === kept("currency")) ?? openingCurrency(choices, open, options.customer.currency, askedCurrency) ?? options.baseCurrency);
  const others = otherCurrencies(open, currency, choices);
  const invoices = options.invoices.filter((i) => i.currency === currency);
  // 141: what the customer owes by journal in this currency, listed after the invoices and settled like one.
  const journals = owedByJournal.filter((o) => o.currency === currency);
  const owedCount = invoices.length + journals.length;

  // The amount as typed. Until something is typed in it, it follows what is allocated (amountFollowing, below).
  const [typedAmount, setTypedAmount] = useState(groupAmount(kept("amount")));
  const [amountTyped, setAmountTyped] = useState(Boolean(kept("amount")));
  const [amountAsked, setAmountAsked] = useState(false);
  // Money left over is kept as the customer's credit only on purpose: the tick, for at least what is left. An edited
  // payment's credit was kept once already, and a draft saved ticked keeps its tick.
  const [keptUpTo, setKeptUpTo] = useState<string | null>(() => keptLeftOver(saved, Boolean(editing)));
  // An account in the payment's currency, or in the company's: through a birr account, what it moved is entered.
  // With any opened here by "+ Add new" (Banking's form in a dialog). One in another currency is listed greyed, with why.
  const [addedBanks, setAddedBanks] = useState<ReceiveOptions["accounts"]>([]);
  const [addingBank, setAddingBank] = useState(false);
  const listing = paymentAccountChoices(addedBanks.reduce(withBank, options.accounts), currency, options.baseCurrency);
  const accounts = listing.usable;
  const [accountId, setAccountId] = useState(kept("account_id") ?? accounts[0]?.id ?? "");
  // An edit never falls back to the first account: the payment's own is in the list (the page puts it there), or one is chosen.
  const account = accounts.find((a) => a.id === accountId) ?? (editing ? undefined : accounts[0]);
  const cross = currency !== options.baseCurrency && (account?.currency ?? options.baseCurrency) === options.baseCurrency;
  const [fee, setFee] = useState(groupAmount(kept("fee")));
  const [withholding, setWithholding] = useState(groupAmount(kept("withholding")));
  // What is typed against each row is kept by its id (lib/allocations.ts): when a credit is applied above and the list
  // is drawn again with what is left, every amount stays with its own row and nothing typed in the form is lost.
  const [allocBy, setAllocBy] = useState<TypedById>(() => {
    // A draft's allocations, by invoice; an invoice since paid or no longer open is left out.
    const was = new Map(rows(saved, "allocations").map((a) => [String(a.invoice_id ?? ""), String(a.amount ?? "")]));
    return Object.fromEntries(invoices.map((i) => [i.id, groupAmount(was.get(i.id))]));
  });
  const [itemBy, setItemBy] = useState<TypedById>(() => {
    const was = new Map(rows(saved, "items").map((a) => [String(a.item_id ?? ""), String(a.amount ?? "")]));
    return Object.fromEntries(journals.map((j) => [j.id, groupAmount(was.get(j.id))]));
  });
  const alloc = typedList(allocBy, invoices.map((i) => i.id));
  const itemAlloc = typedList(itemBy, journals.map((j) => j.id));
  const setAlloc = (list: string[]) => setAllocBy(typedById(invoices.map((i) => i.id), list));
  const setItemAlloc = (list: string[]) => setItemBy(typedById(journals.map((j) => j.id), list));
  // What each row still owes and what is typed against it: allocated against received, checked while typing.
  const settleRows = [
    ...invoices.map((inv, i) => ({ label: inv.number ?? "The invoice", owed: inv.amount_due, typed: alloc[i] ?? "" })),
    ...journals.map((j, i) => ({ label: itemLabel(j), owed: j.open, typed: itemAlloc[i] ?? "" })),
  ];
  const amount = amountTyped ? typedAmount : amountFollowing(allocationCheck("0", "0", settleRows).allocated, withholding);
  const setAmount = (v: string) => { setTypedAmount(v); setAmountTyped(true); setAmountAsked(false); };
  const totals = allocationCheck(amount, withholding, settleRows, currency);
  // Into a birr account a row may be typed in birr: kept by row, and what those rows add up to is what the account received.
  const inBaseRows = useRowsInBase();
  const rowIds = [...invoices.map((i) => i.id), ...journals.map((j) => j.id)];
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
  const blocked = allocationBlock(totals, keptUpTo, "invoice");
  const over = new Map(totals.rowsOver.map((r) => [r.index, r.text]));
  // 172: what the customer usually withholds on what is settled (the country pack's rate and thresholds), as a suggestion.
  // 180: an invoice that carries the tax the customer withholds is left out of it, and the field says so.
  const withheldHint = [options.advice?.applies && alloc.some((a) => a.trim() !== "") ? withholdingHint(options.advice, withholdingBasis(alloc, invoices), rate.foreign ? rate.rate : null) : "On their withholding certificate",
    alreadyWithheld(alloc, invoices.map((inv) => ({ number: inv.number, withholding: inv.withholding })))].filter(Boolean).join(" ");   // an invoice is known by our number
  // The exchange gain or loss the payment will book: each invoice cleared at the rate it was entered at.
  const settledAt = [
    ...invoices.map((inv, i) => ({ number: inv.number, amount: alloc[i] ?? "", rate: inv.fx_rate ?? "" })),
    ...journals.map((j, i) => ({ number: itemLabel(j), amount: itemAlloc[i] ?? "", rate: j.fx_rate })),
  ];
  const fxNote = rate.foreign ? exchangeNote(exchangeOnPayment({ direction: "in", amount, fee, withholding, rate: rate.rate,
    moved: rate.cross ? rate.moved : null, settled: settledAt }), options.baseCurrency, settledAt, "invoice") : null;
  // The payment in full, above the save bar: what it settles of which invoices, and what reaches the account, in both currencies.
  const said = rate.foreign ? paymentInFull({ direction: "in", currency, base, noun: "invoice", settled: settleRows.map((r) => ({ label: r.label, amount: r.typed })),
    amount, withholding, fee, rate: rate.rate, moved: rate.cross ? rate.moved : null, accountName: account?.name }) : null;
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
    const why = keeping ? null : allocationBlock(totals, keptUpTo, "invoice");
    setProblem(why);
    if (why) return;
    const data = formDataOf(e.currentTarget, by);
    confirm.sent(data);
    startTransition(() => action(data));
  };
  const bad = (name: string) => Boolean(state?.fields && Object.keys(state.fields).some((k) => k === name || k.startsWith(`${name}.`)));
  /** What the payment settles, over the invoices and the journals' amounts together: the earliest due first. */
  const spread = () => {
    const [toInvoices, toJournals] = spreadOverOwed(totals.settles, [
      invoices.map((i) => ({ due: i.due_date ?? i.issue_date, open: i.amount_due })),
      journals.map((j) => ({ due: j.due_date ?? j.date, open: j.open })),
    ]);
    setAlloc(toInvoices);
    setItemAlloc(toJournals);
  };

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4" onChangeCapture={() => { if (!changed) setChanged(true); }}>
      {/* A posted payment that is reconciled, matched or in closed books: asked on Save if the server still asks. */}
      <ConfirmOnSave confirm={confirm} />
      {(problem ?? state?.error) && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem ?? state?.error}</p>}
      <input type="hidden" name="contact_id" value={options.customer.id} />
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
          <label className="field-label" htmlFor="currency_choice">Invoices in</label>
          <select className="field" id="currency_choice" value={currency} required onChange={(e) => switchTo(e.target.value)}>
            {choices.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </div>
      )}

      {editing && <EditingPosted noun="payment" invalid={bad("reason")} placeholder="The bank shows 5,000, received on the 13th">Each invoice below shows what it would owe without this payment.</EditingPosted>}
      <Card label="Payment">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-4">
          <Field name="amount" label={`Amount received (${currency})`} value={amount} onChange={setAmount} required invalid={bad("amount") || amountAsked}
            hint={amountAsked ? "Type the amount received." : !amountTyped && amount !== "" ? "What is settled below, until you type it" : undefined}
            note={owedCount > 0 && amountTyped && <CurrencyGuess guess={guess(amount, owedInAll)} onUse={setAmount} />} />
          <Field name="withholding" label={`Tax withheld by the customer (${currency})`} value={withholding} onChange={setWithholding} hint={withheldHint} invalid={bad("withholding")}
            note={rate.foreign && <><InBase text={inBase(withholding, rate.rate, base)} /><CurrencyGuess guess={guess(withholding, totals.allocated)} onUse={setWithholding} /></>} />
          {withholding.trim() !== "" && <Field name="withholding_certificate" label="Their certificate number" hint="Keep the certificate: it backs the credit against profit tax" invalid={bad("withholding_certificate")} defaultValue={kept("withholding_certificate")} />}
          <Field name="fee" label={`Bank fee kept (${currency})`} invalid={bad("fee")} value={fee} onChange={setFee}
            note={rate.foreign && <><InBase text={inBase(fee, rate.rate, base)} /><CurrencyGuess guess={guess(fee, amount)} onUse={setFee} /></>} />
          <div>
            <label className="field-label" htmlFor="payment_date">Date</label>
            <DateInput className={`field ${bad("payment_date") ? "!border-bad" : ""}`} id="payment_date" name="payment_date" defaultValue={kept("payment_date") ?? today} required onValue={setPaidOn} />
          </div>
          {/* 173: one of the company's payment methods ("Telebirr business"), sent with the kind it works like. */}
          <PaymentMethodSelect id="method" methods={options.paymentMethods?.data ?? []} canAdd={Boolean(options.paymentMethods?.can.add) && !options.demo}
            defaultId={kept("payment_method_id")} defaultKind={kept("method") ?? "bank_transfer"} invalid={bad("method") || bad("payment_method_id")} />
          <div>
            <label className="field-label" htmlFor="account_id">Received into</label>
            <select className={`field ${bad("account_id") ? "!border-bad" : ""}`} id="account_id" name="account_id" value={account?.id ?? ""} required
              onChange={(e) => (e.target.value === ADD_NEW ? setAddingBank(true) : setAccountId(e.target.value))}>
              {!account && <option value="">Choose an account</option>}
              {!options.demo && <option value={ADD_NEW}>+ Add new</option>}
              <AccountOptions accounts={listing.listed} refused={listing.refused} label={(a) => `${treeLabel(a)}${(a.currency ?? options.baseCurrency) !== currency ? ` (${a.currency ?? options.baseCurrency})` : ""}`} />
            </select>
            <AccountBalanceHint accounts={accounts} selectId="account_id" amount={amount} currency={currency} direction="in" />
          </div>
          <Field name="cheque_number" label="Cheque number (cheques only)" invalid={bad("cheque_number")} defaultValue={kept("cheque_number")} />
          <Field name="reference" label="Reference (transfer number)" defaultValue={kept("reference")} />
          <PaymentRateFields r={rate} base={options.baseCurrency} currency={currency} amount={amount} verb="received" accountName={account?.name}
            invalidRate={bad("fx_rate")} invalidMoved={bad("account_amount")} rows="invoices">
            {fxNote && <p className="mt-1 text-muted" data-exchange-note="">{fxNote}</p>}
          </PaymentRateFields>
        </div>
      </Card>

      <Card className="!p-2" label="Invoices settled">
        {owedCount > 0 && <OtherCurrencies items={others} noun="invoice" base={base} onSwitch={switchTo} className="m-1 mb-2" />}
        {owedCount === 0 ? (
          <div className="p-3">
            <p className="text-sm text-muted">No open invoices in {currency}: the payment becomes the customer&apos;s credit.</p>
            <OtherCurrencies items={others} noun="invoice" base={base} onSwitch={switchTo} empty className="mt-2" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Invoice</th><th scope="col">Date</th><th scope="col">Due date</th><th scope="col" className="!text-right">Open balance ({currency})</th><th scope="col" className="!text-right">Settle ({currency})</th>
                  {cross && <th scope="col" className="!text-right">Settle ({base})</th>}</tr>
              </thead>
              <tbody>
                {invoices.map((inv, i) => (
                  <tr key={inv.id} className={bad(`allocations.${i}`) ? "bg-bad-tint" : ""}>
                    <td className="num font-semibold">{inv.number}</td>
                    <td className="num"><Dt v={inv.issue_date} /></td>
                    <td className="num"><Dt v={inv.due_date} /></td>
                    <td className="num text-right">{formatAmount(inv.amount_due)}</td>
                    <td className="text-right">
                      <input aria-label={`Settle ${inv.number}`} inputMode="decimal" className={`field num ml-auto w-[130px] text-right ${over.has(i) ? "!border-bad" : ""}`} name={`alloc:${inv.id}`}
                        aria-invalid={over.has(i) || undefined} aria-describedby={over.has(i) ? `over-${inv.id}` : undefined}
                        value={alloc[i] ?? ""} onChange={(e) => { setAllocBy((a) => ({ ...a, [inv.id]: e.target.value })); setProblem(null); }} />
                      {over.has(i) && <p id={`over-${inv.id}`} className="mt-1 text-[12px] font-semibold text-bad">{over.get(i)}</p>}
                      <CurrencyGuess guess={guess(alloc[i] ?? "", inv.amount_due)} onUse={(v) => { setAllocBy((a) => ({ ...a, [inv.id]: v })); setProblem(null); }} />
                    </td>
                    {cross && (
                      <td className="text-right">
                        <input aria-label={`Settle ${inv.number} in ${base}`} inputMode="decimal" className="field num ml-auto w-[140px] text-right disabled:opacity-50" disabled={!canConvert}
                          value={inBaseRows.shown(inv.id, alloc[i] ?? "", rate.quote)}
                          onChange={(e) => { const v = inBaseRows.type(inv.id, e.target.value, rate.quote); setAllocBy((a) => ({ ...a, [inv.id]: v })); setProblem(null); }} />
                      </td>
                    )}
                  </tr>
                ))}
                {journals.map((j, i) => (
                  <tr key={j.id} className={bad(`items.${i}`) ? "bg-bad-tint" : ""}>
                    <td className="num font-semibold">{itemLabel(j)}{j.memo ? <span className="ml-2 font-normal text-muted">{j.memo}</span> : null}</td>
                    <td className="num"><Dt v={j.date} /></td>
                    <td className="num"><Dt v={j.due_date} /></td>
                    <td className="num text-right">{formatAmount(j.open)}</td>
                    <td className="text-right">
                      <input aria-label={`Settle ${itemLabel(j)}`} inputMode="decimal" className={`field num ml-auto w-[130px] text-right ${over.has(invoices.length + i) ? "!border-bad" : ""}`} name={`item:${j.id}`}
                        aria-invalid={over.has(invoices.length + i) || undefined} aria-describedby={over.has(invoices.length + i) ? `over-${j.id}` : undefined}
                        value={itemAlloc[i] ?? ""} onChange={(e) => { setItemBy((a) => ({ ...a, [j.id]: e.target.value })); setProblem(null); }} />
                      {over.has(invoices.length + i) && <p id={`over-${j.id}`} className="mt-1 text-[12px] font-semibold text-bad">{over.get(invoices.length + i)}</p>}
                      <CurrencyGuess guess={guess(itemAlloc[i] ?? "", j.open)} onUse={(v) => { setItemBy((a) => ({ ...a, [j.id]: v })); setProblem(null); }} />
                    </td>
                    {cross && (
                      <td className="text-right">
                        <input aria-label={`Settle ${itemLabel(j)} in ${base}`} inputMode="decimal" className="field num ml-auto w-[140px] text-right disabled:opacity-50" disabled={!canConvert}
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
                ? `Type either column: a ${base} figure is turned into ${currency} at the rate above, and what you type in ${base} is what ${account?.name ?? "the account"} receives.`
                : `Enter the rate above to type what you received in ${base}.`}
            </p>}
          </div>
        )}
        <AllocationSummary c={totals} currency={currency} kind="invoice" contactName={options.customer.name} keptUpTo={keptUpTo}
          onKeep={(upTo) => { setKeptUpTo(upTo); setProblem(null); }}>
          {owedCount > 0 && (
            <button type="button" data-assist="settle-oldest" className="btn" onClick={() => { spread(); setProblem(null); }}>
              Settle oldest first
            </button>
          )}
        </AllocationSummary>
      </Card>

      {said && <p role="status" className="rounded-lg bg-canvas px-3 py-2 text-[13px] font-semibold" data-payment-in-full="">{said}</p>}
      <ThingsToCheck form="payment_received" values={changed && /^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? {
        contact_id: options.customer.id, date: paidOn, total: amount.trim() ? plainAmount(amount) : null, currency,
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
            setAddedBanks((l) => withBank(l, moneyLine(b)));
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

function Field({ name, label, value, onChange, required, invalid, hint, defaultValue, note }: {
  name: string; label: string; value?: string; onChange?: (v: string) => void; required?: boolean; invalid?: boolean; hint?: string; defaultValue?: string;
  /** Under the hint: the amount in the company's currency, a figure read in the other currency. */
  note?: ReactNode;
}) {
  const controlled = value !== undefined && onChange !== undefined;
  return (
    <div>
      <label className="field-label" htmlFor={name}>{label}</label>
      <input className={`field ${invalid ? "!border-bad" : ""}`} id={name} name={name} inputMode={["reference", "withholding_certificate", "cheque_number"].includes(name) ? undefined : "decimal"}
        data-format={name === "fx_rate" ? "off" : undefined}
        {...(controlled ? { value, onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.value) } : { defaultValue })}
        required={required} aria-invalid={invalid || undefined} aria-describedby={hint ? `${name}-hint` : undefined} />
      {hint && <p id={`${name}-hint`} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
      {note}
    </div>
  );
}
