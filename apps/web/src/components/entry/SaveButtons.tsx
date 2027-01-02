"use client";

import { useRef } from "react";

/**
 * The buttons that save an entry form, the same on every one (1 Jan 2027), inside its save bar (EntryBar):
 *
 *   Save draft       keeps it unposted, to finish later (intent=draft);
 *   Save and new     saves it, then opens an empty form of the same kind, which says what was saved;
 *   Save and close   saves it, then opens what was saved. The main button: Ctrl+Enter presses it.
 *
 * What "saves it" means is the form's own: an invoice is posted (or sent for approval), a quote marked as sent, a
 * payment recorded. Both saving buttons send that as `intent`, so the form's action reads it as it always did, and
 * `then` (new or close) says where to go afterwards. Where saving is more than posting, `says` puts it in words beside
 * the buttons, since the buttons no longer do.
 *
 * A form about one other document (a credit note, a refund) has no Save and new: there is no empty one to open. The
 * edit of a posted document has Save and close alone.
 *
 * The tours point at the main button by its mark, button[data-entry-main], the same on every form.
 */
export function SaveButtons({ intent, pending, disabled = false, blocked = false, draft = "checked", andNew = true, says, saving = "Saving…" }: {
  /** What saving means on this form, sent as `intent` by both saving buttons: approve, submit, post, send, accept, correct. */
  intent: string;
  pending: boolean;
  /** Nothing can be saved as the form stands, a draft neither. */
  disabled?: boolean;
  /** It cannot be saved as it stands, but it can be kept as a draft. */
  blocked?: boolean;
  /** Save draft: "checked" with the form's own checks, "free" without them (kept half filled), false for none. */
  draft?: "checked" | "free" | false;
  /** Save and new. */
  andNew?: boolean;
  /** What saving does here, when it is more than posting: "Saving sends it for approval." */
  says?: string;
  /** The main button while the save is on its way. */
  saving?: string;
}) {
  const then = useRef<HTMLInputElement>(null);
  // Where to go after the save, set as its button is pressed (in the handler: a ref is not read while drawing).
  const close = () => { if (then.current) then.current.value = "close"; };
  const again = () => { if (then.current) then.current.value = "new"; };
  const off = pending || disabled;
  return (
    <>
      {says && <p className="text-[12.5px] text-muted" data-save-says="">{says}</p>}
      {/* Set by the button pressed, just before the form is sent. Left alone, the save closes, as the main button does. */}
      <input ref={then} type="hidden" name="then" defaultValue="close" />
      {draft && (
        <button type="submit" name="intent" value="draft" formNoValidate={draft === "free"} className="btn" disabled={off} onClick={close}
          title="Keeps it to finish later. Nothing is in the books until it is saved in full.">Save draft</button>
      )}
      {andNew && (
        <button type="submit" name="intent" value={intent} data-save-new="" className="btn" disabled={off || blocked} onClick={again}
          title="Saves it, then opens an empty form for the next one.">Save and new</button>
      )}
      <button type="submit" name="intent" value={intent} data-entry-main="" className="btn btn-primary min-w-[9.5rem] justify-center" disabled={off || blocked} onClick={close}
        title="Saves it, then opens what was saved. Ctrl+Enter does the same.">{pending ? saving : "Save and close"}</button>
    </>
  );
}
