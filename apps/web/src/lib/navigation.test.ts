import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ADMIN, CREATE, SECTIONS, activeHref, firstPage, locate, pathOf, searchEntries, shownItems } from "./navigation";
import { TX_REPORTS } from "./transactionColumns";

const APP = join(__dirname, "..", "app", "(app)");
/**
 * The page an address opens: a folder of that name, or the dynamic folder that serves it. The only dynamic page the
 * menu links to is /reports/[list], and only for the lists it serves (TX_REPORTS).
 */
const pageExists = (href: string) => {
  const parts = pathOf(href).split("/").filter(Boolean);
  if (existsSync(join(APP, ...parts, "page.tsx"))) return true;
  return parts.length === 2 && parts[0] === "reports" && parts[1] in TX_REPORTS && existsSync(join(APP, "reports", "[list]", "page.tsx"));
};

describe("pages that wait on a setting (153)", () => {
  const sales = SECTIONS.find((s) => s.id === "sales")!.items;
  const hrefs = (items: { href: string }[]) => items.map((i) => i.href);

  it("leaves Delivery notes out of the Sales menu until the company switches them on", () => {
    expect(hrefs(shownItems(sales, {}))).not.toContain("/delivery-notes");
    expect(hrefs(shownItems(sales, { delivery_notes: false }))).not.toContain("/delivery-notes");
    expect(hrefs(shownItems(sales, { delivery_notes: true }))).toContain("/delivery-notes");
    // Every other Sales page stays, in its order.
    expect(hrefs(shownItems(sales, {}))).toEqual(hrefs(sales).filter((h) => h !== "/delivery-notes"));
  });

  it("keeps it while one is open, so a note opened from its sales order still has its tab", () => {
    expect(hrefs(shownItems(sales, {}, "/delivery-notes"))).toContain("/delivery-notes");
    expect(locate("/delivery-notes/abc")?.item.href).toBe("/delivery-notes");
  });

  it("leaves it out of the search too, when the settings are given", () => {
    expect(searchEntries("delivery notes", 12, {}).map((e) => e.href)).not.toContain("/delivery-notes");
    expect(searchEntries("delivery notes", 12, { delivery_notes: true })[0].href).toBe("/delivery-notes");
    expect(searchEntries("dispatch").map((e) => e.href)).toContain("/delivery-notes");   // no settings given: everything
  });
});

describe("navigation", () => {
  it("links only to pages that exist", () => {
    for (const item of [...SECTIONS, ADMIN].flatMap((s) => s.items).filter((i) => !i.soon)) {
      expect(pageExists(item.href), item.href).toBe(true);
    }
    for (const action of CREATE) expect(pageExists(action.href), action.href).toBe(true);
  });

  it("opens each section on its first page", () => {
    expect(firstPage(SECTIONS.find((s) => s.id === "sales")!).href).toBe("/customers");
    expect(firstPage(SECTIONS.find((s) => s.id === "reports")!).href).toBe("/reports");
    expect(firstPage(ADMIN).href).toBe("/settings");
    for (const s of [...SECTIONS, ADMIN].filter((s) => s.items.some((i) => !i.soon))) expect(pageExists(firstPage(s).href), s.id).toBe(true);
  });

  it("splits the settings into tabs, company first and the audit log last", () => {
    expect(ADMIN.items.map((i) => i.label)).toEqual([
      "Company", "Accounting", "Sales", "Forms", "Tracking", "Plan and billing", "Team", "Sign-in security", "Import", "Audit log",
    ]);
  });

  it("lists each page once", () => {
    const hrefs = [...SECTIONS, ADMIN].flatMap((s) => s.items.map((i) => i.href));
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it("places a page under the longest entry it starts with", () => {
    expect(locate("/")?.item.label).toBe("Overview");
    expect(locate("/invoices")?.item.label).toBe("Invoices");
    expect(locate("/invoices/0198-abc")?.item.label).toBe("Invoices");
    expect(locate("/invoices/recurring")?.item.label).toBe("Recurring invoices");
    expect(locate("/invoices/new")?.section.id).toBe("sales");
    expect(locate("/reports/balance-sheet")?.item.label).toBe("Balance sheet");
    expect(locate("/reports/export/pnl")?.item.label).toBe("Profit and loss");
    expect(locate("/settings/team")?.item.label).toBe("Team");
    expect(locate("/settings/accounting")?.item.label).toBe("Accounting");
    expect(locate("/settings/export")?.item.label).toBe("Company");
    expect(locate("/payments-made/new")?.item.label).toBe("Payments made");
    // A prefix of a word is not a match: /payments is not under /payments-made.
    expect(locate("/payments")?.item.label).toBe("Payments received");
    expect(locate("/no-access")).toBeNull();
  });

  it("marks an entry with a query open only on its own query", () => {
    const tax = SECTIONS.find((s) => s.id === "tax")!.items;
    expect(activeHref(tax, "/tax", "")).toBe("/tax");
    expect(activeHref(tax, "/tax", "kind=withholding")).toBe("/tax?kind=withholding");
    expect(activeHref(tax, "/tax", "kind=withholding&from=2026-01-01")).toBe("/tax?kind=withholding");
    expect(activeHref(tax, "/tax", "kind=vat")).toBe("/tax");
    expect(activeHref(tax, "/fixed-assets/tax", "")).toBe("/fixed-assets/tax");
    expect(activeHref(tax, "/tax/rates", "")).toBe("/tax/rates");
    expect(locate("/tax/rates")?.item.label).toBe("Tax rates");
    expect(locate("/einvoicing")?.item.label).toBe("E-invoicing");
  });

  it("finds pages and forms by what people call them", () => {
    expect(searchEntries("trial")[0].href).toBe("/reports/trial-balance");
    expect(searchEntries("vendors")[0].href).toBe("/suppliers");
    expect(searchEntries("new bill")[0].href).toBe("/bills/new");
    expect(searchEntries("p&l")[0].href).toBe("/reports");
    expect(searchEntries("telebirr").map((e) => e.href)).toContain("/banking");
    expect(searchEntries("")).toEqual([]);
    expect(searchEntries("zzzz")).toEqual([]);
  });
});
