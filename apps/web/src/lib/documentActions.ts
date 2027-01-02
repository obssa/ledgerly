import { parse, toString } from "./decimal";

/*
 * What can be done with a document now, worked out once: the page's header (its main button and its menus) and the
 * pop-ups behind them read the same answer, so a menu never offers what its pop-up would not show. The API checks
 * every one of them again when it is used.
 */

// ---------- the menus of a document's page ----------

export type MenuItem =
  /** A page to go to, or a file (`newTab` for one that opens beside the page, `download` for one that is saved). */
  | { kind: "link"; label: string; href: string; newTab?: boolean; download?: boolean }
  /** A pop-up on the page, by its name (components/document/ActionDialog). `danger` for what cannot be taken back lightly. */
  | { kind: "action"; label: string; name: string; danger?: boolean }
  /** Prints the page; `title` is what the paper and the saved file are called. */
  | { kind: "print"; label: string; title?: string }
  /** A line of explanation where an item would be (why Void is not offered). */
  | { kind: "note"; text: string };

export type MenuGroup = { label: string; items: MenuItem[] };

type Maybe<T> = T | false | null | undefined;

/** A menu with the items that apply (the rest are given as false or null); null when none does, so no empty menu is drawn. */
export function menu(label: string, ...items: Maybe<MenuItem>[]): MenuGroup | null {
  const shown = items.filter((i): i is MenuItem => Boolean(i));
  // A menu of nothing but explanations has nothing to choose.
  return shown.some((i) => i.kind !== "note") ? { label, items: shown } : null;
}

/** The menus that have something in them, in the order given. */
export function menus(...groups: Maybe<MenuGroup>[]): MenuGroup[] {
  return groups.filter((g): g is MenuGroup => Boolean(g));
}

// ---------- a pop-up opened from the address ----------

/** The name in the address that opens a pop-up as the page loads: `?do=send`. Small letters, digits and dashes only. */
export function actionInAddress(search: string): string | null {
  const name = new URLSearchParams(search).get("do");
  return name && /^[a-z0-9-]{1,40}$/.test(name) ? name : null;
}

/** The address without `do`, so a reload does not open the pop-up again. Everything else it carries stays. */
export function withoutAction(href: string): string {
  const url = new URL(href, "http://local");
  url.searchParams.delete("do");
  return `${url.pathname}${url.search}${url.hash}`;
}

// ---------- approve, send for approval, reject, void ----------

export type WorkflowDoc = {
  type: string;
  status: string;
  can: { approve: boolean; edit: boolean; void: boolean };
  einvoice_submissions?: { status: string }[] | null;
};

export type Workflow = {
  /** A bill or a supplier credit: both go through the bill routes. */
  bill: boolean;
  /** "invoice", "credit note", "bill", "supplier credit". */
  noun: string;
  /** Draft or awaiting approval, and this member may post it. */
  approve: boolean;
  /** A draft of someone who may not post it: sent to whoever approves. */
  submit: boolean;
  /** Awaiting approval, and this member approves: sent back to draft with a reason. */
  reject: boolean;
  /** Voided with a reason: a draft as it is, a posted one by reversing its entry. */
  void: boolean;
  /** A draft: nothing was posted, so voiding reverses nothing. */
  draft: boolean;
  /** Posted and registered with the tax authority: corrected with a credit note, never voided. */
  registered: boolean;
};

const NOUNS: Record<string, string> = { invoice: "invoice", credit_note: "credit note", bill: "bill", vendor_credit: "supplier credit" };

