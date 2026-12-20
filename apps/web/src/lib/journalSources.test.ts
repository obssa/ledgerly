import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { hasSourceWord } from "./journal";
import { PAYMENT_FILTERS, SOURCE_FILTERS, SOURCE_GROUPS, pickSource, sourceFilterLabel } from "./journalSources";

/** The API's list: kind => group, read from its source. */
function apiList(): { kinds: Map<string, string>; groups: string[] } {
  const php = readFileSync(resolve(__dirname, "../../../api/app/Domain/Ledger/JournalSources.php"), "utf8");
  const all = php.slice(php.indexOf("public const ALL = ["), php.indexOf("];", php.indexOf("public const ALL = [")));
  const kinds = new Map([...all.matchAll(/'([a-z_]+)' => \['[^']+', '([^']+)'\]/g)].map((m) => [m[1], m[2]] as const));
  const groups = [...php.slice(php.indexOf("public const GROUPS = ["), php.indexOf("];", php.indexOf("public const GROUPS = ["))).matchAll(/'([^']+)'/g)].map((m) => m[1]);
  return { kinds, groups };
}

describe("the kinds of entry a list can be narrowed to", () => {
  const api = apiList();
  const own = SOURCE_FILTERS.filter(([key]) => !(PAYMENT_FILTERS as readonly string[]).includes(key));

  it("are the API's, each in the same group and the same order", () => {
    expect(api.kinds.size).toBeGreaterThan(30);
    expect(own.map(([key]) => key)).toEqual([...api.kinds.keys()]);
    expect(own.map(([key, , group]) => [key, group])).toEqual([...api.kinds.entries()]);
    expect([...SOURCE_GROUPS]).toEqual(api.groups);
  });

  it("add only the three kinds of payment, which the API takes too", () => {
    const php = readFileSync(resolve(__dirname, "../../../api/app/Domain/Ledger/JournalSources.php"), "utf8");
    for (const key of PAYMENT_FILTERS) {
      expect(php).toContain(`'${key}' => ['kind'`);
      expect(SOURCE_FILTERS.find(([k]) => k === key)?.[2]).toBe("Payments");
    }
  });

  it("each have a name of their own, for a list and for one entry", () => {
    const labels = SOURCE_FILTERS.map(([, label]) => label);
    expect(new Set(labels).size).toBe(labels.length);
    // A word chosen for it, not the key with its underscores taken out.
    expect(SOURCE_FILTERS.map(([key]) => key).filter((key) => !hasSourceWord(key))).toEqual([]);
  });

  it("take a key from an address only when it is on the list", () => {
    expect(pickSource("payment_made")).toBe("payment_made");
    expect(pickSource("open_item_application")).toBe("open_item_application");
    expect(pickSource("expense_claim")).toBeUndefined();
    expect(pickSource("bill' OR 1=1")).toBeUndefined();
    expect(pickSource(["bill"])).toBeUndefined();
    expect(sourceFilterLabel("refund")).toBe("Refunds");
  });
});
