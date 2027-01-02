import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Account, Dimension } from "./api";
import { JOURNAL_LINE_COLUMNS, MAX_IMPORT_LINES, parseDelimited, readJournalRows, type ImportContext } from "./journalImport";
import { sampleCsv } from "./imports";

const acct = (id: string, code: string, name: string, more: Partial<Account> = {}): Account =>
  ({ id, code, name, type: "expense", subtype: null, system_key: null, currency: null, is_active: true, ...more }) as Account;

const ACCOUNTS: Account[] = [
  acct("bank", "1100", "Bank account", { type: "asset", subtype: "bank" }),
  acct("usd", "1110", "Dollar account", { type: "asset", subtype: "bank", currency: "USD" }),
  acct("stock", "1300", "Inventory", { type: "asset", subtype: "inventory", system_key: "inventory" }),
  acct("ap", "2000", "Accounts payable", { type: "liability", subtype: "payable", system_key: "accounts_payable" }),
  acct("ar", "1200", "Accounts receivable", { type: "asset", subtype: "receivable", system_key: "accounts_receivable" }),
  acct("accrued", "2100", "Accrued expenses", { type: "liability" }),
  acct("rent", "6100", "Rent", {}),
  acct("util", "6200", "Utilities", {}),
  acct("fuel1", "6400", "Fuel", {}),
  acct("fuel2", "6410", "Fuel", {}),
  acct("old", "6900", "Old costs", { is_active: false }),
];
const DIMS: Dimension[] = [
  { id: "c1", kind: "class", code: "RET", name: "Retail", is_active: true },
  { id: "c2", kind: "class", code: "WHS", name: "Wholesale", is_active: true },
  { id: "c3", kind: "class", code: "OLD", name: "Closed", is_active: false },
  { id: "p1", kind: "project", code: "P-01", name: "New roastery", is_active: true },
];
const CTX: ImportContext = {
  accounts: ACCOUNTS, base: "ETB", currency: "ETB", currencies: ["ETB", "USD"],
  names: [{ id: "eeu", name: "Ethiopian Electric Utility", supplier: true }, { id: "abc", name: "ABC Trading", customer: true },
    { id: "d1", name: "Twins", customer: true }, { id: "d2", name: "twins", supplier: true }],
  dimensions: DIMS,
  taxRates: [
    { id: "vat15", code: "VAT15", name: "VAT 15%", kind: "vat", rate: "0.15", effective_from: "2020-01-01", effective_to: null },
    { id: "wht", code: "WHT2", name: "Withholding 2%", kind: "withholding", rate: "0.02", effective_from: "2020-01-01", effective_to: null },
    { id: "tot", code: "TOT2", name: "Turnover 2%", kind: "turnover", rate: "0.02", effective_from: "2020-01-01", effective_to: "2026-01-01" },
  ],
  date: "2026-12-30", prefs: { calendar: "gregorian", dateFormat: "DD/MM/YYYY" },
};
const read = (text: string, ctx: Partial<ImportContext> = {}) => readJournalRows(parseDelimited(text), { ...CTX, ...ctx });
const ok = (text: string, ctx: Partial<ImportContext> = {}) => {
  const r = read(text, ctx);
  if (!r.ok) throw new Error(r.error);
  return r.journal;
};

describe("parseDelimited", () => {
  it("reads commas, semicolons and the tabs a spreadsheet copies", () => {
    expect(parseDelimited("Account,Debit\n6100,\"1,250.00\"\n")).toEqual([["Account", "Debit"], ["6100", "1,250.00"]]);
    expect(parseDelimited("Account;Debit\r\n6100;1250,5")).toEqual([["Account", "Debit"], ["6100", "1250,5"]]);
    expect(parseDelimited("Account\tDebit\tDescription\n6100\t1,250.00\tRent, November")).toEqual([["Account", "Debit", "Description"], ["6100", "1,250.00", "Rent, November"]]);
  });

  it("keeps quotes, separators and line breaks inside a quoted cell, and a quote inside a plain one", () => {
    expect(parseDelimited("\uFEFFa,b\n\"x, \"\"y\"\"\nz\",6\" pipe")).toEqual([["a", "b"], ["x, \"y\"\nz", "6\" pipe"]]);
  });
});

describe("a column the journal entry form does not show", () => {
  const file = "Account,Debit,Credit,Class,Project\n6100,500,,RET,P-01\n1100,,500,,\n";

  it("is read while the form shows it", () => {
    const j = ok(file);
    expect(j.lines[0]).toMatchObject({ account_id: "rent", class_id: "c1", project_id: "p1" });
    expect(j.ignored).toEqual([]);
  });

  it("is not read, and is named with why, once it is turned off", () => {
    const j = ok(file, { off: ["class"] });
    expect(j.lines[0]).toMatchObject({ account_id: "rent", project_id: "p1" });
    expect(j.lines[0].class_id).toBeUndefined();
    expect(j.ignored).toEqual(["Class (turned off for this form under Settings, Forms)"]);
    expect(j.notes).toEqual([]);   // nothing is said about a class it never looked for
  });
});

