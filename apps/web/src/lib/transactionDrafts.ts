import type { DraftKind, PostedDraft } from "./api";
import { pickTab, type PageTab } from "./tabs";

/**
 * Save as draft for journals, deposits, payments received, payments of bills, refunds and transfers (138, E2). A draft
 * keeps the body the form's post action sends (its payload); these say where each kind's drafts are listed, where a
 * draft opens again, and where its document is once posted.
 */

/** What each kind is called in a list of drafts. */
export const DRAFT_KIND_LABEL: Record<DraftKind, string> = {
  journal: "Journal entry",
  deposit: "Bank deposit",
  receive_payment: "Payment received",
  pay_bills: "Payment of bills",
  refund: "Refund",
  transfer: "Transfer",
};

/** The Drafts tab of each kind's list (a transfer has no list: its drafts are under its form, in Banking's Transfer tab). */
export function draftsHref(kind: DraftKind): string {
  return {
    journal: "/journal?tab=drafts",
    deposit: "/banking/deposits?tab=drafts",
    receive_payment: "/payments?tab=drafts",
    pay_bills: "/payments-made?tab=drafts",
    refund: "/refunds?tab=drafts",
    transfer: "/banking?tab=transfer",
  }[kind];
}

/** A list's two tabs: what is posted (the list as it always was, first) and its Drafts, with how many there are. */
export function draftTabs(query: Record<string, string | string[] | undefined>, label: string, count: number) {
  const tabs: PageTab<"list" | "drafts">[] = [{ key: "list", label }, { key: "drafts", label: "Drafts", count }];
  return { tabs, tab: pickTab(tabs, query.tab) };
}

/** Where Save draft goes: the kind's drafts, saying it was saved. */
export function savedDraftHref(kind: DraftKind): string {
  return `${draftsHref(kind)}&saved=draft`;
}

/** A string field of a payload, or undefined. */
export function field(payload: Record<string, unknown> | null | undefined, name: string): string | undefined {
  const v = payload?.[name];
  return typeof v === "string" ? v : typeof v === "number" ? String(v) : undefined;
}

/** A list field of a payload (lines, allocations), as objects. */
export function rows(payload: Record<string, unknown> | null | undefined, name: string): Record<string, unknown>[] {
  const v = payload?.[name];
  return Array.isArray(v) ? v.filter((r): r is Record<string, unknown> => typeof r === "object" && r !== null && !Array.isArray(r)) : [];
}

/**
 * The form a draft opens in, with ?draft= so it is filled in with what was saved. A payment opens for its customer or
 * supplier; a refund on the credit or payment it refunds, which carries the refund form.
 */
export function reopenHref(draft: { id: string; kind: DraftKind; payload: Record<string, unknown> }): string {
  const q = (extra: Record<string, string | undefined> = {}) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(extra)) if (v) params.set(k, v);
    params.set("draft", draft.id);
    return params.toString();
  };
  const p = draft.payload;
  switch (draft.kind) {
    case "journal": return `/journal/new?${q()}`;
    case "deposit": return `/banking/deposits/new?${q()}`;
    case "receive_payment": return `/payments/new?${q({ customer: field(p, "contact_id") })}`;
    case "pay_bills": return `/payments-made/new?${q({ supplier: field(p, "contact_id") })}`;
    case "transfer": return `/banking?${q({ tab: "transfer" })}`;
    case "refund": {
      const customer = field(p, "side") !== "supplier";
      const credit = field(p, "credit_id");
      const payment = field(p, "payment_id");
      if (credit) return `/${customer ? "invoices" : "bills"}/${encodeURIComponent(credit)}?${q()}`;
      if (payment) return `/${customer ? "payments" : "payments-made"}/${encodeURIComponent(payment)}?${q()}`;
      return draftsHref("refund");
    }
  }
}

/** Where a posted draft's document is: what the form itself opens after posting. */
export function postedHref(posted: PostedDraft): string {
  const id = encodeURIComponent(posted.document.id ?? "");
  switch (posted.kind) {
    case "journal": return posted.document.request ? `/journal/requests/${encodeURIComponent(posted.document.request.id)}` : `/journal/${id}`;
    case "deposit": return `/banking/deposits/${id}`;
    case "receive_payment": return `/payments/${id}`;
    case "pay_bills": {
      // As Pay bills does: a fixed flag, never text in the URL, and the payment page shows the cash-limit warning.
      const warnings = Array.isArray(posted.document.warnings) ? posted.document.warnings as { type?: unknown }[] : [];
      return `/payments-made/${id}${warnings.some((w) => w?.type === "cash_limit") ? "?cash=over" : ""}`;
    }
    case "refund": return `/refunds/${id}`;
    case "transfer": return `/journal/${id}`;
  }
}
