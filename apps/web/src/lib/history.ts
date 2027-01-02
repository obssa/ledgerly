import { sourceHref } from "./journal";
import { isKind } from "./paymentMethods";
/**
 * A document's history in words: what each audit record was, and what it changed. Amounts stay the API's decimal
 * strings; nothing here does arithmetic on money.
 */

export interface HistoryAuditRow {
  id: number | string;
  action: string;
  user_id: string | null;
  user_name?: string | null;
  actor_type?: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  created_at: string;
  /** What the record is about ("invoice", "bill", "expense"…): an expense's reference is its receipt number. */
  subject_type?: string;
  /** A payment or credit applied to this record: its own record, shown in this one's history. */
  via?: { type: "payment" | "payment_made" | "refund" | "credit_note" | "vendor_credit"; id: string };
}

export interface HistoryVersion {
  id: string;
  version: number;
  reason: string;
  edited_by: string | null;
  edited_by_name?: string | null;
  created_at: string;
  snapshot: Record<string, unknown>;
}

/** Who and when: the person's name (null for a former member), their id, and the moment (ISO, UTC). */
export interface Stamp {
  by: string | null;
  by_id: string | null;
  at: string | null;
}

export interface DocumentHistory {
  /** Who made it and when; last modified: who changed it last and when (sending it is not a change). */
  created?: Stamp;
  modified?: Stamp & { action: string; system: boolean };
  versions: HistoryVersion[];
  audit: HistoryAuditRow[];
}

/**
 * Where a payment or credit applied to a record opens. A thin wrapper over the one resolver (lib/journal sourceHref):
 * history calls a payment received plainly `payment`.
 */
export function viaHref(via: NonNullable<HistoryAuditRow["via"]>): string {
  return sourceHref({ type: via.type === "payment" ? "payment_received" : via.type, id: via.id }) ?? "";
}

/** "the payment", "the supplier credit"… for the link under a record that came from another. */
export function viaLabel(via: NonNullable<HistoryAuditRow["via"]>): string {
  return { payment: "Open the payment", payment_made: "Open the payment", refund: "Open the refund", credit_note: "Open the credit note", vendor_credit: "Open the supplier credit" }[via.type];
}

export type Change =
  | { kind: "field"; label: string; from: string; to: string }
  | { kind: "line"; change: "added" | "removed"; text: string };

const ACTIONS: Record<string, string> = {
  created: "Created as a draft",
  credit_note_created: "Credit note created",
  supplier_credit_created: "Supplier credit created",
  draft_saved: "Draft changed",
  document_renumbered: "Number changed",
  withholding_certificate_changed: "Certificate number changed",
  submitted: "Sent for approval",
  submitted_for_approval: "Sent for approval",
  approval_rejected: "Sent back from approval",
  posted: "Approved and posted",
  edited_after_posting: "Edited",
  voided: "Voided",
  invoice_emailed: "Emailed to the customer",
  invoice_shared: "Shared by WhatsApp",
  invoice_reminder_sent: "Reminder sent",
  prepared_with_assistant: "Filled in by the assistant, then saved",
  payment_allocated: "Payment applied",
  credit_applied: "Credit applied",
  credit_unapplied: "Credit taken off (supplier credit voided)",
  retention_held: "Retention held",
  retention_released: "Retention released",
  bad_debt_written_off: "Written off as a bad debt",
  bad_debt_reversed: "Bad-debt write-off reversed",
  late_interest_charged: "Late interest charged",
  tags_set: "Tags changed",
  attachment_added: "Attachment added",
  attachment_removed: "Attachment removed",
  payment_received: "Payment received",
  payment_made: "Payment made",
  payment_reversed: "Payment reversed",
  cheque_bounced: "Cheque bounced",
  refund_paid: "Refund paid",
  refund_received: "Refund received",
  journal_posted: "Posted",
  journal_reversed: "Reversed",
  journal_reviewed: "Reviewed",
  journal_requested: "Sent for approval",
  journal_approved: "Approved and posted",
  journal_rejected: "Sent back from approval",
  journal_withdrawn: "Request withdrawn",
  journal_edited: "Edited",
  money_transferred: "Transfer made",
  transfer_edited: "Edited",
  transfer_voided: "Voided",
  journal_edit_requested: "Edit sent for approval",
  sales_order_deposit_taken: "Deposit taken",   // 161
  goods_delivered: "Delivered",
  delivery_note_voided: "Delivery voided",
  delivery_note_emailed: "Delivery note emailed to the customer",
  delivery_received: "Receipt recorded",   // 162: who received the goods
  delivery_receipt_corrected: "Receipt corrected",
  goods_received: "Goods received",
  goods_receipt_voided: "Receipt voided",
  expense_claimed: "Claimed",
  expense_claim_edited: "Changed",
  quote_saved: "Saved",
  quote_revised: "Revised",
  quote_sent: "Sent to the customer",
  quote_emailed: "Emailed to the customer",
  quote_shared: "Shared by WhatsApp",
  quote_accepted: "Accepted",
  quote_accepted_online: "Accepted online by the customer",
  quote_declined: "Declined",
  quote_declined_online: "Declined online by the customer",
  quote_extended: "Expiry extended",
  quote_cancelled: "Cancelled",
  quote_expired: "Expired",
  quote_converted: "Converted",
  sales_order_saved: "Saved",
  sales_order_revised: "Revised",
  sales_order_confirmed: "Confirmed",
  sales_order_cancelled: "Cancelled",
  sales_order_closed: "Closed",
  sales_order_delivered: "Delivered",
  sales_order_converted: "Invoiced",
  purchase_order_saved: "Saved",
  purchase_order_revised: "Revised",
  purchase_order_issued: "Sent to the supplier",
  purchase_order_emailed: "Emailed to the supplier",
  purchase_order_cancelled: "Cancelled",
  purchase_order_closed: "Closed",
  purchase_order_billed: "Billed",
  purchase_order_converted: "Billed",
  landed_cost_applied: "Landed cost applied",
  opening_document_entered: "Entered as an opening balance",
  batch_invoiced: "Made in a batch",
};

