import type { Application } from "./applications";
import { invoiceBody, reverseWithholdingOf } from "./invoice";

/*
 * Editing a posted credit note (the API's EditPostedInvoice): what its page offers, and what the edit form sends.
 * Kept apart from lib/forms (which reads the API module) so the form, a client component, can use it too.
 */

/** What a credit note's page says about editing it. */
export type CreditNoteFix =
  /** Posted, this member may edit it, nothing in the way: the Edit button. */
  | { state: "edit" }
  /** Its credit is in use (applied to an invoice, or paid back): un-applied first, on its own Applied list. */
  | { state: "applied"; reason: string; unapply: boolean }
  /** Something else in the way (registered with the tax authority, brought in from the old books…), in the API's words. */
  | { state: "blocked"; reason: string }
  /** Nothing in the way but this member's role. */
  | { state: "role" };

export function creditNoteFix(doc: { status: string; can: { correct?: boolean }; correct_blocked?: string | null; applications?: Application[] }): CreditNoteFix | null {
  if (!["posted", "part_paid", "paid"].includes(doc.status)) return null;   // a draft or a void one is not corrected
  if (doc.can.correct) return { state: "edit" };
  const reason = doc.correct_blocked ?? null;
  if (doc.status !== "posted") {
    return {
      state: "applied",
      reason: reason ?? "Its credit is in use: un-apply it first, then edit it.",
      // Only a settlement that can be taken back here has an Un-apply button (a refund is reversed on its own page).
      unapply: (doc.applications ?? []).some((a) => a.can_unapply),
    };
  }
  return reason ? { state: "blocked", reason } : { state: "role" };
}

const field = (form: FormData, name: string): string => {
  const v = form.get(name);
  return typeof v === "string" ? v.trim() : "";
};

/**
 * The body of PUT /invoices/{id} for a posted credit note: its date, its printed reason, its lines, the class and
 * location when tracked, why it changed, and the version it was read at. The customer and currency go as the credit
 * note has them (the API keeps its own whatever is sent); whether the goods came back is not part of an edit. Whether
 * it gives back its part of the tax withheld on the invoice goes when the form asked (180).
 */
export function creditNoteEditBody(form: FormData): Record<string, unknown> {
  const body = invoiceBody(form);
  const version = Number(field(form, "lock_version"));
  const out: Record<string, unknown> = {
    contact_id: body.contact_id, currency: body.currency, issue_date: body.issue_date, lines: body.lines,
    reason: field(form, "reason"),
    // 180: whether it gives back its part of the invoice's tax withheld, when the form asked.
    ...reverseWithholdingOf(form),
  };
  // Its number as the form has it: the same one keeps it, another is taken with the edit (the old one stays in its history).
  for (const name of ["notes", "class_id", "location_id", "number"]) if (body[name] !== undefined) out[name] = body[name];
  if (Number.isInteger(version) && version > 0) out.lock_version = version;
  return out;
}

/** What the edit form must have before it is sent: the two reasons, each said in its own words. */
export function creditNoteEditProblem(form: FormData): { error: string; fields: Record<string, string[]> } | null {
  if (field(form, "reason").length < 3) {
    return { error: "Say what changed and why: it is kept in the history.", fields: { reason: ["Required"] } };
  }
  if (field(form, "notes").length < 3) {
    return { error: "Say why the credit was given: the reason is printed on the credit note.", fields: { notes: ["Required"] } };
  }
  return null;
}
