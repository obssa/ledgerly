"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { DateInput } from "@/components/DateInput";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card } from "@/components/ui";
import { unapplySettlement } from "@/app/(app)/open-items-actions";
import { otherHref, otherLabel, type Application } from "@/lib/applications";
import { todayIn } from "@/lib/dates";
import { formatMoney } from "@/lib/format";

/**
 * 141: the settlements standing on a record (a bill, an invoice, a payment, a credit, a journal's open item), each
 * with an Un-apply button. Un-applying takes back that one settlement and nothing else: what it settled owes again,
 * the credit is available again, and both records stay as they are.
 *
 * `tab`: in a document's panel (components/document/DocumentRail), under a tab that already names it. It is then
 * always drawn, with `empty` said when nothing is applied, so "Un-applied." still has a place after the last one goes.
 */
export function AppliedList({ applications, canUnapply, bare = false, tab = false, empty = "Nothing is applied yet." }: {
  applications: Application[];
  /** This member may apply and un-apply on this side. */
  canUnapply: boolean;
  /** Inside another card: no frame of its own. */
  bare?: boolean;
  /** Inside a tab named Applied: no frame and no heading, and never left out. */
  tab?: boolean;
  /** What a tab says when nothing is applied. */
  empty?: string;
}) {
  const [asking, setAsking] = useState<string | null>(null);
  const [state, action, pending] = useActionState(unapplySettlement, undefined);
  const today = todayIn();
  if (!tab && applications.length === 0 && !state?.notice) return null;

  const body = (
    <>
      {!tab && <h2 className={bare ? "mb-2 mt-5 text-[15px] font-bold" : "text-[17px] font-bold"}>Applied</h2>}
      {state?.error && <p role="alert" className={`${tab ? "mb-2" : "mt-2"} rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad`}>{state.error}</p>}
      {state?.notice && <p role="status" className={`${tab ? "mb-2" : "mt-2"} rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good`}>{state.notice}</p>}
      {tab && applications.length === 0 && <p className="text-sm text-muted">{empty}</p>}
      <ul className={tab ? "text-sm [&>li:first-child]:border-t-0 [&>li:first-child]:pt-0" : "mt-1.5 text-sm"}>
        {applications.map((a) => {
          const href = otherHref(a.other);
          const name = otherLabel(a.other);
          return (
            <li key={`${a.kind}-${a.id}`} className="border-t border-line py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  {a.role === "credit" ? "To " : "From "}
                  {href ? <Link href={href} className="num font-semibold hover:underline">{name}</Link> : <span className="num font-semibold">{name}</span>}
                  <span className="text-muted"> on <span className="num"><Dt v={a.date} /></span></span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="num font-semibold">{formatMoney(a.amount, a.currency)}</span>
                  {canUnapply && a.can_unapply && asking !== a.id && (
                    <button type="button" className="btn" onClick={() => setAsking(a.id)}>Un-apply</button>
                  )}
                </span>
              </div>
              {asking === a.id && (
                <ActionForm action={action} state={state} pending={pending} draft={false} className="mt-2 flex flex-wrap items-end gap-3 rounded-lg bg-warn-tint px-3 py-2.5">
                  <input type="hidden" name="kind" value={a.kind} />
                  <input type="hidden" name="id" value={a.id} />
                  <p className="basis-full text-[13px]">
                    Un-apply <span className="num font-semibold">{formatMoney(a.amount, a.currency)}</span> {a.role === "credit" ? "from" : "of"} {name}? What it settled owes again and the credit is available again. Nothing else changes.
                  </p>
                  <div>
                    <label className="field-label" htmlFor={`unapply-date-${a.id}`}>Date un-applied</label>
                    <DateInput className="field" id={`unapply-date-${a.id}`} name="date" defaultValue={today < a.date ? a.date : today} min={a.date} max={today} required />
                  </div>
                  <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Un-applying…" : "Un-apply"}</button>
                  <button type="button" className="btn" onClick={() => setAsking(null)}>Keep it</button>
                </ActionForm>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
  // Named, so a page can point to it ("un-apply it first": a credit note that cannot be edited while applied).
  if (tab) return <section aria-label="Applied" id="applied">{body}</section>;
  return bare ? body : <Card label="Applied" id="applied" className="scroll-mt-24">{body}</Card>;
}
