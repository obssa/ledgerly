"use client";

import { useActionState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { postCreditDifference } from "./actions";

/** 169: the button beside a credit applied with no exchange difference. Nothing is posted until it is pressed. */
export function PostDifference({ id, label }: { id: string; label: string }) {
  const [state, action, pending] = useActionState(postCreditDifference, undefined);
  if (state?.notice) return <p role="status" className="text-[13px] font-semibold text-good">{state.notice}</p>;
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false}>
      {state?.error && <p role="alert" className="mb-1 text-[13px] font-semibold text-bad">{state.error}</p>}
      <input type="hidden" name="id" value={id} />
      <button type="submit" className="btn whitespace-nowrap" disabled={pending} aria-label={label}>{pending ? "Posting…" : "Post the difference"}</button>
    </ActionForm>
  );
}
