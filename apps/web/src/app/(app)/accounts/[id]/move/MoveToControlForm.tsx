"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import Link from "@/components/Link";
import type { MoveOffer } from "@/lib/api";
import { creditsHref } from "@/lib/balances";
import { formatAmount } from "@/lib/format";
import { moveNote } from "@/lib/moveToControl";
import { changeAccount, moveToControl } from "../../actions";
import { LineText } from "@/components/LineText";
import { MoneyInput } from "@/components/MoneyInput";

/**
 * The small form behind "Move to Accounts payable" (or receivable): whose account, the date and the amount (the whole
 * balance to begin with), and in plain words what the one journal entry does. Afterwards: where to apply it, and the
 * way to archive the sub-account once it holds nothing.
 */
export function MoveToControlForm(props: { offer: MoveOffer; people: { id: string; name: string }[]; today: string; back: string }) {
  // "Move the rest" starts the form again, with the balance as it now stands.
  const [round, setRound] = useState(0);
  return <MoveForm key={round} {...props} onAgain={() => setRound((n) => n + 1)} />;
}

function MoveForm({ offer, people, today, back, onAgain }: { offer: MoveOffer; people: { id: string; name: string }[]; today: string; back: string; onAgain: () => void }) {
  const [state, action, pending] = useActionState(moveToControl, undefined);
  const [archived, archive, archiving] = useActionState(changeAccount, undefined);
  const [contactId, setContactId] = useState(offer.contact && people.some((p) => p.id === offer.contact!.id) ? offer.contact.id : "");
  const [amount, setAmount] = useState(offer.amount);
  const payable = offer.side === "payable";
  const word = payable ? "supplier" : "customer";
  const name = people.find((p) => p.id === contactId)?.name ?? null;
  const bad = (field: string) => (state?.fields?.[field] ? "!border-bad" : "");
  const moved = state?.moved;

  if (moved) {
    const empty = Number(moved.balance_left) === 0;
    return (
      <div className="mt-4 grid gap-3 text-sm">
        <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state?.notice}</p>
        {moved.status === "posted" ? (
          <>
            <p>
              {moved.direction === "credit"
                ? <>It now shows on {moved.contact.name}&apos;s account as <strong>not applied</strong>. It is not applied to {payable ? "a bill" : "an invoice"} yet.</>
                : <>It now shows on {moved.contact.name}&apos;s account as an amount <strong>{payable ? "owed to them" : "they owe"}</strong>, paid like {payable ? "a bill" : "an invoice"}.</>}
            </p>
            <p className="flex flex-wrap gap-2">
              <Link href={creditsHref(moved.side, moved.contact.id)} className="btn btn-primary">
                {moved.direction === "credit" ? (payable ? "Apply it to a bill" : "Apply it to an invoice") : (payable ? "Pay it" : "Receive payment for it")}
              </Link>
              {moved.entry_id && <Link href={`/journal/${encodeURIComponent(moved.entry_id)}`} className="btn">See the journal entry</Link>}
            </p>
            {empty ? (
              archived?.notice ? <p role="status" className="text-[13px] font-semibold text-good">{moved.account.code} {moved.account.name} is archived.</p> : (
                <ActionForm action={archive} state={archived} pending={archiving} draft={false} className="flex flex-wrap items-center gap-3">
                  {archived?.error && <p role="alert" className="w-full rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{archived.error}</p>}
                  <input type="hidden" name="id" value={moved.account.id} />
                  <input type="hidden" name="is_active" value="false" />
                  <button type="submit" className="btn" disabled={archiving}>{archiving ? "Archiving…" : `Archive ${moved.account.code}`}</button>
                  <span className="text-[13px] text-muted">It holds nothing now. Archived, it leaves the lists; its entries stay.</span>
                </ActionForm>
              )
            ) : (
              <p className="text-[13px] text-muted">
                <span className="num">{moved.account.code}</span> still holds <span className="num">{formatAmount(moved.balance_left.replace(/^-/, ""))}</span>.{" "}
                <button type="button" className="font-semibold text-brand hover:underline" onClick={onAgain}>Move the rest</button>
              </p>
            )}
          </>
        ) : (
          <p>
            {moved.request_id
              ? <Link href={`/journal/requests/${encodeURIComponent(moved.request_id)}`} className="font-semibold text-brand hover:underline">See the journal entry waiting for approval</Link>
              : <Link href="/journal" className="font-semibold text-brand hover:underline">See the journal</Link>}
          </p>
        )}
      </div>
    );
  }

  if (Number(offer.balance) === 0) {
    return (
      <p className="mt-4 text-sm">
        It holds nothing now: there is nothing to move. <Link href={back} className="font-semibold text-brand hover:underline">Open the account</Link> to archive it.
      </p>
    );
  }

  return (
    <ActionForm action={action} state={state} pending={pending} resetOnSuccess={false} className="mt-4 grid gap-3">
      {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      <input type="hidden" name="id" value={offer.account.id} />
      <div className="flex flex-wrap gap-2.5">
        <div className="min-w-[240px] flex-1">
          <label className="field-label" htmlFor="contact_id">{payable ? "Supplier" : "Customer"}</label>
          <select className={`field ${bad("contact_id")}`} id="contact_id" name="contact_id" value={contactId} onChange={(e) => setContactId(e.target.value)} required>
            <option value="">Choose the {word}…</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
          {offer.contact && contactId === offer.contact.id && <p className="mt-1.5 text-[13px] text-muted">Suggested from the account&apos;s name or its entries: check it is the right {word}.</p>}
        </div>
        <div>
          <label className="field-label" htmlFor="date">Date</label>
          <DateInput className={`field ${bad("date")}`} id="date" name="date" defaultValue={today} max={today} required />
        </div>
        <div>
          <label className="field-label" htmlFor="amount">Amount</label>
          <MoneyInput wrap="w-[210px]" className={`text-right ${bad("amount")}`} id="amount" name="amount" value={amount} onChange={(e) => setAmount(e.target.value)} required
 aria-describedby="amount-hint" />
          <p id="amount-hint" className="mt-1.5 text-[13px] text-muted">The account holds {formatAmount(offer.amount)}</p>
        </div>
      </div>
      <div>
        <label className="field-label" htmlFor="memo">Memo</label>
        <LineText className={`field ${bad("memo")}`} id="memo" name="memo" maxLength={500} placeholder={`Moved from ${offer.account.code} ${offer.account.name} to ${offer.label}${name ? ` for ${name}` : ""}`} />
      </div>
      <p className="rounded-lg bg-brand-tint/40 px-3 py-2 text-[13px]">{moveNote(offer, amount, name)}</p>
      {offer.approval_limit && <p className="text-[13px] text-muted">A journal entry above {formatAmount(offer.approval_limit)} waits for approval before it posts.</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Moving…" : `Move to ${offer.label}`}</button>
        <Link href={back} className="btn">Cancel</Link>
      </div>
    </ActionForm>
  );
}
