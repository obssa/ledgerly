import { describe, expect, it } from "vitest";
import { ApiError, type Insight } from "./api";
import { chooserOrder, countsOf, healthOfError, limited, matchesSearch, roleName, samePath } from "./practice";

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("your companies", () => {
  it("reads at most n companies at once and keeps each answer with its own company", async () => {
    let now = 0, most = 0;
    const gates: (() => void)[] = [];
    const tasks = [1, 2, 3, 4, 5, 6].map((n) => () => new Promise<number>((resolve) => {
      now++; most = Math.max(most, now);
      gates.push(() => { now--; resolve(n * 10); });
    }));
    const out = limited(tasks, 2);
    await tick();
    expect(gates.length).toBe(2);
    while (gates.length) { gates.shift()!(); await tick(); await tick(); }
    expect(await Promise.all(out)).toEqual([10, 20, 30, 40, 50, 60]);
    expect(most).toBe(2);
  });

  it("goes on after a company fails, and that company alone is refused", async () => {
    const out = limited([() => Promise.reject(new Error("busy")), () => Promise.resolve("b"), () => Promise.resolve("c")], 1);
    await expect(out[0]).rejects.toThrow("busy");
    expect(await out[1]).toBe("b");
    expect(await out[2]).toBe("c");
  });

  it("says why a company shows no notices", () => {
    expect(healthOfError(new ApiError(403, "off", { type: "AssistantOff" }))).toEqual({ state: "off" });
    expect(healthOfError(new ApiError(403, "no", { type: "Forbidden" }))).toEqual({ state: "role" });
    expect(healthOfError(new ApiError(500, "down"))).toEqual({ state: "failed" });
    expect(healthOfError(new Error("timeout"))).toEqual({ state: "failed" });
    expect(healthOfError(null)).toEqual({ state: "failed" });
  });

  it("counts the urgent notices apart from the rest", () => {
    const n = (tone: Insight["tone"]): Insight => ({ key: "k", tone, title: "t", reason: "r", href: "/" });
    expect(countsOf([n("bad"), n("warn"), n("warn")])).toEqual({ bad: 1, warn: 2 });
    expect(countsOf([])).toEqual({ bad: 0, warn: 0 });
  });

  it.each([
    ["/banking/3?tab=lines#x", "/banking/3?tab=lines#x"],
    ["/", "/"],
    ["/reports/ar-ageing?tab=chase", "/reports/ar-ageing?tab=chase"],
    ["//evil.example/x", "/"],
    ["/\\evil.example", "/"],
    ["https://evil.example/", "/"],
    ["javascript:alert(1)", "/"],
    ["banking", "/"],
    ["/a b", "/"],
    [undefined, "/"],
    [42, "/"],
    ["/" + "x".repeat(300), "/"],
  ])("opens %s as %s after the switch", (given, want) => {
    expect(samePath(given)).toBe(want);
  });
});

describe("the company chooser", () => {
  it("says an authenticator is needed when the company asks for one", () => {
    expect(healthOfError(new ApiError(403, "Set up an authenticator app", { type: "MfaEnrolmentRequired" }))).toEqual({ state: "mfa" });
  });

  it("names each role, and one it does not know as given", () => {
    expect(roleName("owner")).toBe("Owner");
    expect(roleName("accountant")).toBe("Accountant");
    expect(roleName("custom")).toBe("Custom role");
    expect(roleName("stock_keeper")).toBe("Stock keeper");
    expect(roleName(null)).toBeNull();
  });

  it("puts the company open in this browser first, then the others by name", () => {
    const list = [{ id: "c", name: "zebra Trading" }, { id: "a", name: "Abyssinia Coffee" }, { id: "b", name: "east Capital" }];
    expect(chooserOrder(list, "c").map((c) => c.id)).toEqual(["c", "a", "b"]);
    expect(chooserOrder(list, null).map((c) => c.id)).toEqual(["a", "b", "c"]);
  });

  it("finds a company by any word of its name, currency or the person's role there", () => {
    const company = { name: "Abyssinia Coffee Export", currency: "ETB", role: "accountant" };
    expect(matchesSearch(company, "")).toBe(true);
    expect(matchesSearch(company, "coffee abyss")).toBe(true);
    expect(matchesSearch(company, "etb")).toBe(true);
    expect(matchesSearch(company, "accountant")).toBe(true);
    expect(matchesSearch(company, "coffee usd")).toBe(false);
  });
});
