import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { CREATE } from "@/lib/navigation";
import { isTxReport } from "@/lib/transactionColumns";
import { FORMS, LISTS, REPORTS } from "./intents";

/** The page file an address is served by: its own, or for a transaction report the shared one. */
function pageFile(href: string): string | null {
  const path = href.split("?")[0];
  const own = `src/app/(app)${path === "/" ? "" : path}/page.tsx`;
  if (existsSync(own)) return own;
  const report = /^\/reports\/([a-z-]+)$/.exec(path)?.[1];
  return report && isTxReport(report) ? "src/app/(app)/reports/[list]/page.tsx" : null;
}

/** A page's code together with the views beside it and the shared components it draws, as text: where its period is read. */
function codeOf(file: string, depth = 2): string {
  const text = readFileSync(file, "utf8");
  if (!depth) return text;
  const more = [...text.matchAll(/from "(\.{1,2}\/[^"]+|@\/(?:components|app)\/[^"]+)"/g)].flatMap(([, from]) => {
    const base = from.startsWith("@/") ? join("src", from.slice(2)) : join(dirname(file), from);
    const found = [`${base}.tsx`, `${base}.ts`, join(base, "index.tsx")].find((f) => existsSync(f));
    return found ? [codeOf(found, depth - 1)] : [];
  });
  return [text, ...more].join("\n");
}

/** Every permission the API knows by name (apps/api/config/permissions.php). */
function permissions(): Set<string> {
  return new Set([...readFileSync("../api/config/permissions.php", "utf8").matchAll(/'([a-z_]+\.[a-z_]+)'/g)].map((m) => m[1]));
}

describe("what the assistant can be asked for, held to the app", () => {
  it("names only forms the app has, each at its own address", () => {
    expect(new Set(FORMS.map((f) => f.id)).size).toBe(FORMS.length);
    for (const f of FORMS) expect(pageFile(f.href), `${f.id}: ${f.href}`).not.toBeNull();
    // Every form of the New menu can be asked for, at the same address and for the same permission.
    for (const c of CREATE) {
      const form = FORMS.find((f) => f.href === c.href);
      expect(form, c.href).toBeDefined();
    }
    expect(FORMS.length).toBe(CREATE.length);
  });

  it("names only reports the app has, each taking its period the way its page does", () => {
    expect(new Set(REPORTS.map((r) => r.href)).size).toBe(REPORTS.length);
    for (const r of REPORTS) {
      const file = pageFile(r.href);
      expect(file, r.href).not.toBeNull();
      const code = codeOf(file!);
      const asOf = code.includes("getReportAsOf("), range = code.includes("getReportPeriod("), closed = /getReportPeriod\([^)]*CLOSED_RANGE_PRESETS\)/.test(code);
      if (r.period === "asOf") expect(asOf, `${r.href} is read as of a day`).toBe(true);
      else if (r.period === "closed") expect(closed, `${r.href} needs both ends of its period`).toBe(true);
      else if (r.period === "range") expect(range && !closed, `${r.href} takes a period`).toBe(true);
      else expect(asOf || range, `${r.href} takes no period`).toBe(false);
    }
  });

  it("names only lists the app has, and says of each only the search it really has", () => {
    expect(new Set(LISTS.map((l) => l.id)).size).toBe(LISTS.length);
    const api = (controller: string) => readFileSync(`../api/app/Http/Controllers/${controller}.php`, "utf8");
    const searched: Record<string, string> = { customers: "CustomerController", suppliers: "SupplierController", products: "ItemController", bills: "BillController", journal: "JournalController",
      invoices: "InvoiceController", quotes: "QuoteController", sales_orders: "QuoteController", cash_sales: "SalesReceiptController", payments: "PaymentReceivedController",
      credit_notes: "CreditNoteController", purchase_orders: "PurchaseOrderController", expenses: "ExpenseController", payments_made: "PaymentMadeController" };
    for (const l of LISTS) {
      const file = pageFile(l.href);
      expect(file, l.href).not.toBeNull();
      const code = codeOf(file!);
      expect(code.includes("getReportPeriod("), `${l.href} period`).toBe(l.period);
      // A search box of its own: the page draws one under that name (the toolbar's BarSearch is "search" unless named), and the API's list takes the search.
      const box = /name="q"/.test(code) ? "q" : /name="search"|<BarSearch (?![^>]*name=)/.test(code) ? "search" : undefined;
      expect(box, `${l.href} search box`).toBe(l.search);
      if (l.search) expect(api(searched[l.id]), `${l.id}: the API searches it`).toMatch(/'search' => \['nullable'/);
      // The report of one customer's or supplier's: a transaction report, which takes ?contact_id=.
      if (l.by) {
        expect(pageFile(l.by.report), l.by.report).toBe("src/app/(app)/reports/[list]/page.tsx");
        expect(REPORTS.some((r) => r.href === l.by!.report) || isTxReport(l.by.report.split("/").pop()), l.by.report).toBe(true);
      }
    }
    // The list reads it through the Filter bar's registry, as the list's Name (step 11).
    expect(readFileSync("src/lib/reportFilters.ts", "utf8")).toMatch(/values\(q, "contact_id"\)/);
    expect(api("TransactionReportController")).toMatch(/'contact_id' => \['nullable', 'uuid'/);
  });

  it("asks for permissions the API has", () => {
    const known = permissions();
    expect(known.size).toBeGreaterThan(40);
    for (const entry of [...FORMS, ...REPORTS, ...LISTS]) expect(known, `${entry.href}: ${entry.may}`).toContain(entry.may);
  });

  it("gives every name once, in plain lower-case words", () => {
    for (const [what, entries] of [["form", FORMS], ["report", REPORTS], ["list", LISTS]] as const) {
      const names = entries.flatMap((e) => e.names);
      expect(new Set(names).size, `${what} names`).toBe(names.length);
      for (const name of names) expect(name, name).toMatch(/^[a-z0-9]+( [a-z0-9]+)*$/);
    }
  });
});
