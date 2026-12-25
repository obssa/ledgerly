import type { ReactNode } from "react";
import PageLoading from "@/components/PageLoading";

/**
 * An entry page (25 Dec 2026): a page that adds or changes a record, such as a bill, an invoice, a journal or a
 * customer. It fills the window under the header bar: while one is open the side menu, its colour band, the section
 * tabs and the phone's menu button are hidden (app/globals.css, html:has([data-entry-page])), so only the header bar
 * and the form are on screen. The page's save bar (EntryBar) carries the marker, so a form with the bar needs nothing
 * more. The marker arrives with the page and leaves with it, so the menus come back on the next page.
 *
 * EntryPage carries it for what has no bar: the loading screen of an entry page's folder (loading.tsx), so the menus
 * do not show while the form is on its way and then go.
 */
export function EntryPage({ children }: { children: ReactNode }) {
  return <div data-entry-page="">{children}</div>;
}

/** The loading screen of an entry page's folder: the usual one, with the menus already gone. */
export function EntryLoading() {
  return <EntryPage><PageLoading /></EntryPage>;
}