describe("readJournalRows", () => {
  it("finds each line's account by code, by name or by both, and puts the amount on its side", () => {
    const j = ok("Account,Debit,Credit,Description\n6100,\"25,000\",,November rent\nAccrued expenses,,25000.5,Rent accrued\n6200 - Utilities,(300),,Refund\n6200 Utilities,-40,,\n");
    expect(j.lines.map((l) => [l.account_id, l.debit, l.credit, l.description])).toEqual([
      ["rent", "25,000.00", "", "November rent"],
      ["accrued", "", "25,000.50", "Rent accrued"],
      ["util", "", "300.00", "Refund"],   // a debit below zero is a credit
      ["util", "", "40.00", ""],
    ]);
    expect(j.notes).toEqual([]);
  });

  it("leaves out rows with no amount, and reads the headings under a title", () => {
    const j = ok("Payroll for November\n\nAccount,Debit,Credit\n6100,100,\n,,\nTotal,,\n2100,,100\n");
    expect(j.lines).toHaveLength(2);
  });

  it("leaves blank what it cannot place, and says where", () => {
    const j = ok("Account,Debit,Credit\n9999,10,\nFuel,5,\n1300,1,\n6900,1,\n1110,1,\n6100,abc,\n6100,4,4\n");
    expect(j.lines.map((l) => l.account_id)).toEqual(["", "", "", "", "", "rent", "rent"]);
    expect(j.lines[5].debit).toBe("");
    expect(j.lines[6]).toMatchObject({ debit: "", credit: "" });
    expect(j.notes).toEqual([
      'Line 1 (row 2 of the file): no account "9999" in the chart: choose it, or add it with + Add new.',
      'Line 2 (row 3 of the file): two accounts are named "Fuel": choose the one it is (or use its code in the file).',
      "Line 3 (row 4 of the file): 1300 Inventory is kept by its documents (stock, deposits, retained earnings and the like) and takes no journal line: choose another account.",
      "Line 4 (row 5 of the file): 6900 Old costs is archived: choose another account.",
      "Line 5 (row 6 of the file): 1110 Dollar account is kept in USD: it takes lines only on a journal in USD: choose another account.",
      'Line 6 (row 7 of the file): the debit "abc" is not an amount: type it on the line.',
      "Line 7 (row 8 of the file): it has a debit and a credit: type one of them on the line.",
    ]);
  });

  it("numbers its notes after the lines kept on the form", () => {
    expect(ok("Account,Debit\n9999,1", { firstLine: 4 }).notes[0]).toMatch(/^Line 4 \(row 2 of the file\)/);
  });

  it("names a customer or supplier, the right kind on Accounts receivable or payable, with a due date there", () => {
    const j = ok("Account,Debit,Credit,Name,Due date\n6200,100,,Ethiopian Electric Utility,31/01/2027\n2000,,100,ethiopian electric utility,31/01/2027\n1200,5,,Ethiopian Electric Utility,\n1200,5,,Twins,\n2000,,10,,\n6200,1,,Nobody,\n");
    expect(j.lines[0]).toEqual({ account_id: "util", debit: "100.00", credit: "", description: "", contact_id: "eeu" });   // no due date off the control accounts
    expect(j.lines[1]).toMatchObject({ account_id: "ap", contact_id: "eeu", due_date: "2027-01-31" });
    expect(j.lines[2]).toMatchObject({ account_id: "ar", due_date: "" });
    expect(j.lines[2].contact_id).toBeUndefined();
    expect(j.notes).toEqual([
      "Line 3 (row 4 of the file): Ethiopian Electric Utility is not a customer: a line on Accounts receivable names a customer.",
      'Line 4 (row 5 of the file): two customers or suppliers are named "Twins": choose the one it is.',
      "Line 5 (row 6 of the file): it is on Accounts payable: choose the supplier under Name.",
      'Line 6 (row 7 of the file): no customer or supplier named "Nobody": choose one, or add them first.',
    ]);
  });

  it("finds tax codes in effect on the journal's date, and tracking by code or name", () => {
    const j = ok("Account,Debit,Credit,Tax code,Class,Project\n6100,100,,vat15,wholesale,P-01\n6100,1,,WHT2,Closed,\n6100,1,,TOT2,ret,\n");
    expect(j.lines[0]).toMatchObject({ tax_rate_id: "vat15", class_id: "c2", project_id: "p1" });
    expect(j.lines[2]).toMatchObject({ class_id: "c1" });
    expect(j.lines[2].tax_rate_id).toBeUndefined();
    expect(j.notes).toEqual([
      'Line 2 (row 3 of the file): no tax code "WHT2" is in effect on the journal\'s date: choose the rate on the line.',
      'Line 2 (row 3 of the file): no active class named or coded "Closed": choose it, or add it under Settings, Tracking.',
      'Line 3 (row 4 of the file): no tax code "TOT2" is in effect on the journal\'s date: choose the rate on the line.',
    ]);
    // The file's own date decides which rates were in effect.
    expect(ok("Journal date,Account,Debit,Tax code\n15/06/2025,6100,1,TOT2\n").lines[0].tax_rate_id).toBe("tot");
  });

  it("gives the journal's own date, number, memo, currency and rate when the file has them, and the columns it does not read", () => {
    const j = ok("Journal number,Journal date,Account,Debit,Credit,Memo,Currency,Exchange rate,Colour\nJV-77,30/11/2026,6100,10,,Rent accrued,usd,\"128.5\",red\nJV-77,30/11/2026,2100,,10,,USD,,\n");
    expect(j).toMatchObject({ reference: "JV-77", date: "2026-11-30", memo: "Rent accrued", currency: "USD", fxRate: "128.5", ignored: ["Colour"] });
    expect(ok("Account,Debit,Currency\n6100,1,ETB").currency).toBeUndefined();
    expect(ok("Journal date,Account,Debit\n31/02/2026,6100,1").notes).toEqual(['The journal date "31/02/2026" is not a date: the form keeps its own date.']);
  });

  it("is refused as a whole when the columns, the amounts or the currency are not there, or the file holds several journals", () => {
    const refused = (text: string) => { const r = read(text); return r.ok ? "" : r.error; };
    expect(refused("")).toMatch(/empty/);
    expect(refused("Code,Amount\n6100,1")).toMatch(/^The first line names the columns: "Account"/);
    expect(refused("Account,Debit,Credit\n6100,,\n")).toBe("No row of the file has a debit or a credit.");
    expect(refused("Account,Debit,Currency\n6100,1,GBP")).toMatch(/currency is GBP, which is not one of the company's currencies/);
    const several = read("Journal number,Account,Debit\nJV-1,6100,1\nJV-2,6100,1\njv-1,6100,1\nJV-3,6100,1\nJV-4,6100,1");
    expect(several).toEqual({ ok: false, several: true, error: "The file has 4 journals (JV-1, JV-2, JV-3, …). Import lines brings in one journal's lines: keep one journal's rows, or bring them all in at once with Import journals." });
    expect(read("Journal date,Account,Debit\n30/11/2026,6100,1\n2026-12-01,6100,1")).toMatchObject({ ok: false, several: true, error: expect.stringContaining("2 journals (dated 2026-11-30, 2026-12-01)") });
    const many = `Account,Debit\n${Array.from({ length: MAX_IMPORT_LINES + 1 }, () => "6100,1").join("\n")}`;
    expect(refused(many)).toMatch(/takes up to 500/);
  });

  it("reads the Journal lines template, and one journal of the Journals template, as they come", () => {
    const lines = ok(sampleCsv("journal-lines"), { accounts: [...ACCOUNTS, acct("audit", "6900", "Audit fees")].filter((a) => a.id !== "old"),
      names: [{ id: "addis", name: "Addis Packaging PLC", supplier: true }] });
    expect(lines.lines.map((l) => [l.account_id, l.debit, l.credit, l.contact_id, l.tax_rate_id, l.due_date])).toEqual([
      ["audit", "15,000.00", "", undefined, "vat15", undefined],
      ["ap", "", "17,250.00", "addis", undefined, "2026-12-31"],
    ]);
    expect(lines.notes).toEqual([]);
    // The Journals template holds two journals: one of them comes in, with its number.
    const one = sampleCsv("journals").split("\n").filter((r, i) => i === 0 || r.startsWith("JV-1102")).join("\n");
    expect(ok(one)).toMatchObject({ reference: "JV-1102", date: "2026-11-30", memo: "Utilities accrued" });
  });

  it("reads every heading the Journals import reads", () => {
    const php = readFileSync(join(process.cwd(), "../api/app/Http/Controllers/ImportController.php"), "utf8");
    const block = /JOURNAL_COLUMNS = \[([\s\S]*?)\];/.exec(php)?.[1] ?? "";
    const pairs = [...block.matchAll(/'([a-z_]+)' => '([a-z_]+)'/g)].map((m) => [m[1], m[2]]);
    expect(pairs.length).toBeGreaterThan(30);
    for (const [heading, field] of pairs) expect([heading, JOURNAL_LINE_COLUMNS[heading]]).toEqual([heading, field]);
  });
});
