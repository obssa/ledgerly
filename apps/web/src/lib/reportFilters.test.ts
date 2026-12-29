import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import type { TaxWorksheet } from "./api";

/*
 * Step 11, every report since step 12: the reports' Filter bar is one registry (lib/reportFilters.ts). This walks it:
 * the API takes what the registry offers, and every filter a report takes is carried by all five places a report goes
 * (the page's own call to the API, the export, print, Customize and saved reports), so a filter is never on the screen
 * and lost on the way out.
 */

/** What the export asked the API for, by report (report-exports, the API mocked). */
const asked: Record<string, Record<string, unknown>> = {};
/** A mocked report call, once it has noted what it was asked: the export goes no further. */
class Stop extends Error {}
/** A VAT worksheet of November: two sales and a bill, all at 15%. */
const SHEET: TaxWorksheet = {
  kind: "vat", from: "2026-11-01", to: "2026-11-30", currency: "ETB", output_tax: "180.00", input_tax: "60.00", net: "120.00", due: "120.00",
  sales: { taxable: "1200.00", tax: "180.00", rates: [{ code: "VAT15", name: "VAT 15%", rate: "0.15", taxable: "1200.00", tax: "180.00" }], documents: [
    { id: "d1", type: "invoice", number: "INV-0012", date: "2026-11-02", contact: "Abebe Trading", tax_id: "0012345678", taxable: "1000.00", tax: "150.00",
      by_rate: { VAT15: { taxable: "1000.00", tax: "150.00" } } },
    { id: "d2", type: "sales_receipt", number: "CS-3", date: "2026-11-05", contact: "Walk-in", tax_id: null, taxable: "200.00", tax: "30.00",
      by_rate: { VAT15: { taxable: "200.00", tax: "30.00" } } }] },
  purchases: { taxable: "400.00", tax: "60.00", rates: [{ code: "VAT15", name: "VAT 15%", rate: "0.15", taxable: "400.00", tax: "60.00" }], documents: [
    { id: "d3", type: "bill", number: "BILL-7", reference: "R-100", date: "2026-11-03", contact: "Selam Rent", tax_id: "0098765432", taxable: "400.00", tax: "60.00",
      by_rate: { VAT15: { taxable: "400.00", tax: "60.00" } } }] },
  other: { output: "0.00", input: "0.00", entries: [] },
} as unknown as TaxWorksheet;

vi.mock("server-only", () => ({}));
vi.mock("./api", async (original) => {
  const real = await original<typeof import("./api")>();
  const keep = (name: string) => (q: Record<string, unknown>) => { asked[name] = q; };
  /** A report the walk only needs the question of. */
  const stop = (name: string, q: Record<string, unknown>) => { keep(name)(q); throw new Stop(); };
  return { ...real, ledgerly: { ...real.ledgerly,
    generalLedger: async (q: Record<string, unknown>) => { keep("general-ledger")(q); return { from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, accounts: [] }; },
    journalReport: async (q: Record<string, unknown>) => { keep("journal")(q); return { from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, lines: [] }; },
    transactionReport: async (q: Record<string, unknown>) => { keep(String(q.report))(q); return { report: q.report, from: "2026-11-01", to: "2026-11-30", currency: "ETB", truncated: false, rows: [] }; },
    trialBalance: async (_d: string, _c: unknown, q: Record<string, unknown>) => stop("trial-balance", q),
    trialBalancePeriod: async (_r: unknown, _c: unknown, q: Record<string, unknown>) => stop("trial-balance", q),
    balanceSheet: async (_d: string, _c: unknown, q: Record<string, unknown>) => stop("balance-sheet", q),
    profitAndLoss: async (q: Record<string, unknown>) => stop("profit-and-loss", q),
    profitAndLossColumns: async (q: Record<string, unknown>) => stop("profit-and-loss", q),
    cashFlow: async (q: Record<string, unknown>) => stop("cash-flow", q),
    directCashFlow: async (q: Record<string, unknown>) => stop("cash-flow", q),
    changesInEquity: async (q: Record<string, unknown>) => stop("changes-in-equity", q),
    arAgeing: async (_d: string, _c: unknown, _p: unknown, q: Record<string, unknown>) => stop("ar-ageing", q),
    apAgeing: async (_d: string, _c: unknown, _p: unknown, q: Record<string, unknown>) => stop("ap-ageing", q),
    customerStatement: async (_id: string, q: Record<string, unknown>) => stop("customer-statement", q),
    supplierStatement: async (_id: string, q: Record<string, unknown>) => stop("supplier-statement", q),
    realizedGains: async (q: Record<string, unknown>) => stop("realized-gains", q),
    documentAnalysis: async (side: string, q: Record<string, unknown>) => stop(side, q),
    stockMovement: async (q: Record<string, unknown>) => stop("stock-movement", q),
    stockAgeing: async (q: Record<string, unknown>) => stop("stock-ageing", q),
    inventoryValuation: async (_d: string, _c: unknown, q: Record<string, unknown>) => stop("inventory-valuation", q),
    tagReport: async (_f: string, _t: string, _c: unknown, q: Record<string, unknown>) => stop("by-tag", q),
    profitByDimension: async (q: Record<string, unknown>) => stop("profit-by-dimension", q),
    customReport: async (q: Record<string, unknown>) => stop("custom", q),
    budgetVsActuals: async (q: Record<string, unknown>) => stop("budget-vs-actuals", q),
    auditLog: async (q: Record<string, unknown>) => stop(q.group === "document_changes" ? "changes" : "audit-log", q),
    taxWorksheet: async (q: Record<string, unknown>) => { keep("tax-worksheet")(q); return SHEET; },
  } };
});

