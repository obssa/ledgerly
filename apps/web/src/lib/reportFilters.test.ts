import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";

/*
 * Step 11: the reports' Filter bar is one registry (lib/reportFilters.ts). This walks it: the API takes what the registry
 * offers, and every filter a report takes is carried by all five places a report goes (the page's own call to the API,
 * the export, print, Customize and saved reports), so a filter is never on the screen and lost on the way out.
 */

/** What the export asked the API for, by report (report-exports, the API mocked). */
const asked: Record<string, Record<string, unknown>> = {};
vi.mock("server-only", () => ({}));
vi.mock("./api", async (original) => {
  const real = await original<typeof import("./api")>();
  const keep = (name: string) => (q: Record<string, unknown>) => { asked[name] = q; };
  return { ...real, ledgerly: { ...real.ledgerly,
    generalLedger: async (q: Record<string, unknown>) => { keep("general-ledger")(q); return { from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, accounts: [] }; },
    journalReport: async (q: Record<string, unknown>) => { keep("journal")(q); return { from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, lines: [] }; },
    transactionReport: async (q: Record<string, unknown>) => { keep(String(q.report))(q); return { report: q.report, from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, rows: [] }; },
  } };
});

const { exportRows } = await import("./report-exports");
const { savedReportBody, savedReportUrl, SAVEABLE } = await import("./saved-reports");
const { TX_REPORTS } = await import("./transactionColumns");
const {
  ALL_FILTER_FIELDS, FILTER_REPORTS, apiQuery, customizeKeep, exportFilters, fieldsOf, filterChips, filterQuery, pickFilters, printFilters, savedFilters, withFilters,
} = await import("./reportFilters");
type Key = (typeof ALL_FILTER_FIELDS)[number];
type Report = keyof typeof FILTER_REPORTS;

const API = fileURLToPath(new URL("../../../api/app/", import.meta.url));
const php = (path: string) => readFileSync(`${API}${path}`, "utf8");
const quoted = (s: string) => [...s.matchAll(/'([a-z_-]+)'/g)].map((m) => m[1]);

/** ReportFilter::TAKES as the API has it: each report's filters, from the lists it is made of. */
function apiTakes(): Record<string, string[]> {
  const src = php("Domain/Reports/ReportFilter.php");
  const lists = Object.fromEntries([...src.matchAll(/private const (\w+) = \[([^\]]*)\];/g)].map((m) => [m[1], quoted(m[2])]));
  const block = src.match(/public const TAKES = \[([^;]*)\];/)![1];
  return Object.fromEntries([...block.matchAll(/'([a-z_-]+)' => \[?([^\n]*?)\]?,\n/g)].map((m) => [m[1],
    [...m[2].matchAll(/self::(\w+)/g)].flatMap((s) => lists[s[1]] ?? [])]));
}

/** A value of each filter, as a person would set it. */
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SAMPLE: Record<Key, string> = {
  number: "INV-0012", ref: "R-100", account_ids: `${ID(1)},${ID(2)}`, subs: "1", account_type: "expense", names: `${ID(3)},none`, source: "invoice,bill",
  words: "50% rent", amount_min: "10000.00", amount_max: "20000.00", currency: "USD", payment_method: "bank_transfer",
  location_id: "none", class_id: ID(4), project_id: ID(5), tag_id: ID(6), created_by: ID(7),
  account_id: ID(8), account_code: "6100", account_codes: "6100,6110", contact_id: "none", leave_out: "closing,opening", moved_cash: "1",
};
/** An address with one filter set (a sub-account needs its account). */
const address = (k: Key): Record<string, string> => ({ ...(k === "subs" ? { account_ids: SAMPLE.account_ids } : {}), [k]: SAMPLE[k] });
const REPORTS = Object.keys(FILTER_REPORTS) as Report[];

