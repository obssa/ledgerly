import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const { toXlsx } = await import("./xlsx");
const { cellNumber, readXlsx, rowsToCsv, serialDate, spreadsheetFrom, XlsxError } = await import("./xlsxRead");

describe("reading a workbook", () => {
  it("reads back the first sheet a workbook was written with, text and numbers", () => {
    const book = toXlsx("Journals", [["Date", "Account", "Debit", "Memo"], ["2026-11-12", "6800", "15000", "Audit fee, accrued"], ["2026-11-12", "2100", "", "A & B <ltd>"]]);
    expect(readXlsx(book)).toEqual([["Date", "Account", "Debit", "Memo"], ["2026-11-12", "6800", "15000", "Audit fee, accrued"], ["2026-11-12", "2100", "", "A & B <ltd>"]]);
  });

  it("turns rows into CSV the importers read, quoting what needs it", () => {
    expect(rowsToCsv([["Date", "Memo"], ["2026-11-12", 'Fee, "audit"']])).toBe('Date,Memo\n2026-11-12,"Fee, ""audit"""');
  });

  it("gives an Excel date serial as a date", () => {
    expect(serialDate(46338)).toBe("2026-11-12");
    expect(serialDate(1)).toBe("1899-12-31");
  });

  it("gives an amount as Excel shows it, not the binary number it saves", () => {
    // As Excel saved them in a trial balance exported from another system: refused before as amounts with over 2 decimals.
    expect(["516531693.48000002", "442508759.50999999", "96913846.079999998", "12629579.189999999", "1596208707.2300003"].map(cellNumber))
      .toEqual(["516531693.48", "442508759.51", "96913846.08", "12629579.19", "1596208707.23"]);
    expect(["763808.91", "-41527.5", "0.1", "-0.30000000000000004", "134.523333"].map(cellNumber)).toEqual(["763808.91", "-41527.5", "0.1", "-0.3", "134.523333"]);
  });

  it("writes out an exponent, and leaves whole numbers and text alone", () => {
    expect(["1.0001234567890001E+15", "1E+21", "1.0000000000000001E-2", "1E-7"].map(cellNumber)).toEqual(["1000123456789000", "1000000000000000000000", "0.01", "0.0000001"]);
    expect(["1100", "0", "-5000", "1000123456789012", "0012345678", "#N/A", ""].map(cellNumber)).toEqual(["1100", "0", "-5000", "1000123456789012", "0012345678", "#N/A", ""]);
  });

  it("refuses what is not a workbook, or too large to read", () => {
    expect(() => readXlsx(new TextEncoder().encode("Date,Account\n2026-11-12,6800"))).toThrow(XlsxError);
    expect(() => readXlsx(new Uint8Array(6 * 1024 * 1024))).toThrow(XlsxError);
  });
});

describe("a form's spreadsheet", () => {
  const form = (file: File) => {
    const f = new FormData();
    f.append("file", file);
    return f;
  };

  it("reads an Excel workbook into CSV, and leaves a CSV file to the CSV reader", async () => {
    const book = toXlsx("Statement", [["Date", "Description", "Amount"], ["2026-11-12", "Telebirr from Kaldi", "1150"]]);
    expect(await spreadsheetFrom(form(new File([new Uint8Array(book)], "november.xlsx")))).toEqual({ csv: "Date,Description,Amount\n2026-11-12,Telebirr from Kaldi,1150" });
    expect(await spreadsheetFrom(form(new File(["Date,Amount\n2026-11-12,10"], "november.csv")))).toBeNull();
    expect(await spreadsheetFrom(new FormData())).toBeNull();
  });

  it("says why a damaged workbook is not read", async () => {
    const damaged = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    expect(await spreadsheetFrom(form(new File([damaged], "broken.xlsx")))).toEqual({ error: expect.any(String) });
  });
});
