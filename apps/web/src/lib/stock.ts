import { text } from "./forms";

/* Module 4: what the stock forms send. The API checks everything again. */

/** One line of a stock count: the product, what was counted, and (074, 096) the batch or serial numbers of tracked stock. */
export interface CountedLine { item_id: string; quantity: string; batch?: string; expires_on?: string }

/**
 * The lines of a count sheet: count_<item id> holds what was counted (a line left empty is not counted). For a product
 * tracked by batch or serial number, batch_<item id> names the batch or the serial numbers found over or short, and
 * expires_<item id> a new batch's expiry. Quantities are sent without thousands separators.
 */
export function countedLines(form: FormData): CountedLine[] {
  const lines: CountedLine[] = [];
  for (const [key, value] of form.entries()) {
    if (typeof value !== "string" || !key.startsWith("count_") || value.trim() === "") continue;
    const id = key.slice("count_".length);
    const line: CountedLine = { item_id: id, quantity: value.replace(/[,\s]/g, "") };
    const batch = text(form, `batch_${id}`);
    if (batch) {
      line.batch = batch;
      const expires = text(form, `expires_${id}`);
      if (expires) line.expires_on = expires;
    }
    lines.push(line);
  }
  return lines;
}
