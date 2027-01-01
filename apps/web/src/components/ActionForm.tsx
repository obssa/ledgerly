"use client";

import { formDataOf } from "@/lib/formData";
import { startTransition, useEffect, useRef, type FormHTMLAttributes, type Ref } from "react";
import type { FormState } from "@/lib/forms";
import type { ConfirmVerb } from "@/lib/editWarnings";
import { ConfirmOnSave, useConfirmResubmit } from "./ConfirmEdit";
import { DraftNotice, useFormDraft, type Draft } from "./FormDrafts";
import { showServerProblems } from "./LiveValidation";

type Props = Omit<FormHTMLAttributes<HTMLFormElement>, "action"> & {
  /** The form's action, from useActionState. */
  action: (data: FormData) => void;
  /** What the action said last (useActionState's state): a refusal keeps what was typed and marks the fields. */
  state?: unknown;
  /** useActionState's pending flag: the form knows when the action is done. */
  pending?: boolean;
  /** Clear the form after a save that went through, as a plain form does (default). */
  resetOnSuccess?: boolean;
  /** Keep what is typed in this browser until it is saved (default), or not (false). */
  draft?: boolean;
  /** Names the kept draft, for a form that opens in more than one way on the same page (a transfer from a given account). */
  draftId?: string;
  /** Drafts of the form's own state (useStateDraft, such as its lines): one note, one discard, gone when saved. */
  drafts?: Draft[];
  /** What the form does, for the pop-up when the save must be confirmed first (reconciled, matched, closed books). */
  confirmVerb?: ConfirmVerb;
  ref?: Ref<HTMLFormElement>;
};

/**
 * After a save: what was typed goes back to each field's starting value, as form.reset() does, but every choice in a
 * list (a <select>) stays as picked. React moves a text field's or a checkbox's starting value when the page is
 * refreshed with the saved values, but never a select's: it keeps the one from when the page first drew it. A plain
 * reset therefore showed the choice from before the save (a saved "Nobody" came back as "Owners and admins"), and a
 * second save would have sent that old choice. What was picked is what was saved, so it stays.
 * So does a tick or a radio button the page keeps in its own state (`checked={…}`, marked data-state): React never moves
 * its starting value either, so a reset changed it on the screen while the page still counted it as picked (a
 * reconciliation saved for later lost its ticks, and then could not be finished).
 */
export function clearTyped(form: HTMLFormElement): void {
  for (const el of Array.from(form.elements)) {
    if (el instanceof HTMLTextAreaElement) el.value = el.defaultValue;
    else if (el instanceof HTMLInputElement) {
      if ("state" in el.dataset) continue;
      if (el.type === "checkbox" || el.type === "radio") el.checked = el.defaultChecked;
      else if (el.type === "file") {
        el.value = "";
        // A file control that draws its own list of what was chosen (components/document/FilePicker) is told it is empty.
        el.dispatchEvent(new Event("change", { bubbles: true }));
      }
      else if (!["hidden", "submit", "button", "reset", "image"].includes(el.type)) el.value = el.defaultValue;
    }
  }
}

/**
 * A form sent through its useActionState action, which keeps what was typed when the save is refused. React resets
 * a <form action={…}> after every action, refused or not, so a refused save used to come back with the fields empty
 * and only the error showing. This form is sent by hand instead (as InvoiceForm always was), clears itself only after
 * a save that went through, and puts the API's messages under the fields they are about.
 *
 * What is typed is also kept in this browser until it is saved (components/FormDrafts.tsx): a form left half filled
 * opens again as it was left, with a note and a way to discard it.
 *
 * A save the API wants confirmed first (FormState.confirm) is not a refusal and not a save: the pop-up opens over
 * the form, "Yes" sends the same data again with what was confirmed, and Cancel leaves everything typed where it is.
 */
export function ActionForm({ action, state, pending, resetOnSuccess = true, draft = true, draftId, drafts = [], confirmVerb = "edit", onSubmit, ref, children, ...rest }: Props) {
  const form = useRef<HTMLFormElement | null>(null);
  const sent = useRef(false);
  const latest = useRef<unknown>(state);
  const wasPending = useRef(false);
  const fields = useFormDraft(form, { enabled: draft, id: draftId });
  const all = [fields, ...drafts];
  const kept = {
    restoredAt: all.find((d) => d.restoredAt !== null)?.restoredAt ?? null,
    discard: () => all.forEach((d) => d.discard()),
    forget: () => all.forEach((d) => d.forget()),
    sending: (on: boolean) => all.forEach((d) => d.sending(on)),
  };

  const send = (data: FormData) => {
    sent.current = true;
    kept.sending(true);
    startTransition(() => action(data));
  };
  const confirm = useConfirmResubmit(state, send);

  useEffect(() => {
    latest.current = state;
  }, [state]);

  useEffect(() => {
    const done = pending === undefined ? true : wasPending.current && !pending;
    if (pending !== undefined) wasPending.current = pending;
    if (!done || !sent.current) return;
    sent.current = false;
    kept.sending(false);
    const el = form.current;
    if (!el) return;
    const s = latest.current as FormState | undefined;
    if (s && s.confirm && s.confirm.length > 0) return; // asked to confirm: nothing was saved, and nothing typed is cleared
    if (s && (s.error || (s.fields && Object.keys(s.fields).length > 0))) {
      if (s.fields) showServerProblems(el, s.fields);
      return;
    }
    if (resetOnSuccess) clearTyped(el);
    kept.forget(); // saved: nothing is unfinished any more
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, state, resetOnSuccess]);

  const setRef = (el: HTMLFormElement | null) => {
    form.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref && typeof ref === "object") (ref as { current: HTMLFormElement | null }).current = el;
  };

  return (
    <form
      {...rest}
      ref={setRef}
      data-action-form=""
      // Kept on the form so it is sent the plain way before the page's JavaScript has loaded. Once it has, onSubmit
      // sends it and prevents the default, and React then starts no reset of its own.
      action={action}
      noValidate
      onSubmit={(e) => {
        onSubmit?.(e);
        if (e.defaultPrevented) return; // the page's own handler stopped it (a "Are you sure?" answered no)
        e.preventDefault();
        const data = formDataOf(e.currentTarget, (e.nativeEvent as unknown as SubmitEvent).submitter);
        confirm.sent(data);
        send(data);
      }}
    >
      <ConfirmOnSave confirm={confirm} verb={confirmVerb} />
      <DraftNotice at={kept.restoredAt} onDiscard={kept.discard} />
      {children}
    </form>
  );
}
