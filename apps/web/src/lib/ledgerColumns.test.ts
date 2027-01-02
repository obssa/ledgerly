import { describe, expect, it } from "vitest";
import { chooseColumns } from "./columns";
import { BIN_COLUMNS, BIN_DEFAULTS, GL_DEFAULTS, GL_SCREEN_DEFAULTS, GL_THEIRS, JOURNAL_COLUMNS, JOURNAL_DEFAULTS, STATEMENT_DEFAULTS, STATEMENT_THEIRS, binRow, foreignSide, glRow, journalEntries, statementRow } from "./ledgerColumns";
import { withoutEmpty } from "./columns";
import type { JournalReport } from "./api";

const line = (o: Partial<JournalReport["lines"][number]>): JournalReport["lines"][number] => ({
  line_id: "l", date: "2026-11-02", entry_id: "e1", entry: 7, source_type: "invoice", status: "posted", memo: null, description: null, contact: "Abebe",
  debit: "0.00", credit: "0.00", balance: "0.00", account_id: "a", account_code: "1100", account_name: "Accounts receivable", type: "invoice", number: "INV-1", ...o,
});

describe("their number on a ledger line", () => {
  it("is a standard column of the ledger, the journal and a statement, shown when a line carries one", () => {
    for (const defaults of [GL_DEFAULTS, GL_SCREEN_DEFAULTS, JOURNAL_DEFAULTS, STATEMENT_DEFAULTS] as string[][]) {
      expect(defaults.slice(2, 4), defaults.join(",")).toEqual(["number", "their_reference"]);
    }
    const bill = line({ type: "bill", number: "BILL-0007", their_reference: "R-100" });
    expect(glRow(bill).their_reference).toBe("R-100");
    expect(glRow(line({})).their_reference).toBeNull();
    // Lines as the API gives them: none with their number, the column is left out; one with it, it shows.
    expect(withoutEmpty([...GL_SCREEN_DEFAULTS], [line({}), line({ their_reference: "" })], {}, GL_THEIRS)).not.toContain("their_reference");
    expect(withoutEmpty([...GL_SCREEN_DEFAULTS], [line({}), bill], {}, GL_THEIRS)).toContain("their_reference");
    // A statement's rows, either side.
    const st = { date: "2026-11-02", entry: 7, source_type: "invoice", memo: null, reference: "INV-1", document_id: "d1", debit: "10.00", credit: "0.00", balance: "10.00" };
    const rows = [statementRow(st, 0, false), statementRow({ ...st, their_reference: "PO-4471" }, 1, false)];
    expect(withoutEmpty([...STATEMENT_DEFAULTS], rows.slice(0, 1), {}, STATEMENT_THEIRS)).not.toContain("their_reference");
    expect(withoutEmpty([...STATEMENT_DEFAULTS], rows, {}, STATEMENT_THEIRS)).toContain("their_reference");
    expect(withoutEmpty([...STATEMENT_DEFAULTS], rows.slice(0, 1), { customize: "1" }, STATEMENT_THEIRS)).toContain("their_reference");
  });
});

describe("the journal report", () => {
  it("has the columns with the account in place of the split and balance", () => {
    expect(chooseColumns({}, JOURNAL_COLUMNS, JOURNAL_DEFAULTS).slice(0, 9)).toEqual(["date", "type", "number", "their_reference", "name", "memo", "account", "debit", "credit"]);
    // In the catalogue the account still comes after the name, with their number beside ours.
    expect(JOURNAL_COLUMNS.map((c) => c.key).slice(0, 8)).toEqual(["date", "type", "number", "their_reference", "entry", "memo", "name", "account"]);
    expect(JOURNAL_COLUMNS.map((c) => c.key)).not.toContain("balance");
    expect(JOURNAL_COLUMNS.map((c) => c.key)).not.toContain("split");
  });

  it("puts each entry's lines together with their totals", () => {
    const entries = journalEntries([
      line({ line_id: "1", debit: "1150.00", journal_no: "INV-1" }),
      line({ line_id: "2", account_code: "4000", account_name: "Sales", credit: "1000.00", journal_no: "INV-1" }),
      line({ line_id: "3", account_code: "2200", account_name: "VAT payable", credit: "150.00" }),
      line({ line_id: "4", entry_id: "e2", entry: 8, debit: "50.00" }),
      line({ line_id: "5", entry_id: "e2", entry: 8, credit: "50.00" }),
    ]);
    expect(entries.map((e) => [e.entryId, e.rows.length, e.debits, e.credits])).toEqual([["e1", 3, "1150.00", "1150.00"], ["e2", 2, "50.00", "50.00"]]);
    expect(entries[0].rows[1]).toMatchObject({ account: "4000 Sales", entry: "INV-1", name: "Abebe" });
    // An entry without a journal number of its own (a transfer, a reversal): JE- and the books' number.
    expect(entries[1].rows[0].entry).toBe("JE-8");
  });
});

describe("the Journal no. column", () => {
  it("shows the journal number people see, never the books' own number", () => {
    expect(glRow({ ...line({ journal_no: "JV-1809-001", type: "manual", number: null }) }).entry).toBe("JV-1809-001");
    expect(glRow(line({ journal_no: null })).entry).toBe("JE-7");
    const st = { date: "2026-11-02", entry_id: "e1", entry: 9, source_type: "deposit", memo: null, reference: null, document_id: null, debit: "10.00", credit: "0.00", balance: "10.00" };
    expect(statementRow({ ...st, journal_no: "DEP-4" }, 0, false).entry).toBe("DEP-4");
    expect(statementRow(st, 0, false).entry).toBe("JE-9");
  });
});

describe("the bin card", () => {
  it("names each move's document and keeps the usual defaults", () => {
    expect(chooseColumns({}, BIN_COLUMNS, BIN_DEFAULTS)).toContain("balance_value");
    const r = binRow({ moved_on: "2026-11-03", kind: "sale", reference: "INV-1", qty_in: "0.00", qty_out: "2.00", unit_cost: "50.00", value: "-100.00",
      balance_qty: "8.00", balance_value: "400.00", document_id: "d1", document_type: "invoice", document_number: "INV-1", name: "Abebe", created_by: "Hana" }, 0);
    expect(r).toMatchObject({ document: "Invoice INV-1", name: "Abebe", created_by: "Hana", date: "2026-11-03" });
    expect(binRow({ moved_on: "2026-11-01", kind: "opening", reference: null, qty_in: "10.00", qty_out: "0.00", unit_cost: "50.00", value: "500.00",
      balance_qty: "10.00", balance_value: "500.00" }, 1).document).toBeNull();
  });
});

describe("foreign debit and credit", () => {
  it("splits a signed foreign amount into the Foreign debit and Foreign credit", () => {
    expect(foreignSide("100.00", "debit")).toBe("100.00");
    expect(foreignSide("100.00", "credit")).toBe("");
    expect(foreignSide("-25.50", "credit")).toBe("25.50");
    expect(foreignSide("-25.50", "debit")).toBe("");
    expect(foreignSide("0.00", "debit")).toBe("");
    expect(foreignSide(null, "credit")).toBe("");
  });
  it("shows them by default in the journal and the general ledger, in place of the signed amount", () => {
    expect(JOURNAL_DEFAULTS).toEqual(expect.arrayContaining(["foreign_debit", "foreign_credit"]));
    expect(JOURNAL_DEFAULTS).not.toContain("foreign_amount");
    expect(GL_DEFAULTS).toEqual(expect.arrayContaining(["foreign_debit", "foreign_credit", "foreign_balance"]));
  });
});
