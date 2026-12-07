"use client";

import { ActionForm } from "@/components/ActionForm";
import { useActionState } from "react";
import { Card } from "@/components/ui";
import { postSalesReceipt } from "../actions";

/** E1: a draft posted when it is ready, under the number it was saved with. */
export function PostSalesReceipt({ id }: { id: string }) {
  const [state, action, pending] = useActionState(postSalesReceipt, undefined);

  return (
    <Card label="Post cash sale">
      <h2 className="text-[17px] font-bold">Post this cash sale</h2>
      <p className="mt-1.5 text-[13px] text-muted">A draft is not in the books yet. Posting records the sale and the money received; stock products leave at their cost.</p>
      {state?.error && <p role="alert" className="mt-3 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
      {state?.notice && <p role="status" className="mt-3 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>}
      <ActionForm action={action} state={state} pending={pending} className="mt-3">
        <input type="hidden" name="id" value={id} />
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Posting…" : "Post cash sale"}</button>
      </ActionForm>
    </Card>
  );
}
