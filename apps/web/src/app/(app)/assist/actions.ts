"use server";

import { ApiError, isDemoMode, ledgerly } from "@/lib/api";
import type { Named } from "@/lib/assist/match";
import { isDocumentKind, lookupNumber, type DocumentKind } from "@/lib/assist/offer";
import { getSession } from "@/lib/session";

/*
 * What the assistant's panel asks our own server for. Both read only, through the API's existing lists and its
 * lookup by number, as the person signed in: the API's permission and company checks decide what comes back, so a
 * role sees here exactly what its own pages show it. What the person typed to the assistant is not sent for a name:
 * the list comes to the browser and the name is found there (lib/assist/match.ts).
 */

/** The lists a name is looked up in. `categories`: the expense accounts, for what a bill or an expense was spent on. */
export type NameList = "customers" | "suppliers" | "items" | "accounts" | "categories";

const LISTS: readonly NameList[] = ["customers", "suppliers", "items", "accounts", "categories"];

/**
 * The names in one of the company's lists, with what else each is known by (a tax number, a product's code, an
 * account's code). Null when the person's role may not read the list, or nobody is signed in: the form is then
 * opened without the name.
 */
export async function namesOf(list: NameList): Promise<Named[] | null> {
  if (isDemoMode() || !LISTS.includes(list)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  const ctx = { token, companyId };
  try {
    if (list === "customers") return (await ledgerly.customers({}, ctx)).data.map((c) => ({ id: c.id, name: c.name, also: c.tax_id || null }));
    if (list === "suppliers") return (await ledgerly.suppliers({}, ctx)).data.map((s) => ({ id: s.id, name: s.name, also: s.tax_id || null }));
    if (list === "items") return (await ledgerly.items({}, ctx)).data.map((i) => ({ id: i.id, name: i.name, also: i.sku || null }));
    const accounts = (await ledgerly.accounts(ctx)).data.filter((a) => a.is_active && (list === "accounts" || a.type === "expense"));
    return accounts.map((a) => ({ id: a.id, name: a.name, also: a.code }));
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

export interface FoundDocument { id: string; kind: DocumentKind; number: string; reference: string | null; date: string | null; status: string; contact: string | null }

/** `refused`: the role may not open that kind of document. `off`: nothing could be asked (signed out, the assistant switched off, the API away). */
export type DocumentsFound = { state: "found"; documents: FoundDocument[]; more: boolean } | { state: "refused" } | { state: "off" };

/** The documents that carry a number, of one kind or of every kind the person may open. */
export async function documentsNumbered(number: string, kind: string | null): Promise<DocumentsFound> {
  const asked = typeof number === "string" ? lookupNumber(number) : null;
  if (isDemoMode() || !asked || (kind !== null && !isDocumentKind(kind))) return { state: "off" };
  const { token, companyId } = await getSession();
  if (!token || !companyId) return { state: "off" };
  try {
    const found = await ledgerly.assistDocuments({ number: asked, ...(kind ? { type: kind } : {}) }, { token, companyId });
    const documents = found.data.flatMap((d): FoundDocument[] => (isDocumentKind(d.type)
      ? [{ id: d.id, kind: d.type, number: d.number, reference: d.reference, date: d.issue_date, status: d.status, contact: d.contact }] : []));
    return { state: "found", documents, more: found.more === true };
  } catch (error) {
    if (error instanceof ApiError) return error.status === 403 && kind !== null && !/switched off/i.test(error.message) ? { state: "refused" } : { state: "off" };
    throw error;
  }
}
