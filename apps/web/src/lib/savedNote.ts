/*
 * "Save and new" (1 Jan 2027): the form saves, then opens empty again for the next one, and says what it saved with a
 * link to it. What was saved travels in the address of the empty form:
 *
 *   saved   its number, as the person knows it (none for a payment);
 *   open    its id, for the link;
 *   posted  0: it could not be posted and is kept as a draft; sent: it went for approval (lib/postSaved);
 *   left    1: it is saved, but the step that follows (mark as sent, confirm, issue) was refused.
 *
 * Fixed flags and a number, never a sentence: why a posting was refused is kept apart (lib/session refusalFor), for
 * the document it was about.
 */

export type SavedKind = "invoice" | "bill" | "expense" | "sales_receipt" | "quote" | "sales_order" | "purchase_order" | "purchase_requisition"
  | "payment" | "payment_made" | "transfer";

export type SavedState = "saved" | "draft" | "sent" | "left";

export interface Saved {
  id: string;
  /** "" when it has none. */
  number: string;
  state: SavedState;
  /** Its own page. */
  href: string;
}

type Query = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The longest number a document has (the API's own rule). */
const LONGEST = 40;

const KINDS: Record<SavedKind, { path: string; name: string; step?: string }> = {
  invoice: { path: "/invoices", name: "invoice" },
  bill: { path: "/bills", name: "bill" },
  expense: { path: "/expenses", name: "expense" },
  sales_receipt: { path: "/sales-receipts", name: "cash sale" },
  quote: { path: "/quotes", name: "quote", step: "marked as sent" },
  sales_order: { path: "/sales-orders", name: "sales order", step: "confirmed" },
  purchase_order: { path: "/purchase-orders", name: "purchase order", step: "issued" },
  purchase_requisition: { path: "/purchase-requisitions", name: "requisition" },
  payment: { path: "/payments", name: "payment" },
  payment_made: { path: "/payments-made", name: "payment" },
  transfer: { path: "/banking/transfers", name: "transfer" },
};

const one = (v: string | string[] | undefined): string => (typeof v === "string" ? v : "");

/** One line, no control characters, no longer than a number is. */
function numberOf(v: string): string {
  return v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, LONGEST);
}

/** Whether the form was sent with Save and new. A draft kept to finish later opens as a draft, whatever else is said. */
export function wantsNew(form: FormData): boolean {
  return form.get("then") === "new" && form.get("intent") !== "draft";
}

/** What the document is called in a sentence: "invoice", "cash sale". */
export function savedName(kind: SavedKind): string {
  return KINDS[kind].name;
}

/**
 * Where Save and new goes: the empty form of this kind, with what was just saved. `flag` is what became of it when it
 * is not simply saved: "posted=0", "posted=sent" (lib/postSaved) or "left=1".
 */
export function nextFormHref(kind: SavedKind, saved: { id: string; number?: string | number | null }, flag: "" | "posted=0" | "posted=sent" | "left=1" = ""): string {
  const number = numberOf(String(saved.number ?? ""));
  const pairs = [number ? `saved=${encodeURIComponent(number)}` : "", `open=${encodeURIComponent(saved.id)}`, flag].filter((p) => p !== "");
  return `${KINDS[kind].path}/new?${pairs.join("&")}`;
}

/**
 * The key of the form on its page: another one after each Save and new, so the form that opens is a new one (empty,
 * with the next number) and not the one just saved, which the page would otherwise keep.
 */
export function againKey(query: Query): string {
  const id = one(query.open);
  return UUID.test(id) ? id.toLowerCase() : "new";
}

/** What the empty form was opened after, from its address; null when it was opened on its own. */
export function savedNote(kind: SavedKind, query: Query): Saved | null {
  const id = one(query.open);
  if (!UUID.test(id)) return null;
  const posted = one(query.posted);
  const state: SavedState = posted === "0" ? "draft" : posted === "sent" ? "sent" : one(query.left) === "1" && KINDS[kind].step ? "left" : "saved";
  return { id: id.toLowerCase(), number: numberOf(one(query.saved)), state, href: `${KINDS[kind].path}/${id.toLowerCase()}` };
}

/**
 * What the empty form says about it: `lead` before the link to it, `tail` after. `reason` is why its posting was
 * refused, when that is known.
 */
export function savedLine(kind: SavedKind, saved: Saved, reason: string | null = null): { lead: string; tail: string } {
  const { name, step } = KINDS[kind];
  const what = saved.number || `The ${name}`;
  const tail = `This is a new ${name}.`;
  switch (saved.state) {
    case "draft": return { lead: `${what} is saved as a draft, not posted. ${reason ?? "Open it and click Post to see why."}`, tail };
    case "sent": return { lead: `${what} is saved and sent for approval. Someone who may approve it posts it.`, tail };
    case "left": return { lead: `${what} is saved, but not ${step}. Open it to see why.`, tail };
    default: return { lead: saved.number ? `Saved ${saved.number}.` : `Saved the ${name}.`, tail };
  }
}