describe("the registry and the API", () => {
  it("offers each report exactly the filters the API takes for it", () => {
    const takes = apiTakes();
    expect(Object.keys(takes).sort()).toEqual(REPORTS.map((r) => FILTER_REPORTS[r].api).sort());
    for (const r of REPORTS) expect([...fieldsOf(r)].sort(), r).toEqual([...takes[FILTER_REPORTS[r].api]].sort());
  });

  it("names each transaction list as the list's page and its API do", () => {
    for (const r of Object.keys(TX_REPORTS) as (keyof typeof TX_REPORTS)[]) expect(FILTER_REPORTS[r].api).toBe(TX_REPORTS[r].api);
  });

  it("records every filter with an export or a print, and saves it with every report that can be saved", () => {
    const allowed = php("Http/Controllers/ReportExportController.php").match(/'array:([a-z_0-9,]+)'/)![1].split(",");
    expect(ALL_FILTER_FIELDS.filter((k) => !allowed.includes(k))).toEqual([]);
    const saved = php("Domain/Reports/SavedReports.php").match(/public const FILTERS = \[([^\]]*)\]/)![1];
    for (const r of REPORTS) {
      expect(new RegExp(`'${r}' => '${FILTER_REPORTS[r].api}'`).test(saved), `${r} is saved with its filter`).toBe(FILTER_REPORTS[r].saved);
      expect(Boolean(SAVEABLE[r]), `${r} can be saved`).toBe(FILTER_REPORTS[r].saved);
    }
  });
});

describe("every filter a report takes is carried by all five", () => {
  for (const r of REPORTS) {
    for (const k of fieldsOf(r)) {
      it(`${r}: ${k}`, async () => {
        const q = address(k);
        const want = SAMPLE[k];
        // 1. The page: the address read and sent to the API.
        const f = pickFilters(r, q);
        expect(apiQuery(r, f)[k], "the page").toBe(want);
        // 2. The export: its link carries the page's filters; the file is read again from it and asked of the API.
        const link = new URLSearchParams({ from: "2026-11-01", to: "2026-11-30", ...apiQuery(r, f) });
        const options = exportFilters(r, link);
        expect(options[k], "the export's record").toBe(want);
        await exportRows(r, { from: "2026-11-01", to: "2026-11-30", ...options }, { token: "t", companyId: "c" });
        expect(asked[FILTER_REPORTS[r].api]?.[k], "the export's file").toBe(want);
        // 3. Print: recorded with the filters the page had.
        expect(printFilters(r, apiQuery(r, f))[k], "print").toBe(want);
        // 4. Customize: the filters ride along when the columns change.
        expect(customizeKeep(r, f)[k], "Customize").toBe(want);
        // 5. Saved reports: Save keeps them, and the saved report opens with them.
        if (FILTER_REPORTS[r].saved) {
          const kept = savedFilters(r, apiQuery(r, f));
          expect(kept[k], "Save").toBe(want);
          const form = new FormData();
          for (const [n, v] of Object.entries({ name: "Filtered", report: r, period: "last_month", ...kept })) form.set(n, v);
          expect((savedReportBody(form).options as Record<string, string>)[k], "the saved report's options").toBe(want);
          expect(new URL(savedReportUrl({ report: r, period: "last_month", covers: {}, options: kept }), "https://x").searchParams.get(k), "the saved report opened").toBe(want);
        }
      });
    }
  }
});

