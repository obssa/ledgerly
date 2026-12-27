import { useLayoutEffect } from "react";

/*
 * A page says what it is on <html> while it is on the screen (27 Dec 2026). The router keeps the last pages a person
 * left in the document, hidden, to come back to them at once, so a style that looks for a page's element anywhere in
 * the document (html:has(...)) also finds the pages left behind. A layout effect runs when the page is shown and is
 * cleaned up the moment it is hidden, so a mark set by one counts for the page on the screen only.
 *
 * MARKS_READY is set once any page has marked <html>: before that (the first paint of a page loaded directly, before
 * the app runs) a style may still read the element itself.
 */
export const MARKS_READY = "data-marks-ready";

const counts = new Map<string, number>();

/** Sets the attribute on <html> while the calling page is on the screen (and not while the router keeps it hidden). */
export function useHtmlMark(attr: string): void {
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.setAttribute(MARKS_READY, "");
    counts.set(attr, (counts.get(attr) ?? 0) + 1);
    root.setAttribute(attr, "");
    return () => {
      const n = (counts.get(attr) ?? 1) - 1;
      counts.set(attr, n);
      if (n <= 0) root.removeAttribute(attr);
    };
  }, [attr]);
}
