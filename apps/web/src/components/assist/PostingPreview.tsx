"use client";

import { useId, useState } from "react";
import { previewPosting } from "@/app/(app)/assist/actions";
import { useDates } from "@/components/DatePrefs";
import type { PostingPreview as Preview, PreviewedKind } from "@/lib/api";
import { explainPosting } from "@/lib/assist/narrative/posting";
import type { Part } from "@/lib/assist/narrative/words";
import { formatAmount } from "@/lib/format";
import { useAssist } from "./store";
import { Cur } from "@/components/CompanyCurrency";

/*
 * "What will this do to my books?" on a saved draft (the assistant, step 11). Pressing it asks the API for the entry the
 * draft would post if it were approved now, built by approval's own code and never saved; it is shown in plain words
 * (lib/assist/narrative/posting) and as the debit and credit lines. Nothing is asked until it is pressed. The page shows
 * it only on a draft the person may approve or post; here it also waits for the assistant to be offered.
 */
export function PostingPreview({ kind, id, action, waiting = false }: { kind: PreviewedKind; id: string; action: "approve" | "post"; /** It waits for approval: the button reads Approve and post. */ waiting?: boolean }) {
  const { offered } = useAssist();
  const { date: written } = useDates();
  const [got, setGot] = useState<Preview | { problem: string } | null | "asking" | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const panel = useId();
  if (!offered) return null;

  const press = () => {
    if (open) return setOpen(false);
    setOpen(true);
    if (got !== undefined && got !== null) return;
    setGot("asking");
    previewPosting(kind, id).then(setGot).catch(() => setGot(null));
  };
  const part = (p: Part, i: number) => {
    if (typeof p === "string") return <span key={i}>{p}</span>;
    if ("date" in p) return <span key={i}>{written(p.date)}</span>;
    if ("percent" in p) return <span key={i} className="num">{p.percent}%</span>;
    return <span key={i} className="num font-semibold">{formatAmount(p.amount)}</span>;
  };
  const verb = waiting ? "Approve and post" : "Post";

  return (
    <div className="mb-4 print:hidden" data-assist="posting-preview">
      <button type="button" className="btn min-h-8 px-3 text-[13px]" aria-expanded={open} aria-controls={panel} onClick={press}>
        {open ? "Hide what this does to my books" : "What will this do to my books?"}
      </button>
      {open && (
        <section id={panel} aria-label="What this does to your books" className="mt-2 rounded-lg border border-line bg-brand-tint/40 p-3 text-[13.5px] leading-relaxed">
          {got === "asking" && <p role="status" className="text-muted">Working out the entry…</p>}
          {got === null && <p role="status" className="text-muted">This could not be worked out now. {verb} shows the entry on this page once it is posted.</p>}
          {got && got !== "asking" && "problem" in got && !("ready" in got) && <p role="status">{got.problem}</p>}
          {got && got !== "asking" && "ready" in got && !got.ready && (
            <p role="status"><span className="font-semibold">{verb} would stop here: </span>{got.problem}</p>
          )}
          {got && got !== "asking" && "ready" in got && got.ready && (
            <>
              <ul className="space-y-1.5">
                {explainPosting({ preview: got, action }).sentences.map((s, i) => <li key={i}>{s.map(part)}</li>)}
              </ul>
              <details className="mt-2">
                <summary className="cursor-pointer text-[12.5px] font-semibold text-brand">The entry, in debits and credits</summary>
                <div className="overflow-x-auto">
                  <table className="tbl mt-1.5 text-[13px]">
                    <thead>
                      <tr>
                        <th scope="col">Account</th>
                        <th scope="col" className="!text-right">Debit<Cur code={got.currency} /></th>
                        <th scope="col" className="!text-right">Credit<Cur code={got.currency} /></th>
                      </tr>
                    </thead>
                    <tbody>
                      {got.lines.map((l, i) => (
                        <tr key={i}>
                          <td>
                            {l.account ? <><span className="num">{l.account.code}</span> {l.account.name}</> : "An account"}
                            {l.description && <span className="text-muted"> · {l.description}</span>}
                            {l.estimate && <span className="ml-1.5 rounded-full bg-warn-tint px-2 py-0.5 text-[11px] font-semibold text-warn">Estimate</span>}
                          </td>
                          <td className="num text-right">{l.debit !== "0.00" ? formatAmount(l.debit) : ""}</td>
                          <td className="num text-right">{l.credit !== "0.00" ? formatAmount(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="font-semibold">
                        <th scope="row" className="text-left">Total, {got.currency}</th>
                        <td className="num text-right">{formatAmount(got.debit)}</td>
                        <td className="num text-right">{formatAmount(got.credit)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </details>
            </>
          )}
          <p className="mt-2 text-[12px] text-muted">Worked out by the same steps as {verb}, then thrown away: nothing is saved, numbered or posted.</p>
        </section>
      )}
    </div>
  );
}
