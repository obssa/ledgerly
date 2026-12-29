import type { ReactNode } from "react";
import PageLoading from "@/components/PageLoading";
import { PageTitle } from "@/components/ui";
import { EntryMark } from "./EntryShell";

/**
 * An entry page (25 Dec 2026): a page that adds or changes a record, such as a bill, an invoice, a journal or a
 * customer. It fills the window under the header bar: while one is open the side menu, its colour band, the section
 * tabs and the phone's menu button are hidden (app/globals.css, html[data-entry-page]), so only the header bar and the
 * form are on screen, with Close at the right of the form's title bar (on a phone, in the save bar: EntryShell,
 * EntryBar). The page's save bar (EntryBar) marks the page, so a form with the bar needs nothing more. The mark
 * arrives with the page and leaves with it, so the menus come back on the next page.
 *
 * EntryPage carries it for what has no bar: the loading screen of an entry page's folder (loading.tsx), so the menus
 * do not show while the form is on its way and then go.
 *
 * 27 Dec 2026: the marker decides only for the first paint. Once the app runs, the page on the screen marks <html>
 * itself (entryMode): the router keeps pages just left in the document, hidden, and their marker must not keep the
 * menus away from the page that is shown.
 */
export function EntryPage({ children }: { children: ReactNode }) {
  return <div data-entry-page=""><EntryMark />{children}</div>;
}

/**
 * The loading screen of an entry page's folder: the usual one, with the menus already gone, under the form's title bar
 * (its place in the menu, and Close where the form will have it), so nothing moves when the form arrives.
 */
export function EntryLoading() {
  return (
    <EntryPage>
      <PageTitle title={<><span className="sr-only">Loading</span><span aria-hidden="true" className="block h-7 w-64 max-w-full animate-pulse rounded-lg bg-line-soft" /></>} />
      <PageLoading titled />
    </EntryPage>
  );
}
