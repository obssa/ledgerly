import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const pages = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".tsx"));

describe("a tick or radio button the page keeps in its own state", () => {
  // ActionForm resets a form's fields after a save. One of these without data-state changes on the screen while the page
  // still counts it as picked: what is sent next is not what is shown (components/ActionForm.tsx, clearTyped).
  it("is marked data-state, so a save leaves it as picked", () => {
    const named = pages.flatMap((f) => [...readFileSync(join(root, f), "utf8").matchAll(/<input\b[^]*?\/>/g)]
      .map((m) => m[0]).filter((tag) => /\schecked=\{/.test(tag) && /\sname=/.test(tag)).map((tag) => ({ f, tag })));
    expect(named.length).toBeGreaterThan(5);
    expect(named.filter(({ tag }) => !/\sdata-state=/.test(tag))).toEqual([]);
  });
});
