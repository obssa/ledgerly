"use client";

import { useActionState } from "react";
import { ActionForm } from "./ActionForm";
import { Dt } from "./Dt";
import Link from "./Link";
import { Card } from "./ui";
import type { TransactionDraft } from "@/lib/api";
import { formatAmount, formatMoney } from "@/lib/format";
import { DRAFT_KIND_LABEL } from "@/lib/transactionDrafts";
import { discardDraft, postDraft } from "@/app/(app)/drafts/actions";

/**
 * A list's Drafts tab (138, E2): journals, deposits, payments, refunds or transfers saved to finish later, newest first.
 * Each opens again in its form, posts as it was saved (checked as the form checks it), or is discarded. Seen by whoever
 * saved it and by whoever may post that kind.
 */
export function TransactionDrafts({ drafts, empty, saved = false, title = "Drafts" }: {
  drafts: TransactionDraft[]; empty: string; saved?: boolean; title?: string;
}) {
  const kinds = new Set(drafts.map((d) => d.kind));
  // Which kind each is, when a list holds more than one, or refunds (to a customer or from a supplier).
  const showKind = kinds.size > 1 || kinds.has("refund");
  return (
    <Card className="!p-2" label={title}>
      {saved && <p role="status" className="m-2 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">Draft saved. Nothing is in the books until it is posted.</p>}
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">Date</th><th scope="col">What</th>{showKind && <th scope="col">Kind</th>}<th scope="col">Saved by</th><th scope="col">Last saved</th>
              <th scope="col" className="!text-right">Amount</th><th scope="col"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {drafts.length === 0 && <tr><td colSpan={showKind ? 7 : 6} className="text-muted">{empty}</td></tr>}
            {drafts.map((d) => (
              <tr key={d.id}>
                <td className="num"><Dt v={d.date} /></td>
                <td className="max-w-[360px] truncate font-semibold" title={d.label ?? undefined}>
                  <Link href={`/drafts/${encodeURIComponent(d.id)}`} className="hover:underline">{d.label ?? `${DRAFT_KIND_LABEL[d.kind]}, not finished`}</Link>
                </td>
                {showKind && <td className="text-[13px]">{d.kind === "refund" ? (d.side === "supplier" ? "Supplier refund" : "Customer refund") : DRAFT_KIND_LABEL[d.kind]}</td>}
                <td className="text-[13px]">{d.mine ? "You" : d.created_by.name ?? "—"}</td>
                <td className="num text-[13px]"><Dt v={d.updated_at} time /></td>
                <td className="num text-right">{d.amount ? (d.currency ? formatMoney(d.amount, d.currency) : formatAmount(d.amount)) : "—"}</td>
                <td><DraftRowActions draft={d} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function DraftRowActions({ draft }: { draft: TransactionDraft }) {
  const [posted, post, posting] = useActionState(postDraft, undefined);
  const [discarded, discard, discarding] = useActionState(discardDraft, undefined);
  const problem = posted?.error ?? discarded?.error;
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      <Link href={`/drafts/${encodeURIComponent(draft.id)}`} className="btn">Open</Link>
      {draft.can.post && (
        <ActionForm action={post} state={posted} pending={posting} draft={false} resetOnSuccess={false}>
          <input type="hidden" name="id" value={draft.id} />
          <input type="hidden" name="lock_version" value={draft.lock_version} />
          <button type="submit" className="btn btn-primary" disabled={posting || discarding}>{posting ? "Posting…" : "Post"}</button>
        </ActionForm>
      )}
      {draft.can.discard && (
        <ActionForm action={discard} state={discarded} pending={discarding} draft={false} resetOnSuccess={false}
          onSubmit={(e) => { if (!window.confirm("Discard this draft? It cannot be brought back.")) e.preventDefault(); }}>
          <input type="hidden" name="id" value={draft.id} />
          <button type="submit" className="btn" disabled={posting || discarding}>{discarding ? "Discarding…" : "Discard"}</button>
        </ActionForm>
      )}
      {problem && <p role="alert" className="basis-full text-right text-[13px] font-semibold text-bad">{problem}</p>}
    </div>
  );
}
