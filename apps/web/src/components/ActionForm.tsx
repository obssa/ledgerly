"use client";

import { startTransition, useEffect, useRef, type FormHTMLAttributes, type Ref } from "react";
import type { FormState } from "@/lib/forms";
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
  ref?: Ref<HTMLFormElement>;
};

/**
 * A form sent through its useActionState action, which keeps what was typed when the save is refused. React resets
 * a <form action={…}> after every action, refused or not, so a refused save used to come back with the fields empty
 * and only the error showing. This form is sent by hand instead (as InvoiceForm always was), clears itself only after
 * a save that went through, and puts the API's messages under the fields they are about.
 */
export function ActionForm({ action, state, pending, resetOnSuccess = true, onSubmit, ref, children, ...rest }: Props) {
  const form = useRef<HTMLFormElement | null>(null);
  const sent = useRef(false);
  const latest = useRef<unknown>(state);
  const wasPending = useRef(false);

  useEffect(() => {
    latest.current = state;
  }, [state]);

  useEffect(() => {
    const done = pending === undefined ? true : wasPending.current && !pending;
    if (pending !== undefined) wasPending.current = pending;
    if (!done || !sent.current) return;
    sent.current = false;
    const el = form.current;
    if (!el) return;
    const s = latest.current as FormState | undefined;
    if (s && (s.error || (s.fields && Object.keys(s.fields).length > 0))) {
      if (s.fields) showServerProblems(el, s.fields);
      return;
    }
    if (resetOnSuccess) el.reset();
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
      // Kept on the form so it is sent the plain way before the page's JavaScript has loaded. Once it has, onSubmit
      // sends it and prevents the default, and React then starts no reset of its own.
      action={action}
      noValidate
      onSubmit={(e) => {
        onSubmit?.(e);
        if (e.defaultPrevented) return; // the page's own handler stopped it (a "Are you sure?" answered no)
        e.preventDefault();
        const data = new FormData(e.currentTarget, (e.nativeEvent as unknown as SubmitEvent).submitter);
        sent.current = true;
        startTransition(() => action(data));
      }}
    >
      {children}
    </form>
  );
}
