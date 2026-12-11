/* A rate's amount on a tax worksheet opens the documents behind it: the worksheet's own documents, narrowed to the rate. */

import type { TaxDocumentRow, TaxRateRow } from "./api";

export type TaxSide = "sales" | "purchases";

/** The most documents a worksheet lists (the API's limit): at that many the list may be cut short, and no longer adds up to a rate. */
export const MAX_TAX_DOCUMENTS = 2000;

/**
 * Can a side's rates open their documents? Only when every document says what it has at each rate (a return filed
 * before that was kept does not) and the list is whole.
 */
export function rateDrillable(side: { rates: TaxRateRow[]; documents: TaxDocumentRow[] } | undefined): boolean {
  return Boolean(side) && side!.documents.length < MAX_TAX_DOCUMENTS && side!.documents.every((d) => d.by_rate !== undefined);
}

/** The documents with something at a rate, each with its taxable amount and tax at that rate alone: they add up to the rate's row. */
export function documentsAtRate(documents: TaxDocumentRow[], code: string): TaxDocumentRow[] {
  return documents.flatMap((d) => {
    const at = d.by_rate && !Array.isArray(d.by_rate) ? d.by_rate[code] : undefined;
    return at ? [{ ...d, taxable: at.taxable, tax: at.tax }] : [];
  });
}
