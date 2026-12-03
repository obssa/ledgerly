import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { templateCsv, templateFileName, templateRows, templateXlsx } = await import("./importTemplates");
const { readXlsx, rowsToCsv } = await import("./xlsxRead");
const { IMPORT_KINDS, columnLabel, isTemplateKind, sampleCsv, sampleOf } = await import("./imports");

const KINDS = [...Object.keys(IMPORT_KINDS), "statement"] as (keyof typeof IMPORT_KINDS | "statement")[];

describe("import templates", () => {
  it("has a sample for every import and for a bank statement", () => {
    for (const kind of KINDS) {
      expect(isTemplateKind(kind)).toBe(true);
      const s = sampleOf(kind);
      expect(s.columns.length).toBeGreaterThan(1);
      expect(s.columns.some((c) => c.required)).toBe(true);
      expect(s.rows.length).toBeGreaterThan(0);
      for (const r of s.rows) expect(r).toHaveLength(s.columns.length);
    }
    expect(isTemplateKind("users")).toBe(false);
    expect(isTemplateKind("_about")).toBe(false);
  });

  it("reads back from the Excel file exactly as written: headings, leading zeros, dates", () => {
    for (const kind of KINDS) {
      // Empty cells at the end of a row are not written; the importer reads them as empty all the same.
      const width = sampleOf(kind).columns.length;
      const rows = readXlsx(templateXlsx(kind)).map((r) => [...r, ...Array<string>(width - r.length).fill("")]);
      expect(rows).toEqual(templateRows(kind));
      // What the import page sends the API is the same CSV as the paste-box sample.
      expect(rowsToCsv(rows)).toBe(sampleCsv(kind));
    }
    const customers = readXlsx(templateXlsx("customers"));
    expect(customers[1][1]).toBe("0012345678");   // a TIN keeps its leading zeros
    expect(readXlsx(templateXlsx("open-invoices"))[1][2]).toBe("2026-09-15");
  });

  it("writes the CSV with a byte order mark and the same rows", () => {
    const csv = templateCsv("suppliers");
    expect(csv.startsWith("﻿Name,TIN,Email,Phone")).toBe(true);
    expect(csv.slice(1).trimEnd().split("\r\n")).toEqual(sampleCsv("suppliers").split("\n"));
    expect(templateFileName("open-bills", "xlsx")).toBe("evenbooks-open-bills-template.xlsx");
  });

  it("labels required and optional columns", () => {
    const [name, tin] = sampleOf("customers").columns;
    expect(columnLabel(name)).toBe("Name *: The customer's name, as it will show on invoices");
    expect(columnLabel(tin)).toMatch(/^TIN \(optional\): /);
  });
});
