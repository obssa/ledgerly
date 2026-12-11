"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/Link";
import { useDates } from "@/components/DatePrefs";
import type { FormState } from "@/lib/forms";
import {
  ACK_FIELD, acknowledgedCopy, askInstead, canProceed, confirmEffects, confirmFacts, confirmTitle, kindsOf, proceedLabel, warningsFor, withAcknowledged,
  type AckKind, type ConfirmVerb, type EditWarning,
} from "@/lib/editWarnings";

/**
 * The pop-up before a change to something the bank's statement agrees with, or dated in closed books: what the
 * change touches, what going ahead does, and Cancel or "Yes, edit it". It opens in place over the page (a native
 * dialog, as the "+ Add new" dialogs are: components/QuickAdd.tsx), starts on Cancel, and Escape cancels. When the
 * person may not go ahead (closed books, not an owner or admin) there is only Close, and who to ask.
 *
 * It is shown at two moments: when Edit, Void or Reverse is clicked on the transaction's page (ConfirmLink,
 * ConfirmSubmit, from the page's `edit_warnings`), and on Save if the server still asks (useConfirmResubmit: something
 * new since the page loaded). Focus goes back to where it was when the dialog closes. Not printed.
 */
export function ConfirmEdit({ warnings, verb, onProceed, onCancel }: {
  warnings: readonly EditWarning[]; verb: ConfirmVerb; onProceed: () => void; onCancel: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const went = useRef(false);
  const heading = useId();
  const body = useId();
  const { date } = useDates();
  const may = canProceed(warnings);

  const trigger = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (!d.open) {
      // What had the focus (the Edit or Void button, the form's Save) gets it back when the dialog goes.
      trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      d.showModal();
    }
    cancel.current?.focus();   // the safe answer is the one under the Enter key
    return () => {
      const before = trigger.current;
      if (before && document.contains(before)) before.focus();
    };
  }, []);

  if (typeof document === "undefined") return null;
  return createPortal(
    <dialog ref={dialog} aria-labelledby={heading} aria-describedby={body}
      // Escape, or the dialog closed any other way, is Cancel; each dialog answers only its own close.
      onClose={(e) => { if (e.target === e.currentTarget && !went.current) onCancel(); }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(520px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[#0c2420]/40 backdrop:backdrop-blur-[2px] print:hidden">
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        <div className="border-b border-line px-5 py-4">
          <h2 id={heading} className="text-[17px] font-bold">{confirmTitle(warnings)}</h2>
        </div>
        <div id={body} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4 text-[14px]">
          <ul className="grid gap-1.5">
            {confirmFacts(warnings, (iso) => date(iso)).map((line) => <li key={line} className="font-semibold">{line}</li>)}
          </ul>
          {may ? (
            <>
              <p className="text-muted">If you {verb} it:</p>
              <ul className="grid list-disc gap-1.5 pl-5 text-muted">
                {confirmEffects(warnings, verb).map((line) => <li key={line}>{line}</li>)}
              </ul>
            </>
          ) : (
            <p role="note" className="rounded-lg bg-brand-tint/40 px-3 py-2">{askInstead(warnings)}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line bg-canvas px-5 py-3">
          <button ref={cancel} type="button" className="btn" onClick={() => dialog.current?.close()}>{may ? "Cancel" : "Close"}</button>
          {may && (
            <button type="button" className="btn btn-primary" onClick={() => { went.current = true; onProceed(); }}>{proceedLabel(verb)}</button>
          )}
        </div>
      </div>
    </dialog>,
    document.body,
  );
}

/** The confirmed kinds as the form sends them: one hidden `acknowledge` field each. */
export function AcknowledgedFields({ kinds }: { kinds: readonly AckKind[] }) {
  return <>{kinds.map((k) => <input key={k} type="hidden" name={ACK_FIELD} value={k} />)}</>;
}

/**
 * A link to the page where the change is made (Edit). With nothing to warn about it is a plain link. Otherwise a
 * click opens the pop-up first, so the person learns before typing; "Yes, edit it" goes on to the page with what was
 * confirmed in its address (`?ack=`), which the page checks against the fixed kinds and sends with the save.
 */
export function ConfirmLink({ href, warnings, verb = "edit", className, children }: {
  href: string; warnings?: readonly EditWarning[] | null; verb?: ConfirmVerb; className?: string; children: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const asked = warningsFor(verb, warnings);
  if (asked.length === 0) return <Link href={href} className={className}>{children}</Link>;
  return (
    <>
      <Link href={href} className={className} aria-haspopup="dialog" onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;   // a new tab is asked on Save instead
        e.preventDefault();
        setOpen(true);
      }}>{children}</Link>
      {open && <ConfirmEdit warnings={asked} verb={verb} onCancel={() => setOpen(false)}
        onProceed={() => { setOpen(false); router.push(withAcknowledged(href, kindsOf(asked))); }} />}
    </>
  );
}

/**
 * The button of a form on the transaction's own page (Void, Reverse, Approve). With nothing to warn about it is the
 * plain submit button. Otherwise a click opens the pop-up first; "Yes, void it" sends the form as it is filled in,
 * with what was confirmed in hidden `acknowledge` fields. Cancel sends nothing and leaves what was typed. Once
 * confirmed it stays confirmed, so a save refused for another reason (no reason typed) is not asked about twice.
 */
export function ConfirmSubmit({ warnings, verb, className = "btn", disabled, children }: {
  warnings?: readonly EditWarning[] | null; verb: ConfirmVerb; className?: string; disabled?: boolean; children: ReactNode;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const go = useRef(false);
  const [open, setOpen] = useState(false);
  const [confirmed, setConfirmed] = useState<AckKind[] | null>(null);
  const asked = warningsFor(verb, warnings);

  useEffect(() => {
    if (!go.current || !confirmed) return;
    go.current = false;
    const b = button.current;
    b?.form?.requestSubmit(b);   // by now it is the form's submit button, and the hidden fields are in the form
  }, [confirmed]);

  if (asked.length === 0) return <button type="submit" className={className} disabled={disabled}>{children}</button>;
  return (
    <>
      <AcknowledgedFields kinds={confirmed ?? []} />
      <button ref={button} type={confirmed ? "submit" : "button"} className={className} disabled={disabled}
        aria-haspopup={confirmed ? undefined : "dialog"} onClick={confirmed ? undefined : () => setOpen(true)}>{children}</button>
      {open && <ConfirmEdit warnings={asked} verb={verb} onCancel={() => setOpen(false)}
        onProceed={() => { setOpen(false); go.current = true; setConfirmed(kindsOf(asked)); }} />}
    </>
  );
}

/**
 * The second moment: a save the server answered with "confirm this first" (FormState.confirm). The form that sent it
 * keeps what was sent (`sent(data)` at each submit); when its answer asks, `asked` holds the warnings for the pop-up.
 * `proceed()` sends the same data again with the confirmed kinds added (acknowledgedCopy), and `cancel()` closes the
 * pop-up with everything typed still in the form. A form that did not send the request shows nothing, so forms that
 * share one action state do not all ask at once.
 */
export function useConfirmResubmit(state: unknown, send: (data: FormData) => void) {
  const last = useRef<FormData | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [seen, setSeen] = useState(state);
  const [asked, setAsked] = useState<EditWarning[] | null>(null);

  // A new answer from the action. It is this form's only if this form was waiting for one.
  if (state !== seen) {
    setSeen(state);
    if (waiting) {
      setWaiting(false);
      const confirm = (state as FormState | undefined)?.confirm;
      if (confirm && confirm.length > 0) setAsked(confirm);
    }
  }

  return {
    asked,
    /** Call with the data of every submit, before it is sent. */
    sent(data: FormData) {
      last.current = data;
      setWaiting(true);
    },
    cancel() {
      setAsked(null);
    },
    proceed() {
      const data = last.current;
      const warnings = asked;
      setAsked(null);
      if (!data || !warnings) return;
      const again = acknowledgedCopy(data, warnings);
      last.current = again;
      setWaiting(true);
      send(again);
    },
  };
}

/** The pop-up of useConfirmResubmit, for the form to render. */
export function ConfirmOnSave({ confirm, verb = "edit" }: { confirm: ReturnType<typeof useConfirmResubmit>; verb?: ConfirmVerb }) {
  if (!confirm.asked) return null;
  return <ConfirmEdit warnings={confirm.asked} verb={verb} onCancel={confirm.cancel} onProceed={confirm.proceed} />;
}
