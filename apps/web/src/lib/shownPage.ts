/*
 * The page on the screen, told apart from the pages kept hidden (27 Dec 2026). The router keeps the last pages a person
 * left in the document, to come back to them at once; React hides each with an inline display: none on its outermost
 * elements. A search of the whole document (document.querySelectorAll) also finds what is on those pages: a heading,
 * a form, a table row. Whatever is meant for the page on the screen is filtered with inShownPage.
 */

/** React's mark on a page it keeps hidden (and any other element hidden by an inline display: none). */
export const HIDDEN_PAGE = '[style*="display: none"]';

/** Whether the element is on the page on the screen, not on one the router keeps hidden. */
export function inShownPage(el: Element): boolean {
  return el.closest(HIDDEN_PAGE) === null;
}

/** What matches the selector on the page on the screen only. */
export function shownAll<E extends Element = HTMLElement>(selector: string, root: ParentNode = document): E[] {
  return Array.from(root.querySelectorAll<E>(selector)).filter(inShownPage);
}
