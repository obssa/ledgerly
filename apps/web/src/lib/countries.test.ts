import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COUNTRIES, countryLabel, countryOf, dialOf } from "./countries";

describe("countries", () => {
  it("lists every ISO country once, the localised ones first, by name", () => {
    expect(COUNTRIES).toHaveLength(250); // ISO 3166-1, and Kosovo
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(250);
    expect(COUNTRIES[0].code).toBe("ET");
    expect(COUNTRIES[1].name).toBe("Afghanistan");
    expect(COUNTRIES[2].name).toBe("Åland Islands"); // accents sort with their letter
    for (const c of COUNTRIES) expect(c.code).toMatch(/^[A-Z]{2}$/);
  });

  it("knows each country's name, calling code and currency", () => {
    expect(dialOf("ET")).toBe("251");
    expect(dialOf("ke")).toBe("254");
    expect(dialOf("AG")).toBe("1 268");
    expect(countryOf("GB")?.currency).toBe("GBP");
    expect(countryOf("AQ")?.currency).toBeNull();
    expect(countryLabel(countryOf("ET")!)).toBe("Ethiopia (ET)");
    expect(countryOf("HK")?.name).toBe("Hong Kong"); // the same on the server and in the browser
    expect(countryOf("XX")).toBeUndefined();
  });

  it("is the same list as the API's", () => {
    const php = resolve(__dirname, "../../../api/app/Support/Countries.php");
    if (!existsSync(php)) return; // the web app checked on its own
    const rows = [...readFileSync(php, "utf8").matchAll(/^\s+'([A-Z]{2})' => \['([0-9 ]+)', (?:'([A-Z]{3})'|null), '((?:[^'\\]|\\.)*)'\],$/gm)]
      .map(([, code, dial, cur, name]) => `${code}:${dial}:${cur ?? "-"}:${name.replace(/\\'/g, "'")}`);
    expect(rows.sort()).toEqual(COUNTRIES.map((c) => `${c.code}:${c.dial}:${c.currency ?? "-"}:${c.name}`).sort());
  });
});
