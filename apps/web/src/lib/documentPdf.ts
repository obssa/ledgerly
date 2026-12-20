/* Where a document's PDF is, and what its file is called (the pdf route under each kind's [id] folder). */

/** The file's name as the API gave it (letters, digits, dot, dash, underscore only), else what it is. */
export function fileNameOf(disposition: string | null, what: string): string {
  return /filename="?([A-Za-z0-9._-]+\.pdf)"?/.exec(disposition ?? "")?.[1] ?? `${what.replace(/[^a-z]+/gi, "-").toLowerCase()}.pdf`;
}

/** Where a document's PDF is: to print (it opens beside the page) or to save. */
export const pdfHref = (base: string, view: boolean) => `${base}/pdf${view ? "?view=1" : ""}`;
