import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..");
const sources = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f)).map((f) => join(root, f));
const texts = new Map<string, string>();
const read = (file: string) => texts.get(file) ?? (texts.set(file, readFileSync(file, "utf8")).get(file) as string);
const clients = new Map<string, boolean>();
/** Whether a file is a client component's: "use client" before any code (comments may come first). */
const isClient = (file: string): boolean => {
  const known = clients.get(file);
  if (known !== undefined) return known;
  let head = read(file).slice(0, 20_000).trimStart();
  for (;;) {
    if (head.startsWith("//")) head = head.slice(head.indexOf("\n") + 1 || head.length).trimStart();
    else if (head.startsWith("/*")) head = head.slice(head.indexOf("*/") + 2 || head.length).trimStart();
    else break;
  }
  const client = /^["']use client["']/.test(head);
  clients.set(file, client);
  return client;
};
const fileOf = (from: string, spec: string): string | null => {
  const base = spec.startsWith("@/") ? join(root, spec.slice(2)) : spec.startsWith(".") ? resolve(dirname(from), spec) : null;
  return base === null ? null : [`${base}.ts`, `${base}.tsx`, join(base, "index.ts"), join(base, "index.tsx")].find((c) => existsSync(c)) ?? null;
};

describe("a file rendered on the server", () => {
  // A page on the server gets only a reference to what a "use client" file exports: it can render a component from it,
  // but reading a value out of it (WORDS.title) throws, and only when that line runs. A document page read its pop-up's
  // wording that way and stopped opening for every document with tax withheld (2 Jan 2027). Such a value lives in a
  // plain module that both sides import.
  it("reads no value out of a client component's file, only its components and types", () => {
    const readOut: string[] = [];
    for (const file of sources) {
      const text = read(file);
      if (isClient(file)) continue;
      for (const m of text.matchAll(/import\s+(type\s+)?\{([^}]*)\}\s+from\s+["']([^"']+)["']/g)) {
        const target = m[1] ? null : fileOf(file, m[3]);
        if (target === null || !isClient(target)) continue;
        for (const name of m[2].split(",").map((n) => n.trim().split(/\s+as\s+/)[0]).filter((n) => n !== "" && !n.startsWith("type "))) {
          if (!/^[A-Z]([a-z]|$)/.test(name)) readOut.push(`${file.slice(root.length + 1).replace(/\\/g, "/")} reads ${name} from ${m[3]}`);
        }
      }
    }
    expect(sources.filter(isClient).length).toBeGreaterThan(50);
    expect(readOut).toEqual([]);
  });
});
