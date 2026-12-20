import { describe, expect, it } from "vitest";
import { logSlowCall, SLOW_CALL_MS } from "./api";

describe("logSlowCall", () => {
  it("says nothing about a quick call", () => {
    const lines: string[] = [];
    logSlowCall("GET", "/api/v1/company", SLOW_CALL_MS - 1, 'app;dur=80.0', (l) => lines.push(l));
    expect(lines).toEqual([]);
  });

  it("names the method, the path, the time and the API's own timing", () => {
    const lines: string[] = [];
    logSlowCall("GET", "/api/v1/accounts", 1834.6, 'app;dur=412.3, db;dur=55.1;desc="14 queries"', (l) => lines.push(l));
    expect(lines).toEqual(['[api] slow GET /api/v1/accounts 1835 ms; api: app;dur=412.3, db;dur=55.1;desc="14 queries"']);
  });

  it("still logs when the API sent no timing", () => {
    const lines: string[] = [];
    logSlowCall("POST", "/api/v1/invoices", 2400, null, (l) => lines.push(l));
    expect(lines).toEqual(["[api] slow POST /api/v1/invoices 2400 ms"]);
  });
});