const { exportRows } = await import("./report-exports");
type Exportable = Parameters<typeof exportRows>[0];
const { savedReportBody, savedReportUrl, SAVEABLE } = await import("./saved-reports");
const { optionWords } = await import("./savedReportWords");
const { TX_REPORTS } = await import("./transactionColumns");
const { taxDocuments, matchCleared, matchWithholding, matchWithholdingLines } = await import("./taxDrill");
const {
  ALL_FILTER_FIELDS, FILTER_REPORTS, apiQuery, customizeKeep, exportFilters, fieldsOf, filterChips, filterFields, filterQuery, filterReport, pickFilters, printFilters,
  savedFilters, withFilters,
} = await import("./reportFilters");
type Key = (typeof ALL_FILTER_FIELDS)[number];
type Report = keyof typeof FILTER_REPORTS;

const API = fileURLToPath(new URL("../../../api/app/", import.meta.url));
// A working copy on Windows has CRLF line ends.
const php = (path: string) => readFileSync(`${API}${path}`, "utf8").replace(/\r\n/g, "\n");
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
  payment_method_id: "a1b2c3d4-0000-4000-8000-00000000abcd",
  location_id: "none", class_id: ID(4), project_id: ID(5), tag_id: ID(6), created_by: ID(7),
  account_from: "6000", account_to: "6999", item_id: ID(10), warehouse_id: ID(11), salesperson_id: ID(12), side: "sales", rate: "VAT15", party: "Abebe",
  account_id: ID(8), account_code: "6100", account_codes: "6100,6110", contact_id: "none", leave_out: "closing,opening", moved_cash: "1",
};
/** A report that takes a name or a location by its id only (ReportFilter::NO_NONE) is given ids. */
const sample = (r: Report, k: Key): string => (filterReport(r).none ? SAMPLE[k] : k === "names" ? ID(3) : k === "location_id" ? ID(13) : SAMPLE[k]);
/** An address with one filter set (a sub-account needs its account). */
const address = (r: Report, k: Key): Record<string, string> => ({ ...(k === "subs" ? { account_ids: SAMPLE.account_ids } : {}), [k]: sample(r, k) });
const REPORTS = Object.keys(FILTER_REPORTS) as Report[];
const API_REPORTS = REPORTS.filter((r) => FILTER_REPORTS[r].api !== null);

