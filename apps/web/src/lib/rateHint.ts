/**
 * The rate a form was filled with when none is typed, as the API gives it (exchange-rates/for-date): the company's own
 * rate of the day, or the official one its source published (146), with whose it is, its day and its source in words.
 */
export interface FoundRate {
  rate: string | null;
  rate_date: string | null;
  /** Whose rate it is; absent from an older answer, which only ever gave the company's own. */
  origin?: "company" | "official" | null;
  /** An official rate's source, in words: "National Bank of Ethiopia, weighted average". */
  source_label?: string | null;
  /** The international blend: a reference rate, no central bank's own figure. */
  reference?: boolean;
}

export const NO_RATE: FoundRate = { rate: null, rate_date: null, origin: null, source_label: null, reference: false };

/**
 * Whose rate it is, for the line under the field: "The company's rate of 02/11/2026." or "Official rate of
 * 09/12/2026 (National Bank of Ethiopia, weighted average)." A blended rate is called a reference rate. `date` writes
 * a stored day the company's way. Empty when there is no rate.
 */
export function rateOrigin(found: FoundRate, date: (iso: string) => string = (iso) => iso): string {
  if (!found.rate || !found.rate_date) return "";
  const day = date(found.rate_date);
  if (found.origin !== "official") return `The company's rate of ${day}.`;
  const source = found.source_label ? ` (${found.source_label})` : "";
  return `${found.reference ? "Reference" : "Official"} rate of ${day}${source}.`;
}

/** True when the form shows a rate the company did not enter itself: the person is told it can be overwritten. */
export function isOfficial(found: FoundRate | null | undefined): boolean {
  return Boolean(found?.rate) && found?.origin === "official";
}
