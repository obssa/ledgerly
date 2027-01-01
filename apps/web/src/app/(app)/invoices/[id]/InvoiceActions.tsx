"use client";

import { createContext, useActionState, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { ActionForm } from "@/components/ActionForm";
import { ConfirmSubmit } from "@/components/ConfirmEdit";
import { ActionDialog, ActionProblem, DialogFooter, DialogResult } from "@/components/document/ActionDialog";
import { announce } from "@/components/document/signals";
import type { Workflow } from "@/lib/documentActions";
import type { EditWarning } from "@/lib/editWarnings";
import type { FormState } from "@/lib/forms";
import { billAction } from "../../bills/actions";
import { invoiceAction } from "../actions";
import { LineText } from "@/components/LineText";

type Go = { action: (data: FormData) => void; state: FormState | undefined; pending: boolean };

/** Approve and Send for approval: one action for the page, so the header's button and what it answered are one. */
const WorkflowContext = createContext<Go | null>(null);

/**
 * What moves an invoice or a bill on: approve and post, send for approval, reject, void (lib/documentActions
 * workflowOf says which of them apply; the API checks again on every call). It stands around the whole page and is
 * there before and after each step: the button that approved the draft is gone once it is posted, and the Void form
 * once it is void, so what was done is said from here, on the page. Reject and Void each ask for a reason in a pop-up.
 */
export function InvoiceWorkflow({ id, flow, warnings, children }: {
  id: string;
  flow: Workflow;
  /** What a void touches that is confirmed first (reconciled, matched to a statement line, closed books). */
  warnings?: readonly EditWarning[] | null;
  children: ReactNode;
}) {
  const act = flow.bill ? billAction : invoiceAction;   // a supplier credit goes through the bill routes too
  const [goState, go, going] = useActionState(act, undefined);
  const [rejectState, reject, rejecting] = useActionState(act, undefined);
  const [voidState, voidIt, voiding] = useActionState(act, undefined);

  // The header's buttons have no form to answer in: the page says what they did, or why they were refused.
  const seen = useRef(goState);
  useEffect(() => {
    if (goState === seen.current) return;
    seen.current = goState;
    if (goState?.notice) announce({ tone: "good", text: goState.notice });
    else if (goState?.error) announce({ tone: "bad", text: goState.error });
  }, [goState]);

  const value = useMemo(() => ({ action: go, state: goState, pending: going }), [go, goState, going]);
  const supplierCredit = flow.noun === "supplier credit";

  return (
    <WorkflowContext.Provider value={value}>
      {children}

      {/* Awaiting approval: sent back to draft with the reason, for whoever made it to change. */}
      <ActionDialog name="reject" title={`Reject this ${flow.noun}`} intro="It goes back to draft, unposted. The reason is kept in its history.">
        <DialogResult state={rejectState} />
        {flow.reject ? (
          <ActionForm action={reject} state={rejectState} pending={rejecting} className="grid gap-3">
            <ActionProblem state={rejectState} />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="action" value="reject" />
            <div>
              <label className="field-label" htmlFor="reject-reason">Reason</label>
              <LineText className="field" id="reject-reason" name="reason" minLength={3} maxLength={500} required placeholder={flow.bill ? "Wrong supplier" : "Wrong customer"} />
            </div>
            <DialogFooter cancelDisabled={rejecting}>
              <button type="submit" className="btn btn-primary" disabled={rejecting}>{rejecting ? "Rejecting…" : "Reject"}</button>
            </DialogFooter>
          </ActionForm>
        ) : <p className="text-sm text-muted">Only a {flow.noun} that is waiting for approval can be rejected.</p>}
      </ActionDialog>

      <ActionDialog name="void" title={`Void this ${flow.noun}`}>
        <DialogResult state={voidState} />
        {flow.void ? (
          <ActionForm action={voidIt} state={voidState} pending={voiding} confirmVerb="void" className="grid gap-3">
            <ActionProblem state={voidState} />
            <input type="hidden" name="id" value={id} />
            <input type="hidden" name="action" value="void" />
            <p className="text-sm text-muted">
              {flow.draft
                ? "Nothing was posted, so nothing is reversed. It no longer counts anywhere, and its number is kept."
                : supplierCredit
                ? "It comes off the bills it was applied to, so they are owed again. The entry is reversed and the number kept."
                : <>The entry is reversed and the number kept.{flow.bill ? "" : " A registered e-invoice is corrected with a credit note instead."}</>}
            </p>
            <div>
              <label className="field-label" htmlFor="void-reason">Reason</label>
              <LineText className="field" id="void-reason" name="reason" minLength={3} maxLength={500} required />
            </div>
            <DialogFooter cancelDisabled={voiding}>
              {/* A posted one the bank statement agrees with, or dated in closed books, asks first; a draft has nothing to ask. */}
              <ConfirmSubmit warnings={flow.draft ? undefined : warnings ?? undefined} verb="void" className="btn !border-[#f3b5ae] !text-bad hover:!bg-bad-tint" disabled={voiding}>
                {voiding ? "Voiding…" : supplierCredit ? "Void supplier credit" : flow.bill ? "Void bill" : flow.noun === "credit note" ? "Void credit note" : "Void invoice"}
              </ConfirmSubmit>
            </DialogFooter>
          </ActionForm>
        ) : (
          <p className="text-sm text-muted">
            {flow.registered
              ? "Registered with the tax authority: correct it with a credit note and, if needed, a new invoice."
              : `This ${flow.noun} cannot be voided as it is.`}
          </p>
        )}
      </ActionDialog>
    </WorkflowContext.Provider>
  );
}

/**
 * The header's main button: Post for a draft, Approve and post for one that waits for approval (someone else's), or,
 * for a role that cannot post, Send for approval.
 */
export function WorkflowButton({ id, step, waiting = false }: { id: string; step: "approve" | "submit"; waiting?: boolean }) {
  const go = useContext(WorkflowContext);
  if (!go) return null;
  return (
    <ActionForm action={go.action} state={go.state} pending={go.pending} draft={false}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="action" value={step} />
      <button type="submit" className="btn btn-primary" disabled={go.pending}>
        {step === "approve" ? (go.pending ? "Posting…" : waiting ? "Approve and post" : "Post") : go.pending ? "Sending…" : "Send for approval"}
      </button>
    </ActionForm>
  );
}
