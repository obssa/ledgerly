"use client";
import { ActionForm } from "@/components/ActionForm";
import { ActionProblem, CloseDialog } from "@/components/document/ActionDialog";
import { usePageAction } from "@/components/document/PageActions";
import type { DeliveryNote } from "@/lib/api";
import { formatDateTime } from "@/lib/dates";

/** A moment as the company's local "YYYY-MM-DDTHH:MM", what a date-and-time field holds. */
const local = (moment: string, timeZone: string) =>
  formatDateTime(moment, { calendar: "gregorian", dateFormat: "YYYY-MM-DD" }, timeZone).replace(" ", "T");

/**
 * 162: proof of delivery: who signed for the goods, when, and anything said on receipt. Recorded once the signed note
 * comes back; recorded again to correct it (the history keeps what it replaced). The time is the company's own.
 */
export function ReceiveForm({ note, timeZone }: { note: DeliveryNote; timeZone: string }) {
  const { action, state, pending } = usePageAction("receive");
  const now = local(new Date().toISOString(), timeZone);
  const left = `${note.delivered_on.slice(0, 10)}T00:00`;
  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <ActionProblem state={state} />
      <input type="hidden" name="id" value={note.id} />
      {note.received_by && <input type="hidden" name="had" value="1" />}
      <div>
        <label className="field-label" htmlFor="received-by">Received by</label>
        <input className={`field ${state?.fields?.received_by ? "!border-bad" : ""}`} id="received-by" name="received_by" maxLength={100} required
          defaultValue={note.received_by ?? ""} autoComplete="off" placeholder="The name on the signed note" />
      </div>
      <div>
        <label className="field-label" htmlFor="received-at">Received on</label>
        <input className={`field num ${state?.fields?.received_at ? "!border-bad" : ""}`} id="received-at" name="received_at" type="datetime-local" required
          defaultValue={note.received_at ? local(note.received_at, timeZone) : now} min={left} max={now} aria-describedby="received-at-help" />
        <p id="received-at-help" className="mt-1 text-[12px] text-muted">The date and time on the signed note, not before the goods left.</p>
      </div>
      <div>
        <label className="field-label" htmlFor="received-note">Note</label>
        <input className="field" id="received-note" name="received_note" maxLength={500} defaultValue={note.received_note ?? ""}
          placeholder="Two bags torn, signed by the store keeper…" />
      </div>
      <p className="text-[13px] text-muted">Attach a photo or scan of the signed note under <strong>Files</strong>.</p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Saving…" : note.received_by ? "Save the correction" : "Record the receipt"}</button>
        <CloseDialog disabled={pending} />
      </div>
    </ActionForm>
  );
}
