import { describe, expect, it } from "vitest";
import { IMPORT_WORDS, importFileProblem, importKind, importSummary, type ImportResult } from "./imports";
import { MAX_STATEMENT_BYTES, MAX_WORKBOOK_BYTES, textFrom } from "./statements";

const result = (over: Partial<ImportResult>): ImportResult => ({ kind: "customers", checked: true, rows: 3, added: 0, errors: [], columns: ["name"], ignored_columns: [], ...over });

describe("importFileProblem", () => {
  it("says before sending what the import would refuse, in the import's own words", () => {
    expect(importFileProblem({ name: "customers.csv", type: "text/csv", size: MAX_STATEMENT_BYTES })).toBeNull();
    expect(importFileProblem({ name: "customers.csv", type: "application/vnd.ms-excel", size: MAX_STATEMENT_BYTES + 1 })).toBe(IMPORT_WORDS.fileTooLarge);
    expect(importFileProblem({ name: "customers.xlsx", type: "", size: MAX_WORKBOOK_BYTES })).toBeNull();
    expect(importFileProblem({ name: "customers.xlsx", type: "", size: MAX_WORKBOOK_BYTES + 1 })).toBe(IMPORT_WORDS.workbookTooLarge);
  });
});

describe("imports", () => {
  it("reads only a known kind", () => {
    expect(importKind("items")).toBe("items");
    expect(importKind("users")).toBe("customers");
  });
  it("names the chart and opening balances", () => {
    expect(importKind("accounts")).toBe("accounts");
    expect(importKind("opening-balances")).toBe("opening-balances");
    expect(importSummary(result({ kind: "accounts", checked: false, added: 2, skipped: ["1110"] }))).toBe("2 accounts added. 1 already in the chart, left as they are (1110).");
    expect(importSummary(result({ kind: "opening-balances", checked: false, added: 2 }))).toBe("Opening balances entered: 2 accounts.");
    expect(importSummary(result({ kind: "accounts", checked: false, added: 3, left_out: [{ row: 5, name: "Dashen current", reason: "Left out: a bank account: open it under Banking." }] })))
      .toBe("3 accounts added. 1 left out: they belong elsewhere here (listed below).");
    expect(importSummary(result({ kind: "open-bills", checked: false, added: 4 }))).toBe("4 open bills brought in.");
  });
  it("names bank accounts, stock on hand and fixed assets", () => {
    expect(importKind("bank-accounts")).toBe("bank-accounts");
    expect(importSummary(result({ kind: "bank-accounts", checked: false, added: 2, skipped: ["Petty cash"] }))).toBe("2 bank and cash accounts added. 1 already open, left as they are (Petty cash).");
    expect(importSummary(result({ kind: "stock-on-hand", rows: 3 }))).toBe("All 3 lines are fine. Import them to enter the stock on hand.");
    expect(importSummary(result({ kind: "stock-on-hand", checked: false, added: 3 }))).toBe("Stock on hand entered: 3 lines.");
    expect(importSummary(result({ kind: "fixed-assets", checked: false, added: 2 }))).toBe("2 fixed assets registered.");
  });
  it("says what happened", () => {
    expect(importSummary(result({}))).toBe("All 3 rows are fine. Import them to add the customers.");
    expect(importSummary(result({ checked: false, added: 3 }))).toBe("3 customers added.");
    expect(importSummary(result({ checked: false, errors: [{ row: 3, name: "Tomoca", messages: ["The email field must be a valid email address."] }] })))
      .toBe("1 of 3 rows need a fix; nothing was added. Correct the file and try again.");
  });
});

describe("the import page's messages", () => {
  it("speak of the import, not of a bank statement", async () => {
    const empty = await textFrom(new FormData(), IMPORT_WORDS);
    expect(empty).toEqual({ error: IMPORT_WORDS.missing });
    const big = new FormData();
    big.set("csv", "x".repeat(MAX_STATEMENT_BYTES + 1));
    expect(await textFrom(big, IMPORT_WORDS)).toEqual({ error: IMPORT_WORDS.pastedTooLarge });
    for (const text of Object.values(IMPORT_WORDS)) expect(text).not.toMatch(/statement|bank|wallet|month|MT940/i);
  });

  it("keep the rows that were pasted", async () => {
    const form = new FormData();
    form.set("csv", "Name,Phone\nAbebe Kebede,0911000000");
    expect(await textFrom(form, IMPORT_WORDS)).toEqual({ csv: "Name,Phone\nAbebe Kebede,0911000000" });
  });
});
