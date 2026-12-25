import { describe, expect, it } from "vitest";
import { clearHandoff, give, HANDOFF_KEY, HANDOFF_MS, take, worthGiving, type Fill } from "./handoff";

/** A tab's session storage, as much of it as a hand-over uses. */
function storage() {
  const kept = new Map<string, string>();
  return {
    kept,
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
  };
}

const fill: Fill = {
  form: "invoice",
  said: { party: "Abebe", date: "2026-12-21", lines: [{ item: "coffee", quantity: "5", unit: "bags", price: "1200.00" }, { price: "300.00" }] },
  party: { id: "c1", name: "Abebe Kebede" },
  items: [{ id: "i1", name: "Coffee beans" }, null],
  accounts: [],
};
const NOW = 1_800_000_000_000;

describe("what the assistant hands to a form", () => {
  it("is read once, by the form it is for, as it was given", () => {
    const s = storage();
    give(s, fill, NOW);
    expect(take(s, "invoice", NOW + 1500)).toEqual(fill);
    expect(s.kept.size).toBe(0);
    expect(take(s, "invoice", NOW + 1600)).toBeNull();
  });

  it("is gone when another form reads it, and that form gets nothing", () => {
    const s = storage();
    give(s, fill, NOW);
    expect(take(s, "bill", NOW + 1000)).toBeNull();
    expect(s.kept.size).toBe(0);
    expect(take(s, "invoice", NOW + 2000)).toBeNull();
  });

  it("waits two minutes and no longer, and never comes from the future", () => {
    const fresh = storage();
    give(fresh, fill, NOW);
    expect(take(fresh, "invoice", NOW + HANDOFF_MS)).toEqual(fill);
    const late = storage();
    give(late, fill, NOW);
    expect(take(late, "invoice", NOW + HANDOFF_MS + 1)).toBeNull();
    expect(late.kept.size).toBe(0);
    const ahead = storage();
    give(ahead, fill, NOW + 60_000);
    expect(take(ahead, "invoice", NOW)).toBeNull();
  });

  it("is read only in the company it was made in", () => {
    const s = storage();
    give(s, fill, NOW, "company-a:p1");
    expect(take(s, "invoice", NOW + 1000, "company-b:p1")).toBeNull();
    expect(s.getItem(HANDOFF_KEY)).toBeNull();
    give(s, fill, NOW, "company-a:p1");
    expect(take(s, "invoice", NOW + 1000, "company-a:p1")).toEqual(fill);
    give(s, fill, NOW, "company-a:p1");
    expect(take(s, "invoice", NOW + 1000)).toBeNull();
  });

  it("is cleared at sign-out", () => {
    const s = storage();
    give(s, fill, NOW);
    clearHandoff(s);
    expect(take(s, "invoice", NOW)).toBeNull();
  });

  it("takes nothing that is not what it should be: no total, no stray field, no figure that is not one", () => {
    const s = storage();
    s.setItem(HANDOFF_KEY, JSON.stringify({ at: NOW, fill: {
      form: "invoice", total: "999999.00",
      said: { party: "Abebe", date: "21/12/2026", due: "2027-01-15", currency: "usd", total: "5", extra: { a: 1 }, amount: "1e9",
        lines: [{ item: "coffee", quantity: "5", price: "12,00", total: "6000.00" }, "nonsense", { item: 7 }] },
      party: { id: 5, name: "x" }, items: [{ id: "i1", name: "Coffee beans", price: "1.00" }, "x"], accounts: "none",
    } }));
    expect(take(s, "invoice", NOW)).toEqual({
      form: "invoice",
      said: { party: "Abebe", due: "2027-01-15", lines: [{ item: "coffee", quantity: "5" }, {}] },
      items: [{ id: "i1", name: "Coffee beans" }, null],
      accounts: [],
    });
  });

  it("takes nothing from what is not a hand-over at all", () => {
    for (const raw of ["", "null", "[]", "{", "{\"at\":\"now\"}", JSON.stringify({ at: NOW, fill: { form: "no_such_form", said: {} } })]) {
      const s = storage();
      s.setItem(HANDOFF_KEY, raw);
      expect(take(s, "invoice", NOW), raw).toBeNull();
      expect(s.kept.size, raw).toBe(0);
    }
    const blocked = { getItem: () => { throw new Error("blocked"); }, setItem: () => undefined, removeItem: () => undefined };
    expect(take(blocked, "invoice", NOW)).toBeNull();
  });

  it("is worth giving only when something was said", () => {
    expect(worthGiving(fill)).toBe(true);
    expect(worthGiving({ form: "invoice", said: {}, items: [], accounts: [] })).toBe(false);
  });
});