/** "edited_after_posting" → "Edited"; anything unknown in plain words. */
export function actionLabel(action: string): string {
  return ACTIONS[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replace(/_/g, " ");
}

const FIELDS: Record<string, string> = {
  contact_id: "Customer or supplier",
  number: "Number",
  reference: "Bill no. (supplier's number)",
  issue_date: "Date",
  due_date: "Due date",
  currency: "Currency",
  fx_rate: "Exchange rate",
  notes: "Notes",
  salesperson_id: "Salesperson",
  // An expense edited in place: the account it was paid from (code and name) and how it was paid.
  paid_from: "Paid from",
  payment_method: "Payment method",
  total: "Total",
  // 172: an expense's or a cash sale's tax withheld; 179: its lines are compared as lines.
  withholding: "Tax withheld",
  withholding_certificate: "Withholding certificate number",
};

/** A payment or refund edited in place (147): its own fields; what it settles is compared as its lines. */
const PAYMENT_FIELDS: Record<string, string> = {
  payment_date: "Date",
  account: "Account",
  method: "Payment method",
  reference: "Reference",
  cheque_number: "Cheque number",
  amount: "Amount",
  fee: "Bank fee",
  withholding: "Tax withheld",
  withholding_certificate: "Certificate number",
  fx_rate: "Exchange rate",
  account_amount: "Amount the account moved",
};

/** A journal's fields (130): its number is the journal number, and its memo is compared too. */
const JOURNAL_FIELDS: Record<string, string> = {
  reference: "Journal no.",
  date: "Date",
  memo: "Memo",
  currency: "Currency",
  fx_rate: "Exchange rate",
};

/** A transfer's fields (148): the two accounts by code and name, each amount beside its currency. */
const TRANSFER_FIELDS: Record<string, string> = {
  date: "Date",
  from_account: "From",
  to_account: "To",
  amount: "Amount sent",
  currency: "Currency sent",
  amount_received: "Amount received",
  received_currency: "Currency received",
  fx_rate: "Exchange rate",
  fx_rate_to: "Exchange rate of the currency received",
  fee: "Fee",
  memo: "Memo",
};

/** The API stores before/after as JSON text; older rows may already be objects. */
function parse(value: unknown): Record<string, unknown> | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "object") return value as Record<string, unknown>;
  if (typeof value !== "string") return null;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const show = (v: unknown): string => (v === null || v === undefined || v === "" ? "—" : String(v));