describe("the registry and the API", () => {
  it("offers each report exactly the filters the API takes for it", () => {
    const takes = apiTakes();
    expect(Object.keys(takes).sort()).toEqual(API_REPORTS.map((r) => FILTER_REPORTS[r].api).sort());
    for (const r of API_REPORTS) expect([...fieldsOf(r)].sort(), r).toEqual([...takes[FILTER_REPORTS[r].api!]].sort());
  });

  it("names each transaction list as the list's page and its API do", () => {
    for (const r of Object.keys(TX_REPORTS) as (keyof typeof TX_REPORTS)[]) expect(FILTER_REPORTS[r].api).toBe(TX_REPORTS[r].api);
  });

  it("takes no name or location of \"none\" where the API takes ids only", () => {
    const src = php("Domain/Reports/ReportFilter.php");
    const noNone = quoted(src.match(/public const NO_NONE = \[([^\]]*)\]/)![1]);
    expect(REPORTS.filter((r) => !filterReport(r).none).map((r) => FILTER_REPORTS[r].api).sort()).toEqual([...noNone].sort());
  });

  it("records every filter with an export or a print, and saves it with every report that can be saved", () => {
    const allowed = php("Http/Controllers/ReportExportController.php").match(/'array:([a-z_0-9,]+)'/)![1].split(",");
    expect(ALL_FILTER_FIELDS.filter((k) => !allowed.includes(k))).toEqual([]);
    const exportable = quoted(php("Http/Controllers/ReportExportController.php").match(/public const REPORTS = \[([^\]]*)\]/)![1]);
    const saved = php("Domain/Reports/SavedReports.php").match(/public const FILTERS = \[([^\]]*)\]/)![1];
    for (const r of REPORTS) {
      expect(new RegExp(`'${r}' => '${FILTER_REPORTS[r].api}'`).test(saved), `${r} is saved with its filter`).toBe(FILTER_REPORTS[r].saved);
      expect(Boolean(SAVEABLE[r]), `${r} can be saved`).toBe(FILTER_REPORTS[r].saved);
      expect(exportable.includes(r), `${r} is exported`).toBe(filterReport(r).export);
    }
  });
});

