"use client";
import { ActionForm } from "@/components/ActionForm";
import { AcknowledgedFields } from "@/components/ConfirmEdit";
import { DateInput } from "@/components/DateInput";

import { useActionState, useState, type ReactNode } from "react";
import { Card } from "@/components/ui";
import { DialogFooter, useInDialog } from "@/components/document/ActionDialog";
import { formatAmount } from "@/lib/format";
import { editRefund, recordRefund } from "./actions";
import { EditingPosted } from "../payments/EditingPayment";
import type { PaymentEditing } from "@/lib/paymentEdit";
import { todayIn } from "@/lib/dates";
import { treeLabel } from "@/lib/accountTree";
import { AccountBalanceHint } from "@/components/AccountBalanceHint";
import { AccountOptions } from "@/components/AccountOptions";
import { ADD_NEW, AddBankAccount, moneyLine, withBank } from "@/components/QuickAdd";
import type { TransactionDraftDetail } from "@/lib/api";
import { field } from "@/lib/transactionDrafts";
import { groupAmount } from "@/lib/amountFormat";
import { applyProblem } from "@/lib/payments";
import { PaymentRateFields, usePaymentRate } from "@/components/PaymentRate";

const METHODS: Record<string, string> = {
  bank_transfer: "Bank transfer", cash: "Cash", mobile_money: "Mobile money (telebirr, M-PESA …)", cheque: "Cheque", card: "Card", other: "Other",
};

/**
 * Credit given back: to a customer (side "customer", money out) or from a supplier (side "supplier", money in), out of a
 * credit (creditId) or the unused part of a payment (paymentId). The API never refunds more than is left. Save draft
 * keeps it to finish later (E2); `draft` opens one again with what was saved, and recording it posts the draft.
 * `editing` opens a posted refund to be edited in place (147): the same fields, filled in with the refund as it stands,
 * a reason required; who it is for, its currency and what it gives back stay. `left` is then the most it may be.
 * In another currency the rate for the day is filled in and, through a birr account, the birr amount at it
 * (components/PaymentRate.tsx).
 * In a pop-up (a credit's More menu) the frame and the heading are the pop-up's.
 */