/** "Roasting service × 3 @ 1000.00" from a stored line (an object) or the short text drafts already keep. */
function lineText(line: unknown): string {
  if (typeof line === "string") return line.replace(/(\d+)\.0+(?= @)/, "$1");
  if (!line || typeof line !== "object") return "";
  const l = line as Record<string, unknown>;
  // 179: a withholding line: "Withholding tax 3% on 2000.00: 60.00".
  if ("name" in l && "amount" in l && !("description" in l) && !("document" in l)) return `${show(l.name)}${l.base ? ` on ${show(l.base)}` : ""}: ${show(l.amount)}`;
  // What a payment settles: "INV-0007 · 300.00".
  if ("document" in l && "amount" in l && !("description" in l)) return `${show(l.document)} · ${show(l.amount)}`;
  // A journal line: "6100 Rent · Dr 450.00 · November · Abebe Traders".
  if ("account" in l && ("debit" in l || "credit" in l)) {
    const side = l.debit && l.debit !== "0.00" ? `Dr ${show(l.debit)}` : `Cr ${show(l.credit)}`;
    return [show(l.account), side, l.description, l.contact, l.class, l.project, l.location].filter((v) => v !== null && v !== undefined && v !== "").join(" · ");
  }
  const qty = String(l.quantity ?? "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");
  return `${show(l.description)} × ${qty} @ ${show(l.unit_price)}`;
}

function lineChanges(before: unknown, after: unknown): Change[] {
  const a = (Array.isArray(before) ? before : []).map(lineText);
  const b = (Array.isArray(after) ? after : []).map(lineText);
  const left = [...b];
  const removed: string[] = [];
  for (const line of a) {
    const at = left.indexOf(line);
    if (at >= 0) left.splice(at, 1);
    else removed.push(line);
  }
  return [
    ...removed.map((text) => ({ kind: "line" as const, change: "removed" as const, text })),
    ...left.map((text) => ({ kind: "line" as const, change: "added" as const, text })),
  ];
}

/**
 * 173: a state that carries the payment method's name ("Telebirr business") shows it as its method, in place of the
 * kind it works like, so moving from one mobile money method to another reads as the change it is.
 */
function named(state: Record<string, unknown>): Record<string, unknown> {
  const out = { ...state };
  if ("method_name" in state) out.method = state.method_name;
  if ("payment_method_name" in state) out.payment_method = state.payment_method_name;
  return out;
}

/** The fields and lines one change touched, between two states of the document. */
export function diffStates(before: Record<string, unknown> | null, after: Record<string, unknown> | null, subject?: string): Change[] {
  if (!before || !after) return [];
  const out: Change[] = [];
  const journal = "memo" in before || "memo" in after;
  // An expense's reference is the receipt's number, not a supplier's bill number.
  const payment = !journal && ("payment_date" in before || "payment_date" in after || "allocations" in before || "allocations" in after || subject === "payment");
  const fields = subject === "transfer" ? TRANSFER_FIELDS : journal ? JOURNAL_FIELDS : payment ? PAYMENT_FIELDS : subject === "expense" ? { ...FIELDS, reference: "Receipt number" } : FIELDS;
  // "bank_transfer" reads "bank transfer", as on the expense's page; a company's own method reads as it is named.
  const value = (key: string, v: unknown) => ((key === "payment_method" || key === "method") && isKind(v) ? v.replace(/_/g, " ") : show(v));
  const a = named(before), b = named(after);
  for (const [key, label] of Object.entries(fields)) {
    if (!(key in a) && !(key in b)) continue;
    const from = value(key, a[key]);
    const to = value(key, b[key]);
    if (from !== to) out.push({ kind: "field", label, from, to });
  }
  return [...out, ...lineChanges(before.lines ?? before.allocations, after.lines ?? after.allocations), ...lineChanges(before.withholdings, after.withholdings)];
}

/** What an audit record changed: a correction carries its own field-by-field list; a draft save, before and after. */
export function changesOf(row: HistoryAuditRow): Change[] {
  const after = parse(row.after);
  const changes = after?.changes;
  if (changes && typeof changes === "object") {
    const before: Record<string, unknown> = {};
    const next: Record<string, unknown> = {};
    for (const [key, c] of Object.entries(changes as Record<string, { old?: unknown; new?: unknown }>)) {
      before[key] = c?.old;
      next[key] = c?.new;
    }
    return diffStates(before, next, row.subject_type);
  }
  if (row.action === "transfer_edited") return diffStates(parse(row.before), after, "transfer");
  if (row.action === "draft_saved" || row.action === "document_renumbered" || row.action === "withholding_certificate_changed" || row.action === "journal_edited") return diffStates(parse(row.before), after, row.subject_type);
  return [];
}
