/* Locations and classes (QuickBooks' class and location tracking): what a form's "+ Add new" needs. */

export type DimensionKind = "class" | "location";
export type DimensionOption = { id: string; code: string; name: string };

/**
 * A code for a new class or location when none is typed: the name's first word in capitals ("Retail shop" → RETAIL),
 * up to 12 letters and digits, with -2, -3 … when it is taken (codes are unique per kind, whatever their case).
 */
export function dimensionCode(name: string, taken: string[]): string {
  const word = name.normalize("NFKD").replace(/[^A-Za-z0-9 ]/g, "").trim().split(/\s+/)[0] ?? "";
  const stem = (word.toUpperCase() || "NEW").slice(0, 12);
  const used = new Set(taken.map((c) => c.toUpperCase()));
  if (!used.has(stem)) return stem;
  for (let n = 2; ; n++) {
    const code = `${stem}-${n}`;
    if (!used.has(code)) return code;
  }
}
