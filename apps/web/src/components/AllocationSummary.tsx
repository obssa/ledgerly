"use client";

import type { ReactNode } from "react";
import { formatMoney } from "@/lib/format";
import { allocationNote, keepLabel, keepsLeft, type AllocationCheck } from "@/lib/payments";

/**
 * Under the rows a payment settles (Receive payment, Pay bills, their edits, Confirm a scheduled payment): what was
 * received or paid, the tax withheld, what is allocated and what is not. When they differ, a note says so: red when
 * more is allocated than there is, amber when some is left over, which becomes the customer's credit (an advance to
 * the supplier) that their balance shows. The tick in the amber note keeps it on purpose (keep_as_credit, sent to the
 * API as acknowledge: unallocated); recording stays off until the rest is allocated or it is ticked (allocationBlock).
 * `children`: the buttons that fill the rows in (Settle oldest first, Spread the amount).
 */
export function AllocationSummary({ c, currency, kind, contactName, keptUpTo, onKeep, children }: {
  c: AllocationCheck;
  currency: string;
  kind: "invoice" | "bill";
  contactName: string;
  keptUpTo: string | null;
  onKeep: (upTo: string | null) => void;
  children?: ReactNode;
}) {
  const withheld = c.withheld !== "0.00";
  const note = allocationNote(c, currency, kind, contactName, withheld);
  const keeping = keepsLeft(c, keptUpTo);
  const left = c.left.startsWith("-") ? c.left.slice(1) : c.left;
  return (
    <div className="px-3 pb-2 pt-3 text-sm" data-allocation={c.state}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {children}
        <dl className="ml-auto flex flex-wrap gap-5">
          <div><dt className="text-muted">{kind === "invoice" ? "Received" : "Paid"}</dt><dd className="num font-semibold">{formatMoney(c.received, currency)}</dd></div>
          {withheld && <div><dt className="text-muted">Tax withheld</dt><dd className="num font-semibold">{formatMoney(c.withheld, currency)}</dd></div>}
          <div><dt className="text-muted">Allocated</dt><dd className="num font-semibold">{formatMoney(c.allocated, currency)}</dd></div>
          <div>
            <dt className="text-muted">{c.state === "over" ? "Allocated too much" : "Not allocated"}</dt>
            <dd className={`num font-semibold ${c.state === "over" ? "text-bad" : c.state === "under" ? "text-warn" : ""}`} data-not-allocated="">{formatMoney(left, currency)}</dd>
          </div>
        </dl>
      </div>
      {note && (
        <div role="status" data-allocation-note={c.state}
          className={`mt-3 rounded-lg px-3 py-2 text-[13px] ${note.tone === "bad" ? "bg-bad-tint text-bad" : "bg-warn-tint text-warn"}`}>
          <p className="font-semibold">{note.text}</p>
          {c.state === "under" && (
            <label className="mt-2 flex items-center gap-2 font-semibold">
              <input type="checkbox" data-state="" name="keep_as_credit" className="size-4" checked={keeping}
                onChange={(e) => onKeep(e.target.checked ? c.left : null)} />
              {keepLabel(c, currency, kind)}
            </label>
          )}
        </div>
      )}
    </div>
  );
}
