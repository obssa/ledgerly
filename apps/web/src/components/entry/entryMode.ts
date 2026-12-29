import { useLayoutEffect, useSyncExternalStore } from "react";
import { MARKS_READY } from "@/lib/htmlMarks";

/*
 * Whether an entry page is on the screen, said on <html> by the page itself (27 Dec 2026).
 *
 * The router keeps the last pages a person left in the document, hidden, to come back to them at once (Next's
 * cacheComponents keeps up to three per level in a hidden React <Activity>). A rule that looked for an entry page's
 * marker anywhere in the document (html:has([data-entry-page])) therefore still found the form just closed: the side
 * menu stayed hidden on the list it went back to, and came back only when two more pages had pushed the form out.
 *
 * So the page that is shown marks <html> instead: React runs its layout effect when it is shown and cleans it up the
 * moment it is hidden, so a page left behind no longer counts. app/globals.css reads:
 *   data-entry-page  an entry page (its save bar, or its loading screen) is on the screen: the menus go;
 *   data-entry-bar   it has the save bar fixed to the foot of the window: the page keeps room for it;
 *   data-marks-ready set once the app runs (lib/htmlMarks.ts); until then (the first paint of a page loaded directly)
 *                    the marker in the page itself decides, as before, so the menus never show and then go.
 */

/** One entry page on the screen: whether it has the save bar, and where its Close goes (false: nowhere). */
interface Mark { bar: boolean; close?: string | false }

const marks = new Map<number, Mark>();
const listeners = new Set<() => void>();
let next = 0;
/** Where the shown entry page closes to: null with none on the screen, "" for the page above, false for no Close. */
let shown: string | false | null = null;

function sync() {
  const root = document.documentElement;
  const all = [...marks.values()];
  root.setAttribute(MARKS_READY, "");
  root.toggleAttribute("data-entry-page", all.length > 0);
  root.toggleAttribute("data-entry-bar", all.some((m) => m.bar));
  if (all.length > 0) noteEntry();
  // The latest that says where it goes (the save bar; the loading screen before it does not know).
  const told = all.filter((m) => m.close !== undefined).pop();
  const now = all.length === 0 ? null : told ? told.close ?? "" : "";
  if (now !== shown) {
    shown = now;
    for (const l of listeners) l();
  }
}

