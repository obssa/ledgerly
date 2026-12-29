"use client";

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { FormState } from "@/lib/forms";
import { actionInAddress, withoutAction } from "@/lib/documentActions";
import { CLOSE_ACTIONS, OPEN_ACTION, announce, openAction, type OpenActionDetail } from "./signals";

/** The pop-up a form is drawn in, if any: the form closes it when its action went through. */
const DialogContext = createContext<{ close: () => void } | null>(null);

/** True inside a pop-up: the form's frame and heading are the pop-up's own. */
export function useInDialog(): boolean {
  return useContext(DialogContext) !== null;
}

/**
 * One thing that can be done to a document (email it, change its number, void it), in a pop-up over the page instead
 * of a card in a long column. It is in the page from the start, closed: a menu item or a button opens it by its name
 * (OpenAction), and `?do=<name>` in the address opens it as the page loads. A native dialog, as the "+ Add new" and
 * "are you sure" dialogs are: Escape closes it, the page behind cannot be reached while it is open, and the focus goes
 * back to where it was. Closing keeps what was typed. Not printed.
 */
export function ActionDialog({ name, title, intro, wide = false, startOpen = false, children }: {
  /** What opens it: OpenAction's `name`, and `?do=<name>`. */
  name: string;
  title: ReactNode;
  /** One line under the title. */
  intro?: ReactNode;
  /** For a form with lines or several columns (receive goods, a delivery, landed cost): nearly the whole window, so
   *  every column shows without scrolling sideways (28 Dec 2026). A short question stays a small pop-up. */
  wide?: boolean;
  /** Open as the page loads: something was left unfinished in it (a refund saved as a draft). */
  startOpen?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const heading = useId();

  const show = useCallback((from: HTMLElement | null) => {
    const d = dialog.current;
    if (!d || d.open) return;
    // A menu item is gone once its menu closes: the menu's button takes the focus back instead.
    const menu = from?.closest("details[data-menu]");
    back.current = menu ? menu.querySelector("summary") : from;
    d.showModal();
    // showModal focuses the first control, the close button; the form's first field is where a person starts.
    d.querySelector<HTMLElement>("[data-dialog-body] :is(input:not([type=hidden]), select, textarea):not([disabled])")?.focus();
  }, []);

  useEffect(() => {
    const d = dialog.current;
    const onOpen = (e: Event) => {
      const detail = (e as CustomEvent<OpenActionDetail>).detail;
      if (detail?.name === name) show(detail.from);
    };
    window.addEventListener(OPEN_ACTION, onOpen);
    // An action of the page went through (components/document/PageActions): its pop-up has done its work.
    const onDone = () => { if (d?.open) d.close(); };
    window.addEventListener(CLOSE_ACTIONS, onDone);
    let tidy = 0;
    if (actionInAddress(window.location.search) === name) {
      show(null);
      // Out of the address a moment later, so a reload does not open it again.
      tidy = window.setTimeout(() => window.history.replaceState(null, "", withoutAction(window.location.href)), 0);
    } else if (startOpen) show(null);
    return () => {
      window.removeEventListener(OPEN_ACTION, onOpen);
      window.removeEventListener(CLOSE_ACTIONS, onDone);
      window.clearTimeout(tidy);
      // The page is being left (a save that opens another page): a pop-up left open would stand over the next one.
      if (d?.open) d.close();
    };
  }, [name, show, startOpen]);

  const api = useMemo(() => ({ close: () => dialog.current?.close() }), []);

  return (
    <dialog ref={dialog} aria-labelledby={heading}
      // Each dialog answers only its own close: a confirmation opened over this one closing must not close this one.
      onClose={(e) => {
        if (e.target !== e.currentTarget) return;
        const before = back.current;
        back.current = null;
        if (before && document.contains(before)) before.focus();
      }}
      // A link leaves the pop-up: for a place on the page ("Go to Applied") or for another page (Edit). One that opens
      // beside the page (WhatsApp) does not.
      onClick={(e) => {
        const link = (e.target as Element).closest?.("a[href]");
        if (link && link.getAttribute("target") !== "_blank") dialog.current?.close();
      }}
      className={`m-auto max-h-[calc(100dvh-32px)] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[#0c2420]/40 backdrop:backdrop-blur-[2px] print:hidden ${wide ? "w-[min(1600px,calc(100vw-48px))]" : "w-[min(540px,calc(100vw-32px))]"}`}>
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 id={heading} className="text-[17px] font-bold">{title}</h2>
            {intro && <p className="mt-0.5 text-[13px] text-muted">{intro}</p>}
          </div>
          <button type="button" aria-label="Close" onClick={() => dialog.current?.close()}
            className="-mr-1.5 grid size-8 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
            <svg viewBox="0 0 24 24" className="size-[18px]" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        </div>
        <div data-dialog-body="" className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <DialogContext.Provider value={api}>{children}</DialogContext.Provider>
        </div>
      </div>
    </dialog>
  );
}

/**
 * A button that opens a pop-up by its name: a menu's item, a button in a card, or a button in another pop-up (which
 * closes first, so two are never stacked). The menu it sits in closes too. Named for the assistant's guided tours
 * (data-assist="open-<name>"), which point at it and wait for the pop-up to open.
 */
export function OpenAction({ name, className = "btn", children }: { name: string; className?: string; children: ReactNode }) {
  const hosting = useContext(DialogContext);
  return (
    <button type="button" aria-haspopup="dialog" data-assist={`open-${name}`} className={className} onClick={(e) => {
      const from = e.currentTarget;
      const menu = from.closest<HTMLDetailsElement>("details[data-menu]");
      hosting?.close();
      openAction(name, hosting ? null : from);
      if (menu) menu.open = false;
    }}>{children}</button>
  );
}

/** Cancel, beside a pop-up's own button: closes it and keeps what was typed. Draws nothing outside a pop-up. */
export function CloseDialog({ children = "Cancel", disabled = false }: { children?: ReactNode; disabled?: boolean }) {
  const hosting = useContext(DialogContext);
  if (!hosting) return null;
  return <button type="button" className="btn" disabled={disabled} onClick={hosting.close}>{children}</button>;
}

/**
 * The buttons of a form in a pop-up, pinned to the foot of the pop-up while its body scrolls, so they are always in
 * view (25 Dec 2026): Cancel on the left, the form's own buttons on the right with the main one last, in the order of
 * an entry page's save bar. Outside a pop-up (the same form in a card) it is a plain row of the form's buttons.
 */
export function DialogFooter({ children, cancelDisabled = false, cancel = "Cancel" }: {
  children: ReactNode;
  cancelDisabled?: boolean;
  cancel?: ReactNode;
}) {
  const hosted = useInDialog();
  if (!hosted) return <div className="flex flex-wrap gap-2">{children}</div>;
  return (
    <div data-dialog-footer="" className="sticky bottom-0 z-10 -mx-5 -mb-4 mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-5 py-3">
      <CloseDialog disabled={cancelDisabled}>{cancel}</CloseDialog>
      <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );
}

/**
 * After an action in a pop-up went through: the pop-up closes and the page says what was done, once. A refusal stays
 * in the pop-up, beside what was typed. Outside a pop-up this does nothing: the form shows its own notice.
 */
export function useDialogResult(state: unknown): void {
  const dialog = useContext(DialogContext);
  const seen = useRef(state);
  useEffect(() => {
    if (state === seen.current) return;
    seen.current = state;
    const notice = (state as FormState | undefined)?.notice;
    if (!dialog || !notice) return;
    dialog.close();
    announce({ tone: "good", text: notice });
  }, [state, dialog]);
}

/**
 * useDialogResult for a pop-up whose form is gone once its action went through (a voided invoice has no Void form
 * any more): placed in the pop-up beside the form, it is still there to close the pop-up and say what was done.
 */
export function DialogResult({ state }: { state: FormState | undefined }) {
  useDialogResult(state);
  return null;
}

const PROBLEM = "rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad";
const DONE = "rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good";

/** Why an action was refused, in red, where the form is. */
export function ActionProblem({ state, className = "" }: { state: FormState | undefined; className?: string }) {
  return state?.error ? <p role="alert" className={`${PROBLEM} ${className}`}>{state.error}</p> : null;
}

/**
 * What an action answered, at the top of its form: a refusal in red, a success in green. In a pop-up a success is not
 * repeated here: the pop-up closes and the page says it (useDialogResult).
 */
export function ActionMessages({ state, className = "" }: { state: FormState | undefined; className?: string }) {
  const hosted = useInDialog();
  useDialogResult(state);
  if (state?.error) return <p role="alert" className={`${PROBLEM} ${className}`}>{state.error}</p>;
  if (state?.notice && !hosted) return <p role="status" className={`${DONE} ${className}`}>{state.notice}</p>;
  return null;
}

/**
 * Of the answers of several actions on one panel (hold and release, write off and reverse), the one given last: the
 * panel says one thing, about what was just done, not what an earlier button answered.
 */
export function useLatestState(...states: (FormState | undefined)[]): FormState | undefined {
  const [seen, setSeen] = useState(states);
  const [latest, setLatest] = useState<FormState | undefined>(undefined);
  const changed = states.findIndex((s, i) => s !== seen[i]);
  if (changed >= 0) {
    setSeen(states);
    setLatest(states[changed]);
  }
  return changed >= 0 ? states[changed] : latest;
}
