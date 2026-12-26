"use server";

import { ApiError, isDemoMode, ledgerly, type AssistExplained, type AssistSuggestions, type CheckFinding, type CheckValues, type ExplainQuery, type PostingPreview, type PreviewedKind, type SuggestionPart } from "@/lib/api";
import type { Named } from "@/lib/assist/match";
import { isDocumentKind, lookupNumber, type DocumentKind } from "@/lib/assist/offer";
import { BILL_MAX_BYTES, billFill, billNotes, readBill, supplierOf } from "@/lib/assist/billRead";
import type { Fill } from "@/lib/assist/handoff";
import { getCompanyDay } from "@/lib/data";
import { pdfText, PdfStatementError } from "@/lib/pdfRead";
import { getSession } from "@/lib/session";
import { mayUse } from "@/lib/purchaseAccounts";

/*
 * What the assistant asks our own server for, always as the person signed in: the API's permission and company checks
 * decide what comes back, so a role sees here exactly what its own pages show it. The panel's two lookups read only,
 * through the API's existing lists and its lookup by number. What the person typed to the assistant is not sent for a
 * name: the list comes to the browser and the name is found there (lib/assist/match.ts). A form's suggestions are
 * asked for when its customer or supplier is chosen, and read only too.
 */

/**
 * The lists a name is looked up in. `categories`: what a bill or an expense line may go to (lib/purchaseAccounts), so
 * "to accrued expenses" or "loan repayment" finds its account; income is left out, so "rent" never lands on rent income.
 */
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
    if (list === "categories") {
      const [chart, currencies] = await Promise.all([ledgerly.accounts(ctx), ledgerly.currencies(ctx)]);
      return chart.data.filter((a) => a.type !== "income" && mayUse(a, "bill", currencies.base_currency)).map((a) => ({ id: a.id, name: a.name, also: a.code }));
    }
    const accounts = (await ledgerly.accounts(ctx)).data.filter((a) => a.is_active);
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

/** The forms that ask for suggestions when their customer or supplier is chosen. */
const SUGGESTING = ["invoice", "sales_receipt", "quote", "sales_order", "bill", "purchase_order", "expense"] as const;
export type SuggestingForm = (typeof SUGGESTING)[number];
const PARTS: readonly SuggestionPart[] = ["account", "tax", "terms", "class", "location", "last"];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * What a form is likely to need for the customer or supplier just chosen, from their posted documents. Null when
 * nothing could be asked (the assistant switched off, the role may not write this form, signed out, the API away): the
 * form then simply shows no suggestions.
 */
