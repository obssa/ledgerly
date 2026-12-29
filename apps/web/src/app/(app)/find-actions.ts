"use server";

import { ApiError, isDemoMode, ledgerly } from "@/lib/api";
import { getDatePrefs } from "@/lib/data";
import { formatDate } from "@/lib/dates";
import { foundRows, numberToFind, type FoundRow } from "@/lib/findByNumber";
import { getSession } from "@/lib/session";

/**
 * Ctrl+K's find by number (step 13), asked as the person signed in: the API's permission and company checks decide
 * what comes back, so a role is shown only the kinds its own lists show it, and a role that may not see bills finds no
 * bill. Only the number is sent, and only when it is one (lib/findByNumber). Read only; it does not need the
 * assistant. Nothing found, signed out, the demo, or the API away: no rows, and the palette's pages still work.
 */
export async function findByNumber(typed: string): Promise<{ rows: FoundRow[]; more: boolean }> {
  const none = { rows: [], more: false };
  const number = typeof typed === "string" ? numberToFind(typed) : null;
  if (isDemoMode() || number === null) return none;
  const { token, companyId } = await getSession();
  if (!token || !companyId) return none;
  try {
    const [found, prefs] = await Promise.all([ledgerly.searchDocuments({ number }, { token, companyId }), getDatePrefs()]);
    return { rows: foundRows(found.data, (iso) => formatDate(iso, prefs, "")), more: found.more === true };
  } catch (error) {
    if (error instanceof ApiError) return none;
    throw error;
  }
}
