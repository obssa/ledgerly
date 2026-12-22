import { listOf, REPORTS, type ListId, type ListSpec, type Understood } from "./intents";
import { periodQuery, periodWords, type Day, type Period } from "./when";

/**
 * What the assistant offers for what it understood: the address of the page to open, and the words said back beside
 * it. Plain code with one answer for the same input. It offers only what a page can really show: a list's own search
 * box where it has one, the report of one customer's or supplier's documents where the list has that, and otherwise
 * the list itself with the words said back, so nothing a person typed is dropped unseen.
 */

/** A page's address with a query added to it (the address may carry one already: /tax?kind=withholding). */
export function withQuery(href: string, query: Record<string, string> | null): string {
  if (!query || Object.keys(query).length === 0) return href;
  const [path, had] = href.split("?");
  const q = new URLSearchParams(had ?? "");
  for (const [k, v] of Object.entries(query)) q.set(k, v);
  return `${path}?${q}`;
}

export interface ReportOffer {
  href: string;
  label: string;
  may: string;
  /** The period the report opens on, in words, when one was said and the report takes it. */
  period: string | null;
  /** A period that was said and is not used: one it could not read, or one this report has no place for. */
  unread: string | null;
}

/** A report, opened for the period that was said when it takes one. Null for a page that is not one of the reports. */
export function reportOffer(u: Extract<Understood, { kind: "report" }>, day: Day): ReportOffer | null {
  const spec = REPORTS.find((r) => r.href === u.href);
  if (!spec) return null;
  const query = u.period && spec.period ? periodQuery(spec.period, u.period, day) : null;
  const words = u.period ? periodWords(spec.period ?? "range", u.period, day) : null;
  return {
    href: withQuery(spec.href, query), label: spec.label, may: spec.may,
    period: query ? words : null,
    unread: u.unread ?? (u.period && !query ? words : null),
  };
}

/** A list's page for a period, when one was said and the list takes it. */
function listFor(list: ListSpec, period: Period | null, day: Day): { href: string; period: string | null; unread: string | null } {
  const query = period && list.period ? periodQuery("range", period, day) : null;
  const words = period ? periodWords("range", period, day) : null;
  return { href: withQuery(list.href, query), period: query ? words : null, unread: period && !query ? words : null };
}

export interface FindOffer {
  list: ListSpec;
  /** The list's page, searched through its own search box when it has one and something was said to look for. */
  href: string;
  /** Whether `href` carries the words (the list has a search box): otherwise they are said back as not used. */
  searched: boolean;
  /** The words said to look for. */
  text: string;
  period: string | null;
  unread: string | null;
  /** The words may name a customer or a supplier whose documents a report lists: looked up, then `partyHref` is the way there. */
  party: "customer" | "supplier" | null;
}

/** A list, searched for what was said the way that list can be. */
export function findOffer(u: Extract<Understood, { kind: "find" }>, day: Day): FindOffer {
  const list = listOf(u.list);
  const base = listFor(list, u.period, day);
  const searched = u.text !== "" && list.search !== undefined;
  return {
    list, text: u.text, searched,
    href: searched ? withQuery(base.href, { [list.search!]: u.text }) : base.href,
    period: base.period, unread: base.unread,
    party: u.text !== "" && list.by ? list.by.party : null,
  };
}

/**
 * One customer's or supplier's documents of a list, on the report that lists them: for the period said, or for all
 * dates when none was (the report would otherwise open on this month and hide the rest). Null when the list has no such report.
 */
export function partyHref(listId: ListId, contactId: string, period: Period | null, day: Day): string | null {
  const by = listOf(listId).by;
  if (!by) return null;
  return withQuery(by.report, { contact_id: contactId, ...((period && periodQuery("range", period, day)) || { range: "all" }) });
}

/** The kind of document a list holds, as the API names it; null for a list that is not of documents with a number of their own page. */
const DOCUMENT_OF: Partial<Record<ListId, DocumentKind>> = {
  invoices: "invoice", quotes: "quote", sales_orders: "sales_order", cash_sales: "sales_receipt", credit_notes: "credit_note",
  bills: "bill", purchase_orders: "purchase_order", expenses: "expense",
};

export type DocumentKind = "invoice" | "credit_note" | "quote" | "sales_order" | "sales_receipt" | "bill" | "vendor_credit" | "purchase_order" | "expense";

/** What each kind of document is called, and the page that shows one. */
export const DOCUMENTS: Record<DocumentKind, { label: string; path: string; may: string }> = {
  invoice: { label: "Invoice", path: "/invoices", may: "invoices.view" },
  credit_note: { label: "Credit note", path: "/invoices", may: "invoices.view" },
  quote: { label: "Quote", path: "/quotes", may: "invoices.view" },
  sales_order: { label: "Sales order", path: "/sales-orders", may: "invoices.view" },
  sales_receipt: { label: "Cash sale", path: "/sales-receipts", may: "invoices.view" },
  bill: { label: "Bill", path: "/bills", may: "bills.view" },
  vendor_credit: { label: "Supplier credit", path: "/bills", may: "bills.view" },
  purchase_order: { label: "Purchase order", path: "/purchase-orders", may: "bills.view" },
  expense: { label: "Expense", path: "/expenses", may: "expenses.view" },
};

export const isDocumentKind = (v: unknown): v is DocumentKind => typeof v === "string" && Object.hasOwn(DOCUMENTS, v);

/** The page of one document. */
export const documentHref = (kind: DocumentKind, id: string): string => `${DOCUMENTS[kind].path}/${encodeURIComponent(id)}`;

/** A document number as the lookup takes it: letters, digits and / _ . - only, at most 40. Null for anything else. */
export function lookupNumber(typed: string): string | null {
  const n = typed.trim().replace(/^#+/, "");
  return /^[A-Za-z0-9][A-Za-z0-9/_.-]{0,39}$/.test(n) ? n : null;
}

export interface DocumentOffer {
  /** The number as typed. */
  number: string;
  /** What the lookup is asked: the number, among the documents of one kind or of every kind the person may open (null). Null when no lookup can find it. */
  lookup: { number: string; kind: DocumentKind | null } | null;
  /** With no lookup for the list named (payments, journal entries, customers…): the list's own page, searched when it has a search box. */
  instead: { href: string; label: string; searched: boolean } | null;
}

/** A document asked for by its number: what the lookup is asked, or the list to look in when no lookup can find it. */
export function documentOffer(u: Extract<Understood, { kind: "document" }>): DocumentOffer {
  const list = u.list ? listOf(u.list) : null;
  const kind = u.list ? DOCUMENT_OF[u.list] ?? null : null;
  const number = lookupNumber(u.number);
  if (number && (!list || kind)) return { number: u.number, lookup: { number, kind }, instead: null };
  if (!list) return { number: u.number, lookup: null, instead: null };
  const searched = list.search !== undefined;
  return { number: u.number, lookup: null, instead: { href: searched ? withQuery(list.href, { [list.search!]: u.number }) : list.href, label: list.label, searched } };
}
