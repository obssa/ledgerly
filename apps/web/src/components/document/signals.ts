/*
 * How the parts of a document's page reach each other without knowing each other: a menu item opens a pop-up by its
 * name, and whatever was done in it is said once on the page. Plain window events, so the menu, the pop-ups and the
 * notice can sit anywhere on the page, drawn by the server or the browser.
 */

export const OPEN_ACTION = "eb-open-action";
export const DOCUMENT_NOTICE = "eb-document-notice";

export type OpenActionDetail = { name: string; from: HTMLElement | null };
export type DocumentNoticeDetail = { tone: "good" | "bad"; text: string };

/** Opens the pop-up of that name (components/document/ActionDialog). `from` gets the focus back when it closes. */
export function openAction(name: string, from: HTMLElement | null = null): void {
  window.dispatchEvent(new CustomEvent<OpenActionDetail>(OPEN_ACTION, { detail: { name, from } }));
}

/** Says on the page what was just done (components/document/DocumentNotice), or why it was refused. */
export function announce(notice: DocumentNoticeDetail): void {
  window.dispatchEvent(new CustomEvent<DocumentNoticeDetail>(DOCUMENT_NOTICE, { detail: notice }));
}

export const CLOSE_ACTIONS = "eb-close-actions";

/** Closes whichever pop-up of the page is open: what was asked in it is done. */
export function closeActions(): void {
  window.dispatchEvent(new CustomEvent(CLOSE_ACTIONS));
}