export function workflowOf(doc: WorkflowDoc): Workflow {
  const bill = doc.type === "bill" || doc.type === "vendor_credit";
  const draft = doc.status === "draft";
  const posted = doc.status === "posted";
  const open = draft || doc.status === "awaiting_approval";
  // A registered e-invoice is corrected with a credit note, not voided (the tax authority's rule; the API refuses too).
  const registered = doc.einvoice_submissions?.some((s) => s.status === "cleared" || s.status === "submitted") ?? false;
  // A draft is voided as it is; a posted document has its entry reversed. A supplier credit too, even once applied (it
  // comes off the bills it settled). A credit note is never voided here, and nothing awaiting approval is (reject it first).
  const voidable = doc.type !== "credit_note" && (draft || (posted && (doc.type === "vendor_credit" || !registered)));
  return {
    bill,
    noun: NOUNS[doc.type] ?? "document",
    approve: open && doc.can.approve,
    submit: draft && doc.can.edit && !doc.can.approve,
    reject: (doc.type === "invoice" || doc.type === "bill") && doc.status === "awaiting_approval" && doc.can.approve,
    void: voidable && doc.can.void,
    draft,
    registered: posted && registered,
  };
}

// ---------- the summary beside a document ----------

export type SummaryDoc = {
  type: string;
  status: string;
  total: string;
  amount_due: string;
  /** 180: the tax withheld on an invoice, a bill or a credit of one: never due, so never "paid" either. */
  withholding?: string | null;
  applications?: { kind: string }[] | null;
};

export type Summary = {
  /** What is still owed (or, for a credit, still to use), and what that is called. */
  open: { label: string; amount: string };
  /** The rows under it: the total, and what has come off it (paid, held back, written off). */
  rows: { label: string; amount: string }[];
  /** Nothing is owed on it: not posted yet, void, or (a payment, a refund) reversed. */
  idle: "draft" | "void" | "reversed" | null;
  /** What it comes to, shown while it is idle; the first row's amount when not given (an invoice's Total). */
  total?: string;
};

const amountOf = (value: string | null | undefined): bigint => {
  try {
    return parse((value ?? "0").replace(/,/g, "") || "0");
  } catch {
    return 0n;
  }
};

/**
 * The few figures a person looks for first: the total, what has been paid, what is left. "Paid" is everything that
 * took the balance down except what was written off or is held back (payments, a deposit, credits used): it is called
 * "Paid or credited" once a credit is among them. A write-off, and retention the customer holds until the work is
 * complete, are each on a line of their own, never shown as paid. So is the tax withheld on the document itself (180):
 * what is due started at the total less it.
 */
export function summaryOf(doc: SummaryDoc, apart: { writtenOff?: string | null; retained?: string | null } = {}): Summary {
  const credit = doc.type === "credit_note" || doc.type === "vendor_credit";
  const idle = doc.status === "void" ? "void" : doc.status === "draft" || doc.status === "awaiting_approval" ? "draft" : null;
  const total = amountOf(doc.total);
  const open = idle ? 0n : amountOf(doc.amount_due);
  const off = idle || credit ? 0n : amountOf(apart.writtenOff);
  const held = idle || credit ? 0n : amountOf(apart.retained);
  // An expense and a cash sale are paid on the spot, and their pages say what was withheld themselves.
  const kept = idle || !["invoice", "bill", "credit_note", "vendor_credit"].includes(doc.type) ? 0n : amountOf(doc.withholding);
  const settled = total - kept - open - off - held;
  const used = settled > 0n ? settled : 0n;
  const credited = (doc.applications ?? []).some((a) => a.kind === "credit_application" || a.kind === "item_application");

  const rows = [{ label: credit ? "Credit total" : "Total", amount: toString(total) }];
  if (!idle) {
    rows.push({ label: credit ? "Used or paid back" : credited ? "Paid or credited" : "Paid", amount: toString(used) });
    if (kept > 0n) rows.push({ label: credit ? "Tax withheld given back" : "Tax withheld", amount: toString(kept) });
    if (held > 0n) rows.push({ label: "Retention held", amount: toString(held) });
    if (off > 0n) rows.push({ label: "Written off", amount: toString(off) });
  }
  return { open: { label: credit ? "Remaining credit" : "Balance due", amount: toString(open) }, rows, idle };
}