describe("pickFilters", () => {
  it("keeps only what a report takes, each in the form the API takes", () => {
    expect(pickFilters("payments-received", { words: "rent", location_id: "none", payment_method: "cash" })).toEqual({ payment_method: "cash" });
    expect(pickFilters("invoice-list", { payment_method: "cash", leave_out: "closing" })).toEqual({});
    expect(pickFilters("general-ledger", { account_ids: "not-an-id", names: `${ID(1)},anyone`, source: "invoice,nothing", tag_id: "x", currency: "usd",
      payment_method: "barter", amount_min: "1e3", amount_max: "-5", location_id: "' OR 1=1" })).toEqual({ names: ID(1), source: "invoice", currency: "USD" });
  });

  it("reads an amount as typed, and a range typed the wrong way round", () => {
    expect(pickFilters("bill-list", { amount_min: "10,000.00", amount_max: " 2 000 " })).toEqual({ amount_min: "2000", amount_max: "10000.00" });
    expect(pickFilters("bill-list", { amount_min: "10.505" })).toEqual({});
  });

  it("reads several ticked choices and an address's comma list alike", () => {
    expect(pickFilters("journal", { names: [ID(1), "none"], source: ["invoice", "bill,invoice"] })).toEqual({ names: `${ID(1)},none`, source: "invoice,bill" });
  });

  it("reads an older link's one customer as the list's Name, and leaves the ledger's line name as it is", () => {
    expect(pickFilters("invoice-list", { contact_id: ID(9) })).toEqual({ names: ID(9) });
    expect(pickFilters("invoice-list", { contact_id: ID(9), names: ID(1) })).toEqual({ names: ID(1) });
    expect(pickFilters("general-ledger", { contact_id: ID(9) })).toEqual({ contact_id: ID(9) });
  });

  it("names the accounts one way, and keeps sub-accounts only with an account", () => {
    expect(pickFilters("general-ledger", { account_ids: ID(1), account_id: ID(2), account_code: "6100", subs: "1" })).toEqual({ account_ids: ID(1), subs: "1" });
    expect(pickFilters("general-ledger", { account_code: "6100", account_codes: "6100,6110" })).toEqual({ account_code: "6100" });
    expect(pickFilters("general-ledger", { subs: "1" })).toEqual({});
  });

  it("cuts typed words to the API's length", () => {
    expect(pickFilters("journal", { words: "x".repeat(150) }).words).toHaveLength(100);
  });
});

describe("chips", () => {
  const names = { accounts: new Map([[ID(1), "6100 Rent"]]), names: new Map([[ID(3), "Abebe Trading"]]), dimensions: new Map([[ID(4), "Retail"]]) };

  it("says each filter in use, one chip per chosen value, and takes only its own away", () => {
    const f = pickFilters("general-ledger", { number: "INV-0012", names: `${ID(3)},none`, amount_min: "10000", account_ids: ID(1), subs: "1", class_id: ID(4), leave_out: "closing" });
    const chips = filterChips(f, names);
    expect(chips.map((c) => c.label)).toEqual(["No. INV-0012", "Account: 6100 Rent", "With sub-accounts", "Name: Abebe Trading", "No name",
      "Amount 10,000.00 or more", "Class: Retail", "Without year-end closing entries"]);
    expect(chips.find((c) => c.label === "No name")!.without.names).toBe(ID(3));
    expect(chips.find((c) => c.label === "Account: 6100 Rent")!.without).not.toHaveProperty("subs");
    expect(chips.find((c) => c.key === "amount")!.without).not.toHaveProperty("amount_min");
  });

  it("says plainly what it cannot name", () => {
    expect(filterChips(pickFilters("payments-made", { names: ID(5), amount_max: "500" })).map((c) => c.label)).toEqual(["Name: one customer or supplier", "Amount up to 500.00"]);
  });

  it("builds the address without a filter, and Clear all, keeping the period and columns", () => {
    const f = pickFilters("payments-received", { names: ID(3), amount_min: "10000" });
    const keep = { range: "this_month", cols: "date,number,amount", names: "ignored" };
    expect(withFilters("/reports/payments-received", keep, filterChips(f)[0].without)).toBe("/reports/payments-received?range=this_month&cols=date%2Cnumber%2Camount&amount_min=10000");
    expect(withFilters("/reports/payments-received", keep, {})).toBe("/reports/payments-received?range=this_month&cols=date%2Cnumber%2Camount");
    expect(filterQuery(f)).toEqual({ names: ID(3), amount_min: "10000" });
  });
});
