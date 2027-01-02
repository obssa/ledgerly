"use client";

import { useState } from "react";
import { MoneyInput } from "@/components/MoneyInput";
import { formatAmount, formatMoney } from "@/lib/format";
import { applyDefault, applyProblem } from "@/lib/payments";

interface Applicable {
  id: string;
  number: string | null;
  amount_due: string;
}

/**
 * The document and the amount of a small apply form (Apply credit on a credit note or supplier credit, Allocate the
 * rest on a payment): the amount starts at what is left, or at what the chosen document owes when that is less, and
 * follows the choice until it is typed. While typing it is held to both limits; `problem` says which, and the form's
 * button stays off meanwhile. The API checks the same (ApplyCredit, AllocatePayment).
 */
export function useApplyAmount(documents: readonly Applicable[], left: string, noun: "invoice" | "bill") {
  const [docId, setDocId] = useState(documents[0]?.id ?? "");
  const [typed, setTyped] = useState<string | null>(null);
  const doc = documents.find((d) => d.id === docId) ?? documents[0];
  const owed = doc?.amount_due ?? "0.00";
  const amount = typed ?? applyDefault(left, owed);
  const problem = amount.trim() === "" ? null : applyProblem(amount, left, owed, doc?.number ?? `The ${noun}`);
  return { docId: doc?.id ?? "", setDocId, amount, setAmount: setTyped, problem };
}

/** The select and the amount of useApplyAmount, with the limit under the amount when it is passed. */
export function ApplyAmountFields({ a, documents, noun, selectName, selectId, amountId, invalid, currency }: {
  a: ReturnType<typeof useApplyAmount>;
  /** The currency of what is applied and of every document offered: named in the list and inside the amount field. */
  currency?: string;
  documents: readonly Applicable[];
  noun: "invoice" | "bill";
  selectName: string;
  selectId: string;
  amountId: string;
  invalid?: boolean;
}) {
  return (
    <>
      <div>
        <label className="field-label" htmlFor={selectId}>{noun === "bill" ? "Bill" : "Invoice"}</label>
        <select className="field" id={selectId} name={selectName} required data-state="" value={a.docId} onChange={(e) => a.setDocId(e.target.value)}>
          {documents.map((d) => <option key={d.id} value={d.id}>{d.number} · {noun === "bill" ? "to pay" : "owes"} {currency ? formatMoney(d.amount_due, currency) : formatAmount(d.amount_due)}</option>)}
        </select>
      </div>
      <div>
        <label className="field-label" htmlFor={amountId}>Amount</label>
        <MoneyInput currency={currency} className={invalid || a.problem ? "!border-bad" : ""} id={amountId} name="amount" required data-state=""
          value={a.amount} onChange={(e) => a.setAmount(e.target.value)} aria-invalid={Boolean(a.problem) || undefined}
          aria-describedby={a.problem ? `${amountId}-limit` : undefined} />
        {a.problem && <p id={`${amountId}-limit`} role="status" className="mt-1.5 text-[13px] font-semibold text-bad">{a.problem}</p>}
      </div>
    </>
  );
}