describe("every filter a report takes is carried by all five", () => {
  for (const r of REPORTS) {
    for (const k of fieldsOf(r)) {
      it(`${r}: ${k}`, async () => {
        const q = address(r, k);
        const want = sample(r, k);
        const api = FILTER_REPORTS[r].api;
        // 1. The page: the address read and sent to the API.
        const f = pickFilters(r, q);
        expect(apiQuery(r, f)[k], "the page").toBe(want);
        if (filterReport(r).export) {
          // 2. The export: its link carries the page's filters; the file is read again from it and asked of the API.
          const link = new URLSearchParams({ from: "2026-11-01", to: "2026-11-30", ...apiQuery(r, f) });
          const options = exportFilters(r, link);
          expect(options[k], "the export's record").toBe(want);
          delete asked[api ?? r];
          // A statement is of one customer or supplier, the page's own.
          const own = filterReport(r).own.includes("contact_id") ? { contact_id: ID(9) } : {};
          await exportRows(r as Exportable, { from: "2026-11-01", to: "2026-11-30", ...own, ...options }, { token: "t", companyId: "c" })
            .catch((e: unknown) => { if (!(e instanceof Stop)) throw e; });
          // The tax worksheet is filtered in the web: its own test below.
          if (api) expect(asked[api]?.[k], "the export's file").toBe(want);
          // 3. Print: recorded with the filters the page had.
          expect(printFilters(r, apiQuery(r, f))[k], "print").toBe(want);
        }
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

describe("step 12: the reports' own filters", () => {
  it("never takes a statement's or ageing's own customer as a filter, and the export keeps it", () => {
    for (const r of ["customer-statement", "supplier-statement", "ar-ageing", "ap-ageing"] as const) {
      expect(pickFilters(r, { contact_id: ID(9) }), r).toEqual({});
      expect(filterFields(r), r).not.toContain("contact_id");
    }
    expect(filterFields("general-ledger")).toContain("contact_id");
  });

  it("offers the statements, the ageing, sales and purchases no \"none\"", () => {
    expect(pickFilters("trial-balance", { location_id: "none", class_id: ID(4) })).toEqual({ class_id: ID(4) });
    expect(pickFilters("ar-ageing", { names: `none,${ID(3)}` })).toEqual({ names: ID(3) });
    expect(pickFilters("custom", { location_id: "none" })).toEqual({ location_id: "none" });
  });

  it("reads a range of account codes, swapped when typed the wrong way round", () => {
    expect(pickFilters("balance-sheet", { account_from: "6999", account_to: "6000" })).toEqual({ account_from: "6000", account_to: "6999" });
    expect(pickFilters("balance-sheet", { account_from: "60 00; drop" })).toEqual({});
    expect(filterChips(pickFilters("profit-and-loss", { account_from: "6000", account_to: "6999" })).map((c) => c.label)).toEqual(["Accounts 6000 to 6999"]);
    expect(filterChips(pickFilters("profit-and-loss", { account_from: "6000" })).map((c) => c.label)).toEqual(["Accounts from 6000"]);
  });

  it("names the item, warehouse and salesperson, and lowercases their ids", () => {
    const f = pickFilters("sales", { item_id: ID(10).toUpperCase(), salesperson_id: ID(12) });
    expect(f).toEqual({ item_id: ID(10), salesperson_id: ID(12) });
    expect(filterChips(f, { items: new Map([[ID(10), "Roasted coffee 1 kg (RC-1K)"]]), people: new Map([[ID(12), "Hana"]]) }).map((c) => c.label))
      .toEqual(["Item: Roasted coffee 1 kg (RC-1K)", "Salesperson: Hana"]);
    expect(pickFilters("purchases", { salesperson_id: ID(12) })).toEqual({});
    expect(filterChips(pickFilters("stock-ageing", { warehouse_id: ID(11) })).map((c) => c.label)).toEqual(["Warehouse: one warehouse"]);
  });

  it("says a tax worksheet's side and rate, and a rate alone is on both sides", () => {
    const rates = new Map([["VAT15", "VAT 15%"]]);
    expect(filterChips(pickFilters("tax-worksheet", { side: "sales", rate: "VAT15" }), { rates }).map((c) => c.label)).toEqual(["Sales at VAT 15%"]);
    expect(filterChips(pickFilters("tax-worksheet", { side: "purchases" }), { rates }).map((c) => c.label)).toEqual(["Purchase documents only"]);
    expect(filterChips(pickFilters("tax-worksheet", { rate: "VAT15", party: "Abebe" }), { rates }).map((c) => c.label)).toEqual(["At VAT 15%", "Name or TIN: “Abebe”"]);
    expect(pickFilters("tax-worksheet", { side: "both" })).toEqual({});
  });
});

describe("the tax worksheet's Filter (in the web, page and file alike)", () => {
  const list = (side: "sales" | "purchases", q: Record<string, string>) => taxDocuments(SHEET, side, pickFilters("tax-worksheet", q)).rows.map((d) => d.number);

  it("keeps the documents of a name or TIN, and of a number or their reference", () => {
    expect(list("sales", { party: "abebe" })).toEqual(["INV-0012"]);
    expect(list("purchases", { party: "abebe" })).toEqual([]);
    expect(list("purchases", { party: "00987" })).toEqual(["BILL-7"]);
    expect(list("sales", { number: "inv-0012" })).toEqual(["INV-0012"]);
    expect(list("sales", { number: "INV-001" })).toEqual([]);
    expect(list("purchases", { number: "r-100" })).toEqual(["BILL-7"]);
  });

  it("shows one side's documents only, and a rate on both sides when no side is chosen", () => {
    expect(taxDocuments(SHEET, "sales", pickFilters("tax-worksheet", { side: "purchases" })).shown).toBe(false);
    expect(list("purchases", { side: "purchases" })).toEqual(["BILL-7"]);
    expect(list("sales", { rate: "VAT15" })).toEqual(["INV-0012", "CS-3"]);
    expect(list("purchases", { rate: "VAT15" })).toEqual(["BILL-7"]);
  });

  it("exports the documents shown, each list ending in its own total; the figures stay the return's", async () => {
    const { rows } = await exportRows("tax-worksheet", { from: "2026-11-01", to: "2026-11-30", party: "Abebe" }, { token: "t", companyId: "c" });
    expect(rows).toContainEqual(["Output VAT (sales)", null, null, null, null, null, null, "180.00", null]);
    expect(rows).toContainEqual(["Sales", "2026-11-02", "Invoice INV-0012", null, "Abebe Trading", "0012345678", "1000.00", "150.00", "1150.00"]);
    expect(rows.some((r) => r[2] === "Cash sale CS-3")).toBe(false);
    expect(rows).toContainEqual(["Total sales documents", null, null, null, null, null, "1000.00", "150.00", "1150.00"]);
    expect(rows).toContainEqual(["Total purchases documents", null, null, null, null, null, "0.00", "0.00", "0.00"]);
  });

  it("narrows the payments with tax withheld by name, TIN or certificate, with their totals", () => {
    const reg = { gross: "3000.00", base: "2600.00", tax: "60.00", payments: [
      { id: "p1", date: "2026-11-04", contact: "Selam Rent", tax_id: "0098765432", reference: null, certificate: "WHT-1", gross: "1150.00", base: "1000.00", withheld: "20.00" },
      { id: "p2", date: "2026-11-09", contact: "Tsehay Paper", tax_id: null, reference: "TP-9", certificate: "WHT-2", gross: "1850.00", base: "1600.00", withheld: "40.00" }] };
    expect(matchWithholding(reg, { party: "selam" })).toEqual({ payments: [reg.payments[0]], gross: "1150.00", base: "1000.00", tax: "20.00" });
    expect(matchWithholding(reg, { number: "wht-2" }).payments.map((x) => x.id)).toEqual(["p2"]);
    expect(matchWithholding(reg, {})).toBe(reg);
  });

  it("narrows the lines that paid the authority or paid in advance by name or number, and the clearings by number only", () => {
    const lines = { total: "350.00", lines: [
      { id: "d1", type: "expense", number: "EXP-4", date: "2026-11-05", contact: "Revenue office", reference: "RCPT-77", amount: "300.00" },
      { id: "d2", type: "bill", number: "BILL-9", date: "2026-11-20", contact: "Customs", reference: null, amount: "50.00" }] };
    expect(matchWithholdingLines(lines, { party: "customs" })).toEqual({ lines: [lines.lines[1]], total: "50.00" });
    expect(matchWithholdingLines(lines, { number: "exp-4" }).lines.map((l) => l.id)).toEqual(["d1"]);
    expect(matchWithholdingLines(lines, { number: "rcpt" }).total).toBe("300.00");
    expect(matchWithholdingLines(lines, {})).toBe(lines);
    const cleared = { total: "80.00", rows: [
      { id: "j1", number: 41, display_number: "JE-41", date: "2026-11-28", memo: "Used against profit tax", amount: "100.00", undoing: false, undone: true },
      { id: "j2", number: 42, display_number: null, date: "2026-11-29", memo: null, amount: "-20.00", undoing: true, undone: false }] };
    expect(matchCleared(cleared, { number: "je-41" })).toEqual({ rows: [cleared.rows[0]], total: "100.00" });
    expect(matchCleared(cleared, { number: "42" }).total).toBe("-20.00");
    expect(matchCleared(cleared, { party: "selam" })).toEqual({ rows: [], total: "0.00" });
    expect(matchCleared(cleared, {})).toBe(cleared);
  });
});

describe("a saved report's options in words", () => {
  const names = { dimensions: new Map([[ID(4), "Retail"]]), warehouses: new Map([[ID(11), "Main store"]]) };

  it("says the Filter as its chips do, then the report's own options, never a key or an id", () => {
    const words = optionWords("trial-balance", { rows: "non_zero", codes: "hide", account_from: "6000", account_to: "6999", class_id: ID(4), c1: "previous_year" }, names);
    expect(words).toEqual(expect.arrayContaining(["Accounts 6000 to 6999", "Class: Retail", "Accounts with a balance", "Account codes hidden", "Compared with another period"]));
    expect(words).toHaveLength(5);
    expect(optionWords("stock-ageing", { warehouse_id: ID(11) }, names)).toEqual(["Warehouse: Main store"]);
    expect(optionWords("sales", { group: "contact" })).toEqual(["By customer"]);
    expect(optionWords("purchases", { group: "item" })).toEqual(["By item"]);
    expect(optionWords("custom", { rows: "contact", columns: "month", measure: "net" })).toEqual(["Rows: Customer or supplier", "Columns: each month", "Measure: debits less credits"]);
    for (const w of optionWords("profit-and-loss", { by: "month", pct: "1", basis: "cash", location_id: ID(14) })) expect(w).not.toMatch(/_|[0-9a-f]{8}-/);
  });
});

describe("pickFilters", () => {
  it("keeps only what a report takes, each in the form the API takes", () => {
    expect(pickFilters("payments-received", { words: "rent", location_id: "none", payment_method: "cash" })).toEqual({ payment_method: "cash" });
    expect(pickFilters("invoice-list", { payment_method: "cash", leave_out: "closing" })).toEqual({});
    expect(pickFilters("general-ledger", { account_ids: "not-an-id", names: `${ID(1)},anyone`, source: "invoice,nothing", tag_id: "x", currency: "usd",
      payment_method: "barter", amount_min: "1e3", amount_max: "-5", location_id: "' OR 1=1" })).toEqual({ names: ID(1), source: "invoice", currency: "USD" });
  });

  it("takes one of the company's payment methods by its id, and names it on its chip (173)", () => {
    const telebirr = "a1b2c3d4-0000-4000-8000-00000000abcd";
    expect(pickFilters("payments-made", { payment_method_id: telebirr.toUpperCase() })).toEqual({ payment_method_id: telebirr });
    expect(pickFilters("general-ledger", { payment_method_id: "cash" })).toEqual({});
    expect(pickFilters("invoice-list", { payment_method_id: telebirr })).toEqual({});
    expect(filterChips({ payment_method_id: telebirr }, { methods: new Map([[telebirr, "Telebirr business"]]) }).map((c) => c.label)).toEqual(["Method: Telebirr business"]);
    expect(filterChips({ payment_method_id: telebirr }).map((c) => c.label)).toEqual(["Method: one method"]);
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
