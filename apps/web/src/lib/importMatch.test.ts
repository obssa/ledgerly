import { describe, expect, it } from "vitest";
import { delimiterOf, headingsOf, normalizeHeading, rewriteHeadings, suggestFields } from "./importMatch";
import { sampleCsv, sampleRows } from "./imports";

describe("importMatch", () => {
  it("reads headings as written, with quotes and semicolons", () => {
    expect(headingsOf('\uFEFFCust Name,"Inv, no",Date\nKaldi,1,2026-06-15\n')).toEqual(["Cust Name", "Inv, no", "Date"]);
    expect(headingsOf("Name;Email\r\nA;b@c.test")).toEqual(["Name", "Email"]);
    expect(delimiterOf("a;b;c,d")).toBe(";");
  });
  it("normalises as the importer does", () => {
    expect(normalizeHeading(" Due-Date ")).toBe("due_date");
    expect(normalizeHeading("Payment terms days")).toBe("payment_terms_days");
  });
  it("rewrites only the heading line", () => {
    const csv = 'Cust Name,"Inv, no",Date\n"Kaldi, Bole",1,15/06/2026\n';
    expect(rewriteHeadings(csv, ["customer", "number", "date"])).toBe('customer,number,date\n"Kaldi, Bole",1,15/06/2026\n');
    expect(rewriteHeadings("A;B\r\n1;2", ["name", ""])).toBe("name;\n1;2");
  });
  it("suggests the field each heading is read as", () => {
    expect(suggestFields(["Customer name", "Whatever", "Amount due"], { customer_name: "contact", amount_due: "amount" })).toEqual(["contact", null, "amount"]);
  });
});

describe("samples in the company's date format", () => {
  it("writes date columns as the company writes them, and stored dates without prefs", () => {
    const iso = sampleRows("open-invoices")[0];
    const us = sampleRows("open-invoices", { calendar: "gregorian", dateFormat: "MM/DD/YYYY" })[0];
    const day = iso.findIndex((c) => /^\d{4}-\d{2}-\d{2}$/.test(c));
    expect(day).toBeGreaterThanOrEqual(0);
    const [y, m, d] = iso[day].split("-");
    expect(us[day]).toBe(`${m}/${d}/${y}`);
    expect(sampleCsv("open-invoices", { calendar: "gregorian", dateFormat: "DD/MM/YYYY" })).toContain(`${d}/${m}/${y}`);
  });
  it("keeps a bank statement's dates Gregorian for a company on the Ethiopian calendar", () => {
    const iso = sampleRows("statement")[0];
    const et = sampleRows("statement", { calendar: "ethiopian", dateFormat: "DD/MM/YYYY" })[0];
    const day = iso.findIndex((c) => /^\d{4}-\d{2}-\d{2}$/.test(c));
    const [y, m, d] = iso[day].split("-");
    expect(et[day]).toBe(`${d}/${m}/${y}`);
  });
});
