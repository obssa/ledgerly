import { describe, expect, it } from "vitest";
import { companyInitials, markSwitching, takeSwitched } from "./companySwitch";

function store() {
  const kept = new Map<string, string>();
  return {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
    removeItem: (k: string) => void kept.delete(k),
    size: () => kept.size,
  };
}

describe("companyInitials", () => {
  it("takes the first letters of the first and last words", () => {
    expect(companyInitials("East Capital -TEST#2")).toBe("ET");
    expect(companyInitials("Abyssinia Coffee Export")).toBe("AE");
    expect(companyInitials("  solo ")).toBe("S");
    expect(companyInitials("")).toBe("?");
    expect(companyInitials("#1 & Co.")).toBe("1C");
  });
});

describe("the switch notice", () => {
  it("is shown once, on the company that was asked for", () => {
    const s = store();
    markSwitching(s, "b", 1_000);
    expect(takeSwitched(s, "b", 2_000)).toBe(true);
    expect(takeSwitched(s, "b", 2_500)).toBe(false);
    expect(s.size()).toBe(0);
  });

  it("is not shown while the old company is still on the page, and waits for the new one", () => {
    const s = store();
    markSwitching(s, "b", 1_000);
    expect(takeSwitched(s, "a", 1_500)).toBe(false);
    expect(takeSwitched(s, "b", 2_000)).toBe(true);
  });

  it("forgets a switch that never landed", () => {
    const s = store();
    markSwitching(s, "b", 1_000);
    expect(takeSwitched(s, "b", 1_000 + 61_000)).toBe(false);
    expect(s.size()).toBe(0);
  });

  it("says nothing without a switch, or when storage fails", () => {
    expect(takeSwitched(store(), "a")).toBe(false);
    const broken = {
      getItem: () => { throw new Error("off"); },
      setItem: () => { throw new Error("off"); },
      removeItem: () => undefined,
    };
    expect(() => markSwitching(broken, "a")).not.toThrow();
    expect(takeSwitched(broken, "a")).toBe(false);
  });
});
