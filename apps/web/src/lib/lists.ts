import type { PickedRange } from "./periodParams";

/**
 * The everyday lists (invoices, bills, payments ...) by period: every date preset, All dates
 * by default so nothing disappears, and pages of 50 that keep the period as they go (the API's cursor).
 */
import type { ListQuery } from "./api";
import { CURRENCIES } from "./decimal";
export type { ListQuery };

/** A page of a list: its rows, and where the pages before and after it start. */
export type Paged<T> = T[] & { next: string | null; prev: string | null };

export function paged<T>(r: { data: T[]; next_cursor?: string | null; prev_cursor?: string | null }): Paged<T> {
  return Object.assign([...r.data], { next: r.next_cursor ?? null, prev: r.prev_cursor ?? null });
}

export const emptyPage = <T>(rows: T[] = []): Paged<T> => Object.assign([...rows], { next: null, prev: null });

type Query = Record<string, string | string[] | undefined>;

/**
 * What a list's search box asks for (?search=, step 13): the text typed, trimmed, at most 60 characters (the API's
 * limit); "" when nothing is. It is only text: the API escapes it, so % and _ find themselves.
 */
export function listSearch(q: Query): string {
  return typeof q.search === "string" ? q.search.trim().slice(0, 60).trim() : "";
}

/** The API query for a list: the period's ends (none for an open end), the page's cursor when it is one, and the search when there is one. */
export function listQuery(q: Query, picked: PickedRange): ListQuery {
  const cursor = typeof q.cursor === "string" && /^[A-Za-z0-9_=-]{1,1000}$/.test(q.cursor) ? q.cursor : undefined;
  const search = listSearch(q);
  return { from: picked.from ?? undefined, to: picked.to ?? undefined, ...(cursor ? { cursor } : {}), ...(search ? { search } : {}) };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A list narrowed to one customer's or supplier's documents, in one currency, open only (their page's See them). */
export interface ContactFilter {
  /** For the API: contact_id, currency and open ("1"), each only when asked. */
  api: Pick<ListQuery, "contact_id" | "currency" | "open">;
  /** For the list's own links and period form: the same choices under the address's keys. */
  keep: Record<string, string | undefined>;
  /** Something is asked: the list says what, with Show all. */
  active: boolean;
}

/**
 * What a list's address asks of it (?customer= or ?supplier=, ?currency=, and ?open=1 where the list has `open`), each
 * checked: an id that is not one, or a currency the app does not know as written (the API's list), is not sent, so the
 * list shows as if it had not been asked rather than an error (the API checks again, and finds only the company's own).
 */
export function contactFilter(q: Query, key: "customer" | "supplier", { open: opens = true }: { open?: boolean } = {}): ContactFilter {
  const asked = q[key];
  const contact = typeof asked === "string" && UUID.test(asked) ? asked : undefined;
  const code = typeof q.currency === "string" ? q.currency : "";
  const currency = (CURRENCIES as readonly string[]).includes(code) ? code : undefined;
  const open = opens && q.open === "1" ? "1" : undefined;
  return {
    api: { ...(contact ? { contact_id: contact } : {}), ...(currency ? { currency } : {}), ...(open ? { open } : {}) },
    keep: { [key]: contact, currency, open },
    active: Boolean(contact || currency || open),
  };
}

/** "Open invoices of Hamburg Kaffee Import GmbH in USD": what a narrowed list shows. `name`: the customer's or supplier's. */
export function filterText(f: ContactFilter, plural: string, name: string): string {
  const text = `${f.api.open ? `open ${plural}` : plural}${f.api.contact_id ? ` of ${name}` : ""}${f.api.currency ? ` in ${f.api.currency}` : ""}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}