export async function suggestionsFor(form: SuggestingForm, contactId: string): Promise<AssistSuggestions | null> {
  if (isDemoMode() || !SUGGESTING.includes(form) || !UUID.test(contactId)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return (await ledgerly.assistSuggestions({ form, contact_id: contactId }, { token, companyId })).data;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

/** A suggestion used or dismissed. Never in the way: if it cannot be kept, nothing else happens. */
export async function answerSuggestion(form: SuggestingForm, contactId: string, part: SuggestionPart, answer: "used" | "dismissed"): Promise<void> {
  if (isDemoMode() || !SUGGESTING.includes(form) || !UUID.test(contactId) || !PARTS.includes(part) || (answer !== "used" && answer !== "dismissed")) return;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return;
  try {
    await ledgerly.answerSuggestion({ form, contact_id: contactId, part, answer }, { token, companyId });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
}

/**
 * "Remember this": the account becomes the supplier's own, through the supplier's own route (its permission, its
 * checks and its history). The person pressed the button; the form they are on is not saved by it.
 */
export async function rememberSupplierAccount(supplierId: string, accountId: string): Promise<{ ok: true } | { ok: false; message: string }> {
  if (isDemoMode()) return { ok: false, message: "Not in the demo." };
  if (!UUID.test(supplierId) || !UUID.test(accountId)) return { ok: false, message: "That supplier or account could not be found." };
  const { token, companyId } = await getSession();
  if (!token || !companyId) return { ok: false, message: "Sign in again to do this." };
  try {
    await ledgerly.updateSupplier(supplierId, { default_expense_account_id: accountId }, { token, companyId });
    return { ok: true };
  } catch (error) {
    if (error instanceof ApiError) return { ok: false, message: error.status === 403 ? "Your role may not change suppliers." : error.message };
    throw error;
  }
}

/** The forms that are checked before saving. */
const CHECKED = ["invoice", "sales_receipt", "quote", "sales_order", "bill", "purchase_order", "expense", "journal", "payment_received", "payment_made"] as const;
export type CheckedForm = (typeof CHECKED)[number];

/**
 * What looks out of the ordinary in a form before it is saved. Null when nothing could be asked (the assistant switched
 * off, the role may not write this form, a value the API would not take): the form then shows nothing, and saving
 * checks everything again as always.
 */
export async function checkBeforeSaving(form: CheckedForm, values: CheckValues): Promise<CheckFinding[] | null> {
  if (isDemoMode() || !CHECKED.includes(form) || !/^\d{4}-\d{2}-\d{2}$/.test(values.date)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return (await ledgerly.assistCheck(form, values, { token, companyId })).data;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Za-z0-9._-]{1,20}$/;

/**
 * Why a profit and loss row changed: the customers, suppliers and entries behind its amount (Explain on the report).
 * Asked only when the person presses Why?; null when it cannot be asked (switched off, no reports.view, a value the
 * API would not take).
 */
export async function whyChanged(q: ExplainQuery): Promise<AssistExplained | null> {
  if (isDemoMode() || !CODE.test(q.account_code) || !ISO_DAY.test(q.from) || !ISO_DAY.test(q.to)) return null;
  if ((q.compare_from === undefined) !== (q.compare_to === undefined)) return null;
  const sent: ExplainQuery = { account_code: q.account_code, from: q.from, to: q.to };
  for (const k of ["compare_from", "compare_to"] as const) if (q[k] !== undefined) { if (!ISO_DAY.test(q[k]!)) return null; sent[k] = q[k]; }
  for (const k of ["location_id", "class_id", "project_id", "source"] as const) if (q[k]) sent[k] = q[k];
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return (await ledgerly.assistExplain(sent, { token, companyId })).data;
  } catch (error) {
    if (error instanceof ApiError) return null;
    throw error;
  }
}

const PREVIEWED: readonly PreviewedKind[] = ["invoices", "bills", "expenses", "sales-receipts"];

/**
 * What a saved draft would post if it were approved now ("What will this do to my books?"). Asked only when the person
 * presses it. `{ problem }` when the API says why it cannot be shown (already posted, void); null when it cannot be
 * asked at all (switched off, the role may not approve or post it).
 */
export async function previewPosting(kind: PreviewedKind, id: string): Promise<PostingPreview | { problem: string } | null> {
  if (isDemoMode() || !PREVIEWED.includes(kind) || !UUID.test(id)) return null;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return null;
  try {
    return (await ledgerly.postingPreview(kind, id, { token, companyId })).data;
  } catch (error) {
    if (error instanceof ApiError) return error.status === 422 ? { problem: error.message } : null;
    throw error;
  }
}

/** A notice's key, as the API writes it: its kind and what it is about. */
const INSIGHT_KEY = /^[a-z_]{2,20}(:[A-Za-z0-9._-]{1,40}){0,3}$/;

/**
 * A notice of what needs attention put aside for this person for 30 days (Put aside on the Overview). Nothing in the
 * books changes; false when it could not be kept (the notice then shows again next time).
 */
export async function putAside(key: string): Promise<boolean> {
  if (isDemoMode() || key.length > 120 || !INSIGHT_KEY.test(key)) return false;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return false;
  try {
    await ledgerly.dismissInsight(key, { token, companyId });
    return true;
  } catch (error) {
    if (error instanceof ApiError) return false;
    throw error;
  }
}

/**
 * A how-to question the guide had no good answer for (166), kept 90 days so the answer can be added. The page is sent
 * without its query, and with any record id in it made ":id", so it says where, not which record. Nothing is shown
 * back: a refusal or a failure is quiet, as the person has their answer (none) already.
 */
export async function keepQuestion(question: string, page: string): Promise<void> {
  if (isDemoMode()) return;
  const said = String(question).trim().slice(0, 200);
  if (said.length < 3) return;
  const path = String(page).split(/[?#]/)[0].replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, ":id").slice(0, 300);
  const { token, companyId } = await getSession();
  if (!token || !companyId) return;
  try {
    await ledgerly.assistQuestion({ question: said, page: /^\/(?!\/)[^\s\\]*$/.test(path) ? path : null }, { token, companyId });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
}

/**
 * The person switched on the AI built into their browser: counted once for them, so the owner can see how many use it.
 * Nothing is sent but that: not what they type, not what the model writes.
 */
export async function countOnDevice(): Promise<void> {
  if (isDemoMode()) return;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return;
  try {
    await ledgerly.assistOnDeviceOn({ token, companyId });
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
  }
}

/** What was read from a bill's PDF: what New bill fills itself with, what could not be put in, and the bill's own figures to compare. */
export type BillReading = { fill: Fill | null; notes: string[]; number: string | null; total: string | null; vat: string | null } | { error: string };

/**
 * Step 12: a supplier's bill saved as a PDF with its text, read here on our own server (lib/assist/billRead.ts) and
 * nowhere else. Nothing is saved: the file goes back to the form, which attaches it when the person saves the bill.
 * The supplier is found among those the person's role may list, through the API as always.
 */
export async function readBillFile(form: FormData): Promise<BillReading> {
  const { token, companyId } = await getSession();
  if (!isDemoMode() && (!token || !companyId)) return { error: "Sign in again to read the bill." };
  // The assistant is the first check (can.assistant: switched on, and the role may use it), as on every route of it.
  const day = await getCompanyDay();
  if (!day.assistant) return { error: "The assistant is switched off for this company." };
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the bill's PDF." };
  const head = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer());
  if (!head.includes("%PDF-")) return { error: "Only a PDF can be read for now. Type the bill in, and attach the photo under Attachments." };
  if (file.size > BILL_MAX_BYTES) return { error: "The PDF is larger than 5 MB: type the bill in, and attach it under Attachments." };
  let items;
  try {
    items = await pdfText(new Uint8Array(await file.arrayBuffer()));
  } catch (error) {
    if (!(error instanceof PdfStatementError)) throw error;
    return { error: /password/i.test(error.message) ? "The PDF is protected by a password: save a copy without it (print to PDF) and choose that." : "The PDF cannot be read: type the bill in, and attach it under Attachments." };
  }
  if (items.length === 0) return { error: "The PDF has no text in it (it is a scan or a photo), so it cannot be read yet. Type the bill in, and attach it under Attachments." };
  const read = readBill(items, day.today);
  const who = supplierOf(read, (await namesOf("suppliers")) ?? []);
  return { fill: billFill(read, who.sure), notes: billNotes(read, who), number: read.number, total: read.total, vat: read.vat };
}
