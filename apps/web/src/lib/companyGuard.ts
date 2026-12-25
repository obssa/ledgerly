/**
 * One company open in a browser at a time (25 Dec 2026). Every tab of the browser shares one company (the session's
 * company cookie), so a tab still showing the company before a switch elsewhere must stop, not save into the company
 * the browser has moved to. Two signals, so either one is enough:
 *
 * - The tab says which company it shows on every request it makes to this site (COMPANY_HEADER). The proxy compares it
 *   with the browser's company and refuses a request from a tab left behind (409, CompanyChanged) before anything runs;
 *   every answer says which company the browser is in now (NOW_HEADER).
 * - Each page writes the company it opened with to the browser's storage (OPEN_KEY); other tabs and the installed app
 *   window hear of it at once (the storage event) and check again when they are looked at.
 *
 * Nothing here is secret: a company's id travels only between the browser and this site, as the cookie does.
 */

export const COMPANY_HEADER = "x-evenbooks-company";
export const NOW_HEADER = "x-evenbooks-company-now";
export const OPEN_KEY = "evenbooks.company";
export const CHANGED = "CompanyChanged";

/** True when a tab showing `shown` sent a request while the browser is working in another company. */
export function leftBehind(shown: string | null | undefined, now: string | null | undefined): boolean {
  return Boolean(shown && now && shown !== now);
}

export interface OpenCompany {
  id: string;
  name: string;
}

/** What a page wrote when it opened, read as strictly as it was written; null for anything else. */
export function readOpen(raw: string | null): OpenCompany | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { id?: unknown; name?: unknown };
    return typeof v.id === "string" && v.id.length > 0 && v.id.length <= 64 && typeof v.name === "string" && v.name.length <= 200
      ? { id: v.id, name: v.name }
      : null;
  } catch {
    return null;
  }
}

export function writeOpen(company: OpenCompany, now = Date.now()): string {
  return JSON.stringify({ id: company.id, name: company.name, at: now });
}

/** Whether a request goes to this site (the only requests that carry the tab's company). */
export function toThisSite(input: RequestInfo | URL, origin: string): boolean {
  try {
    const url = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input);
    return new URL(url, origin).origin === origin;
  } catch {
    return false;
  }
}
