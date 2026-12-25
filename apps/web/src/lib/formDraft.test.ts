import { describe, expect, it } from "vitest";
import { draftKey, forgetAll, known, forgetOld, keepable, keptAgo, readDraft, sameFields, scopeHash, type DraftEntry } from "./formDraft";

function memory(entries: Record<string, string>) {
  const m = new Map(Object.entries(entries));
  return {
    get length() { return m.size; },
    key: (i: number) => [...m.keys()][i] ?? null,
    getItem: (k: string) => m.get(k) ?? null,
    removeItem: (k: string) => { m.delete(k); },
    keys: () => [...m.keys()],
  };
}

describe("form drafts", () => {
  it("keys a draft by company, person, page and form", () => {
    expect(draftKey("c1:abc", "/customers/new", "0")).toBe("eb-draft:c1:abc:/customers/new#0");
    expect(scopeHash("Hana")).toBe(scopeHash("Hana"));
    expect(scopeHash("Hana")).not.toBe(scopeHash("Dawit"));
  });

  it("reads a kept draft, and drops one that is old or broken", () => {
    const now = Date.UTC(2026, 10, 29);
    const fields: DraftEntry[] = [["name", "Sheger"], ["vat", "on", true]];
    expect(readDraft(JSON.stringify({ at: now - 3_600_000, fields }), now)?.fields).toEqual(fields);
    expect(readDraft(JSON.stringify({ at: now - 8 * 86_400_000, fields }), now)).toBeNull();
    expect(readDraft("{not json", now)).toBeNull();
    expect(readDraft(JSON.stringify({ at: now, fields: [[1, 2]] }), now)).toBeNull();
    expect(readDraft(null, now)).toBeNull();
    expect(readDraft(JSON.stringify({ at: now, value: { lines: [1] } }), now)?.value).toEqual({ lines: [1] });
    expect(readDraft(JSON.stringify({ at: now }), now)).toBeNull();
  });

  it("compares what was typed with what the form started with", () => {
    expect(sameFields([["a", "1"], ["b", "x", false]], [["a", "1"], ["b", "x"]])).toBe(true);
    expect(sameFields([["a", "1"]], [["a", "2"]])).toBe(false);
    expect(sameFields([["b", "on", true]], [["b", "on", false]])).toBe(false);
    // an amount shown with thousands separators as the form opens is not a change
    expect(sameFields([["amount", "1,234.50"]], [["amount", "1234.50"]])).toBe(true);
    expect(sameFields([["amount", "1,234.50"]], [["amount", "1234.5"]])).toBe(false);
    expect(sameFields([["memo", "1,2"]], [["memo", "12"]])).toBe(false);
  });

  it("never keeps secrets, tokens, files or hidden fields", () => {
    expect(keepable("name", "text")).toBe(true);
    expect(keepable("password", "password")).toBe(false);
    expect(keepable("current_password", "text")).toBe(false);
    expect(keepable("code", "text", "one-time-code")).toBe(false);
    expect(keepable("token", "text")).toBe(false);
    expect(keepable("version", "hidden")).toBe(false);
    expect(keepable("new_files", "file")).toBe(false);
    expect(keepable("$ACTION_ID_abc", "text")).toBe(false);
    expect(keepable("code", "text")).toBe(true); // an account code is kept
  });

  it("says how long ago it was kept", () => {
    const now = 1_000_000_000_000;
    expect(keptAgo(now - 20_000, now)).toBe("a moment ago");
    expect(keptAgo(now - 3 * 60_000, now)).toBe("3 min ago");
    expect(keptAgo(now - 90 * 60_000, now)).toBe("an hour ago");
    expect(keptAgo(now - 30 * 3_600_000, now)).toBe("yesterday");
    expect(keptAgo(now - 4 * 86_400_000, now)).toBe("4 days ago");
  });

  it("forgets every draft at sign-out, and old ones on the way", () => {
    const now = Date.UTC(2026, 10, 29);
    const s = memory({
      "eb-draft:a": JSON.stringify({ at: now, fields: [] }),
      "eb-draft:old": JSON.stringify({ at: now - 9 * 86_400_000, fields: [] }),
      "other": "kept",
    });
    forgetOld(s, now);
    expect(s.keys()).toEqual(["eb-draft:a", "other"]);
    forgetAll(s);
    expect(s.keys()).toEqual(["other"]);
  });
});

describe("known", () => {
  it("keeps a kept choice only when the company has it", () => {
    expect(known("ETB", ["ETB", "USD"], "ETB")).toBe("ETB");
    expect(known("USD", ["ETB"], "ETB")).toBe("ETB");
    expect(known("acc-1", ["acc-1", "acc-2"])).toBe("acc-1");
    expect(known("other-company-account", ["acc-1"])).toBe("");
    expect(known("", ["acc-1"], "acc-1")).toBe("acc-1");
    expect(known(undefined, ["acc-1"])).toBe("");
  });
});