export function RefundPanel({ side, contactId, currency, left, creditId, paymentId, accounts: given, draft, editing }: {
  side: "customer" | "supplier"; contactId: string; currency: string; left: string; creditId?: string; paymentId?: string;
  accounts: { id: string; code: string; name: string; currency?: string; base?: string }[]; draft?: TransactionDraftDetail | null; editing?: PaymentEditing | null;
}) {
  const kept = (n: string) => field(editing?.payload ?? draft?.payload, n);
  const [state, action, pending] = useActionState(editing ? editRefund : recordRefund, undefined);
  // With any opened here by "+ Add new" (Banking's form in a dialog).
  const [added, setAdded] = useState<typeof given>([]);
  const [addingBank, setAddingBank] = useState(false);
  const accounts = added.reduce(withBank, given);
  const [accountId, setAccountId] = useState(kept("account_id") ?? accounts[0]?.id ?? "");
  // An edit never falls back to the first account: the refund's own is in the list (the page puts it there), or one is chosen.
  const account = accounts.find((a) => a.id === accountId) ?? (editing ? undefined : accounts[0]);
  // A birr account for a dollar refund: what it moved, in birr; each side at its own rate.
  const cross = Boolean(account?.currency && account.currency !== currency);
  const today = todayIn();
  const out = side === "customer";
  // The company's currency: every account offered here carries it (getMoneyAccounts).
  const base = accounts.find((a) => a.base)?.base ?? currency;
  const [amount, setAmount] = useState(groupAmount(kept("amount") ?? left));
  // Never more than is left to give back: said while typing, and Record stays off (the API refuses it too).
  const tooMuch = applyProblem(amount, left, null, "");
  const [paidOn, setPaidOn] = useState(kept("payment_date") ?? today);
  const rate = usePaymentRate({ base, currency, date: paidOn, amount, cross, keptRate: kept("fx_rate"), keptMoved: kept("account_amount"), editing: Boolean(editing) });
  const hosted = useInDialog();
  const frame = (body: ReactNode) => (hosted ? <div>{body}</div> : <Card label="Refund">{body}</Card>);
  return (
    <>
    {/* A posted refund being edited: the reason stands in a card of its own, above the refund's, and is sent with its form. */}
    {editing && <EditingPosted noun="refund" form="refund-edit" invalid={Boolean(state?.fields?.reason)} placeholder="The customer was sent 250, not 200" />}
    {frame(<>
      {!hosted && <h2 className="text-[17px] font-bold">{editing ? "The refund" : out ? "Pay the credit back" : "Record the supplier's refund"}{draft && !editing && <span className="ml-2 text-[13px] font-semibold text-muted">(draft)</span>}</h2>}
      <p className={`text-[13px] text-muted ${hosted ? "" : "mt-1.5"}`}>{out ? "Money goes back to the customer" : "The supplier pays the money back"}: at most <span className="num">{formatAmount(left)}</span>.</p>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {accounts.length === 0 ? (
        <p className="mt-2 text-[13px] text-muted">
          No bank, cash or mobile-money account in {currency} or the company&apos;s currency.{" "}
          <button type="button" className="font-semibold text-brand hover:underline" onClick={() => setAddingBank(true)}>Add one</button>
        </p>
      ) : (
        <ActionForm id={editing ? "refund-edit" : undefined} action={action} state={state} pending={pending} draft={!draft} className="mt-3 flex flex-col gap-3">
          <input type="hidden" name="side" value={side} />
          {editing && <>
            <input type="hidden" name="id" value={editing.id} />
            <input type="hidden" name="lock_version" value={editing.lockVersion} />
            <AcknowledgedFields kinds={editing.acknowledged ?? []} />
          </>}
          {draft && !editing && <>
            <input type="hidden" name="draft_id" value={draft.id} />
            <input type="hidden" name="draft_version" value={draft.lock_version} />
          </>}
          <input type="hidden" name="contact_id" value={contactId} />
          <input type="hidden" name="currency" value={currency} />
          {creditId && <input type="hidden" name="credit_id" value={creditId} />}
          {paymentId && <input type="hidden" name="payment_id" value={paymentId} />}
          <div>
            <label className="field-label" htmlFor="refund_amount">Amount</label>
            <input className={`field num ${state?.fields?.amount || tooMuch ? "!border-bad" : ""}`} id="refund_amount" name="amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required
              aria-invalid={Boolean(tooMuch) || undefined} aria-describedby={tooMuch ? "refund_amount-limit" : undefined} />
            {tooMuch && <p id="refund_amount-limit" role="status" className="mt-1.5 text-[13px] font-semibold text-bad">{tooMuch}</p>}
          </div>
          <div>
            <label className="field-label" htmlFor="refund_account">{out ? "Paid from" : "Received into"}</label>
            <select className="field" id="refund_account" name="account_id" value={account?.id ?? ""} required
              onChange={(e) => (e.target.value === ADD_NEW ? setAddingBank(true) : setAccountId(e.target.value))}>
              {!account && <option value="">Choose an account</option>}
              <option value={ADD_NEW}>+ Add new</option>
              <AccountOptions accounts={accounts} label={(a) => `${treeLabel(a)}${a.currency && a.currency !== currency ? ` (${a.currency})` : ""}`} />
            </select>
            <AccountBalanceHint accounts={accounts} selectId="refund_account" amountName="amount" currency={currency} direction={out ? "out" : "in"} />
          </div>
          {/* The difference from the credit's own rate is booked as an exchange gain or loss. */}
          <PaymentRateFields r={rate} base={base} currency={currency} amount={amount} verb={out ? "paid" : "received"} accountName={account?.name}
            invalidRate={Boolean(state?.fields?.fx_rate)} invalidMoved={Boolean(state?.fields?.account_amount)} />
          <div>
            <label className="field-label" htmlFor="refund_method">Payment method</label>
            <select className="field" id="refund_method" name="method" defaultValue={kept("method") ?? "bank_transfer"} required>
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="refund_date">Date</label>
            <DateInput className="field" id="refund_date" name="payment_date" defaultValue={kept("payment_date") ?? today} required onValue={setPaidOn} />
          </div>
          <div>
            <label className="field-label" htmlFor="refund_cheque">Cheque number (cheques only)</label>
            <input className="field" id="refund_cheque" name="cheque_number" maxLength={20} defaultValue={kept("cheque_number")} />
          </div>
          <div>
            <label className="field-label" htmlFor="refund_reference">Reference</label>
            <input className="field" id="refund_reference" name="reference" maxLength={100} defaultValue={kept("reference")} />
          </div>
          <DialogFooter cancelDisabled={pending}>
            {/* E2: kept to finish later; nothing is in the books until it is recorded. A posted refund being edited is saved or left as it is. */}
            {!editing && <button type="submit" name="intent" value="draft" formNoValidate className="btn" disabled={pending}>Save draft</button>}
            <button type="submit" name="intent" value="post" className={editing ? "btn btn-primary" : "btn"} disabled={pending || Boolean(tooMuch)}>{editing ? (pending ? "Saving…" : "Save changes") : pending ? "Recording…" : out ? "Record refund" : "Record refund received"}</button>
          </DialogFooter>
        </ActionForm>
      )}
      {addingBank && (
        <AddBankAccount currency={currency} onClose={() => setAddingBank(false)}
          onAdded={(b) => {
            setAdded((l) => withBank(l, { ...moneyLine(b), currency: b.currency ?? undefined }));
            setAccountId(b.id);
            setAddingBank(false);
          }} />
      )}
    </>)}
    </>
  );
}
