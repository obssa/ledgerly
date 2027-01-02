"use server";

import { ledgerly, type NumberCheck, type TheirNumberCheck } from "@/lib/api";
import { getSession } from "@/lib/session";

/*
 * What a number field asks while it is typed in (components/entry/NumberField.tsx). Both only read, and both only say
 * sooner what saving would: the API checks again when the document is saved. Null when it could not be asked.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const OURS = ["invoice", "credit_note", "sales_receipt", "quote", "sales_order", "bill", "vendor_credit", "purchase_order", "expense", "purchase_requisition"];
const THEIRS = ["expense", "sales_receipt", "vendor_credit"];

/**
 * The number a document of this kind dated `date` would take (it carries the document's month and year, so it moves
 * with the date), and, with `number`, whether that one is free. `except` is the document being changed.
 */
export async function checkDocumentNumber(type: string, date: string | null, number: string, except?: string): Promise<NumberCheck | null> {
  const { token, companyId } = await getSession();
  const typed = number.trim();
  if (!token || !companyId || !OURS.includes(type) || typed.length > 40 || (date !== null && !DAY.test(date)) || (except && !UUID.test(except))) return null;
  try {
    return await ledgerly.checkDocumentNumber({ type, ...(date ? { date } : {}), ...(typed ? { number: typed } : {}), ...(except ? { except } : {}) }, { token, companyId });
  } catch {
    return null;
  }
}

/**
 * Whether the other party's own number (the receipt of an expense, the slip of a cash sale, a supplier's credit note)
 * is already on another document of theirs. A warning: two suppliers may use the same number, so saving goes ahead.
 */
export async function checkTheirNumber(type: string, contactId: string, reference: string, except?: string): Promise<TheirNumberCheck | null> {
  const { token, companyId } = await getSession();
  const typed = reference.trim();
  if (!token || !companyId || !THEIRS.includes(type) || !UUID.test(contactId) || typed === "" || typed.length > 60 || (except && !UUID.test(except))) return null;
  try {
    return await ledgerly.checkTheirNumber({ type, contact_id: contactId, reference: typed, ...(except ? { except } : {}) }, { token, companyId });
  } catch {
    return null;
  }
}
