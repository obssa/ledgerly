/**
 * The company switcher's memory of a switch that was just asked for, so the shell can say "Now working in …" once
 * the new company is on the page. Kept in the tab (sessionStorage): no cookie, nothing sent to the server.
 */

const KEY = "evenbooks.switching-company";
/** A switch that has not landed within this time is forgotten, so a failed one never announces itself later. */
const FRESH_MS = 60_000;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/**
 * Up to two letters for a company's badge: the first letter or digit of its first and last words. Marks around a
 * word are passed over ("East Capital -TEST#2" is ET, not E-).
 */
export function companyInitials(name: string): string {
  const parts = name.split(/\s+/).map((w) => w.replace(/^[^\p{L}\p{N}]+/u, "")).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Called as the switch is sent. */
export function markSwitching(store: Store, companyId: string, now: number = Date.now()): void {
  try {
    store.setItem(KEY, JSON.stringify({ id: companyId, at: now }));
  } catch {
    // Storage is off (private window, full): the switch still works, only the notice is lost.
  }
}

/**
 * True once, when the company now on the page is the one a switch was just asked for. The mark is cleared when it
 * is answered or stale; a mark for another company is left for its own page.
 */
export function takeSwitched(store: Store, companyId: string, now: number = Date.now()): boolean {
  try {
    const raw = store.getItem(KEY);
    if (!raw) return false;
    const mark = JSON.parse(raw) as { id?: unknown; at?: unknown };
    const fresh = typeof mark.at === "number" && now - mark.at >= 0 && now - mark.at <= FRESH_MS;
    if (!fresh) {
      store.removeItem(KEY);
      return false;
    }
    if (mark.id !== companyId) return false;
    store.removeItem(KEY);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether a request came from this site's own pages: its Origin names the host it was sent to. A switch asked from
 * anywhere else (a link on another site posting a form here) is refused.
 */
export function fromThisSite(headers: Pick<Headers, "get">): boolean {
  const origin = headers.get("origin");
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
