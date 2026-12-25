import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { CHANGED, COMPANY_HEADER, leftBehind, NOW_HEADER, readOpen, toThisSite, writeOpen } from "./companyGuard";
import { proxy } from "../proxy";

/**
 * One company open in a browser at a time (25 Dec 2026): a tab still showing company A after the browser moved to B
 * is refused before anything runs, and every answer says which company the browser is in now.
 */
describe("leftBehind", () => {
  it("is true only when a tab says another company than the browser's", () => {
    expect(leftBehind("a", "b")).toBe(true);
    expect(leftBehind("a", "a")).toBe(false);
    expect(leftBehind(null, "b")).toBe(false);   // a request that says nothing (a plain link, an old tab)
    expect(leftBehind("a", undefined)).toBe(false);   // no company yet (signed out, choosing one)
    expect(leftBehind("", "b")).toBe(false);
  });
});

describe("what a page writes when it opens", () => {
  it("reads back only what was written, as it was written", () => {
    expect(readOpen(writeOpen({ id: "a", name: "Abyssinia Coffee" }))).toEqual({ id: "a", name: "Abyssinia Coffee" });
    for (const raw of [null, "", "not json", "{}", JSON.stringify({ id: 4, name: "x" }), JSON.stringify({ id: "a" }), JSON.stringify({ id: "x".repeat(65), name: "x" })]) {
      expect(readOpen(raw), String(raw)).toBeNull();
    }
  });
});

describe("toThisSite", () => {
  const origin = "https://app.evenbooks.net";
  it("marks requests to this site only", () => {
    expect(toThisSite("/invoices/new", origin)).toBe(true);
    expect(toThisSite("https://app.evenbooks.net/bills?_rsc=1", origin)).toBe(true);
    expect(toThisSite(new URL("https://app.evenbooks.net/"), origin)).toBe(true);
    expect(toThisSite(new Request("https://app.evenbooks.net/x"), origin)).toBe(true);
    expect(toThisSite("https://fonts.googleapis.com/css", origin)).toBe(false);
    expect(toThisSite("//evil.example/x", origin)).toBe(false);
  });
});

describe("the proxy", () => {
  const api = process.env.LEDGERLY_API_URL;
  beforeEach(() => { process.env.LEDGERLY_API_URL = "http://api.test"; });
  afterEach(() => { process.env.LEDGERLY_API_URL = api; });

  const request = (headers: Record<string, string>, company = "b", method = "POST") =>
    new NextRequest("https://app.evenbooks.net/customers/new", { method, headers: { cookie: `ledgerly_token=t; ledgerly_company=${company}`, ...headers } });

  it("refuses a request from a tab still showing another company, before anything runs", async () => {
    const res = proxy(request({ [COMPANY_HEADER]: "a", "next-action": "abc" }));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ type: CHANGED });
    expect(res.headers.get(NOW_HEADER)).toBe("b");
    expect(res.headers.get("cache-control")).toBe("no-store");
  });

  it("lets through a tab showing the browser's company, and one that says nothing, and says the company", () => {
    for (const headers of [{ [COMPANY_HEADER]: "b" }, {}] as Record<string, string>[]) {
      const res = proxy(request(headers));
      expect(res.status).toBe(200);
      expect(res.headers.get(NOW_HEADER)).toBe("b");
    }
  });

  it("still sends anyone without a session to sign in", () => {
    const res = proxy(new NextRequest("https://app.evenbooks.net/", { headers: { [COMPANY_HEADER]: "a" } }));
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toContain("/sign-in");
  });
});
