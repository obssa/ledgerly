/* Module 4: stock on hand beside the lines of a form, used in the browser: nothing here may import server code. The API checks again. */

/** What a product has on hand in the warehouse a form chose, in the others, and reserved by open sales orders (decimal strings). */
export interface OnHand { on_hand: string; elsewhere: string; reserved: string }

const DECIMAL = /^\d+(\.\d+)?$/;

/**
 * What a form's lines want of each product, in the product's own unit, by item id: lines of the same product count
 * together, each times its unit's size (072). A line with no product or a quantity not yet a number is left out.
 */
export function stockNeeds(lines: { itemId: string; quantity: string; factor?: string }[]): Record<string, string> {
  const hundredths: Record<string, bigint> = {};
  for (const l of lines) {
    if (!l.itemId || !DECIMAL.test(l.quantity)) continue;
    const factor = l.factor && DECIMAL.test(l.factor) ? l.factor : "1";
    // Quantity to 2 places times factor to 6, rounded half up to 2, as the API works it out; never in floats.
    const exact = scaled(l.quantity, 2) * scaled(factor, 6);
    hundredths[l.itemId] = (hundredths[l.itemId] ?? BigInt(0)) + (exact + BigInt(500000)) / BigInt(1000000);
  }
  return Object.fromEntries(Object.entries(hundredths).map(([id, n]) => [id, `${n / BigInt(100)}.${String(n % BigInt(100)).padStart(2, "0")}`]));
}

/** Whether a form wants more of a product than its warehouse has. Nothing wanted is never short. */
export function isShort(on: OnHand, need?: string): boolean {
  if (!need || !DECIMAL.test(need) || scaled(need, 2) === BigInt(0)) return false;
  return on.on_hand.startsWith("-") || scaled(need, 2) > scaled(on.on_hand, 2);
}

/** A decimal string as a whole number of its last place: "1.5" to 2 places is 150. */
function scaled(value: string, places: number): bigint {
  const [whole, part = ""] = value.split(".");
  return BigInt(whole + part.slice(0, places).padEnd(places, "0"));
}