/** Marks <html> while the calling entry page is on the screen (and not while the router keeps it hidden). */
export function useEntryMark(bar: boolean, close?: string | false): void {
  useLayoutEffect(() => {
    const id = ++next;
    marks.set(id, { bar, close });
    sync();
    return () => {
      marks.delete(id);
      sync();
    };
  }, [bar, close]);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Where the entry page on the screen closes to: null when none is shown, "" for the page above, false for none. */
export function useEntryClose(): string | false | null {
  return useSyncExternalStore(subscribe, () => shown, () => null);
}

/*
 * Close in the title bar (29 Dec 2026). From a tablet up an entry page's Close sits at the right of its title bar
 * (EntryShell's EntryClose in PageTitle), and the one at the end of the header bar steps aside. The Close drawn in
 * the title of the page on the screen says so on <html> (data-title-close), from a layout effect, as the entry mark
 * does: the titles of pages the router keeps hidden have their effects cleaned up, so they do not count, and an entry
 * page with no title keeps Close in the header bar.
 */
let titleCloses = 0;

/** Marks <html> while the calling Close is drawn in the title bar of the page on the screen. */
export function useTitleCloseMark(): void {
  useLayoutEffect(() => {
    titleCloses++;
    document.documentElement.setAttribute("data-title-close", "");
    return () => {
      titleCloses--;
      if (titleCloses === 0) document.documentElement.removeAttribute("data-title-close");
    };
  }, []);
}

/*
 * The trail: the pages this tab went through, the latest last, each path once, and whether each is an entry page.
 * Arriving on a page already in it goes back to that point (a form closed returns to the list it was opened from, and
 * the form leaves the trail). Arriving on a page that is not an entry page also drops the entry pages in it: a form
 * saved is done with, so a later "New bill" from the bill goes back to the bill. Where a form closes to is the latest
 * page in the trail that is not the form. Kept for the tab (sessionStorage), so it holds through a reload; anything
 * that cannot be read is left out.
 */
export interface Step { url: string; entry: boolean }

const TRAIL_KEY = "evenbooks.trail";
const TRAIL_MAX = 12;
const NONE: readonly Step[] = [];
let trail: readonly Step[] | null = null;

const pathOf = (url: string) => url.split(/[?#]/)[0];

/** A page worth going back to: one of this app's own (a path, never another site), not a sign-in or chooser page. */
export function usablePage(url: unknown): url is string {
  if (typeof url !== "string" || !url.startsWith("/") || url.startsWith("//") || url.includes("\\") || url.length > 2000) return false;
  return !/^\/(sign-in|sign-up|company|verify|reset|invite)(\/|$)/.test(pathOf(url));
}

/** The trail after arriving on `url` (an entry page or not). */
export function stepTrail(before: readonly Step[], url: string, entry: boolean): readonly Step[] {
  if (!usablePage(url)) return before;
  const top = before[before.length - 1];
  if (top && top.url === url && top.entry === entry) return before;
  const path = pathOf(url);
  const at = before.findIndex((t) => pathOf(t.url) === path);
  let kept = at === -1 ? before : before.slice(0, at);
  if (!entry) kept = kept.filter((t) => !t.entry);
  return [...kept, { url, entry }].slice(-TRAIL_MAX);
}

/** Where a form at `here` (a path) goes back to: the latest page in the trail that is not the form. */
export function cameFrom(t: readonly Step[], here: string): string | null {
  for (let i = t.length - 1; i >= 0; i--) if (pathOf(t[i].url) !== here) return t[i].url;
  return null;
}

function readTrail(): readonly Step[] {
  if (trail !== null) return trail;
  trail = NONE;
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(TRAIL_KEY) ?? "[]");
    if (Array.isArray(kept)) {
      trail = kept
        .filter((t): t is Step => typeof t === "object" && t !== null && usablePage((t as Step).url) && typeof (t as Step).entry === "boolean")
        .map((t) => ({ url: t.url, entry: t.entry }))
        .slice(-TRAIL_MAX);
    }
  } catch {
    // Nothing kept, or storage refused (a private window's limits): the trail starts here.
  }
  return trail;
}

function keepTrail(now: readonly Step[]) {
  if (now === trail) return;
  trail = now;
  try {
    sessionStorage.setItem(TRAIL_KEY, JSON.stringify(now));
  } catch {
    // Kept for this visit only.
  }
  for (const l of listeners) l();
}

/** Notes that the tab is now on `url` (EntryShell's PageMemory, on every page). */
export function rememberPage(url: string): void {
  keepTrail(stepTrail(readTrail(), url, document.documentElement.hasAttribute("data-entry-page")));
}

/** An entry page has come on the screen after its address was noted (its folder showed the usual loading screen). */
function noteEntry() {
  const t = readTrail();
  const top = t[t.length - 1];
  if (top && !top.entry && pathOf(top.url) === location.pathname) keepTrail([...t.slice(0, -1), { url: top.url, entry: true }]);
}

/** The trail, for a form to read where it goes back to (nothing while the page is drawn on the server). */
export function useTrail(): readonly Step[] {
  return useSyncExternalStore(subscribe, readTrail, () => NONE);
}

/**
 * Where a form's Close goes: back to the page the form was opened from (a customer, a bill, a filtered list, the form
 * it was opened from), or else the page the form names, or else the page above it.
 */
export function closeTarget(o: { from?: string | null; cancel?: string | false; pathname: string; above: (path: string) => string }): string | false {
  if (o.cancel === false) return false;
  if (usablePage(o.from) && pathOf(o.from) !== o.pathname) return o.from;
  return o.cancel ?? o.above(o.pathname);
}
