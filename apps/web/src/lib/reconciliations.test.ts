import { describe, expect, it } from "vitest";
import type { Reconciliation, ReconciliationChange, ReconciliationRow } from "./api";
import { SEARCH_INDEX, SECTIONS, locate, searchEntries } from "./navigation";
import { CHANGE_KIND, RECONCILIATIONS, RECONCILIATION_CHANGES, changedSummary, isChangeKind, isReconciliationStatus, isoMoment, reconcileHref,
  reconciliationChangeRows, reconciliationChangesHref, reconciliationHref, reconciliationListRows, reconciliationReportRows, reconciliationsHref } from "./reconciliations";

const report: Reconciliation = {
  id: "r1", account_id: "a1", status: "completed", statement_date: "2026-11-08", opening_balance: "0.00", ending_balance: "1225.00",
  completed_at: "2026-11-09 07:15:09.123+00", undone_at: null, undo_reason: null,
  account: { id: "a1", code: "1010", name: "Main bank", currency: "ETB" }, can: { reconcile: true }, lines: null,
  opening: "0.00", ending: "1225.00", cleared_in: "1350.00", cleared_out: "125.00", outstanding_total: "-40.10", book_balance: "1184.90", completed_by: "Hana",
  cleared: [
    { date: "2026-11-01", entry: 1, source_type: "journal", memo: "Opening cash", contact: null, amount: "1300.00", on_statement: false },
    { date: "2026-11-03", entry: 4, source_type: "payment", type: "payment_in", number: "PAY-7", memo: null, contact: "Selam Cafe", amount: "50.00", on_statement: true },
    { date: "2026-11-05", entry: 6, source_type: "expense", memo: "Fuel", contact: "Total", amount: "-125.00", on_statement: true },
  ],
  outstanding: [
    { date: "2026-11-07", entry: 9, source_type: "payment", number: "CHQ-12", memo: "Cheque not yet presented", contact: "Landlord", amount: "-40.10", on_statement: false },
  ],
};

describe("reconciliation report rows", () => {
  const rows = reconciliationReportRows(report);
  const value = (label: string) => rows.find((r) => r[0] === label)?.[1];

  it("opens with the summary the page shows", () => {
    expect(value("Account")).toBe("1010 Main bank");
    expect(value("Currency")).toBe("ETB");
    expect(value("Statement ends")).toBe("2026-11-08");
    expect(value("Status")).toBe("Reconciled");
    expect(value("Opening balance")).toBe("0.00");
    expect(value("Cleared in")).toBe("1350.00");
    expect(value("Cleared out")).toBe("125.00");
    expect(value("Statement ending balance")).toBe("1225.00");
    expect(value("Not yet on the statement")).toBe("-40.10");
    expect(value("Balance in the books")).toBe("1184.90");
    expect(value("Completed by")).toBe("Hana");
    expect(value("Completed on")).toBe("2026-11-09T07:15:09.123+00:00");
    expect(rows.some((r) => r[0] === "Undone on")).toBe(false);
  });

  it("lists what cleared and what is not yet on the statement, each with its total, amounts as text", () => {
    const cleared = rows.findIndex((r) => r[0] === "Cleared (3)");
    expect(rows[cleared + 1]).toEqual(["Date", "Type", "No.", "What", "Who", "Amount"]);
    expect(rows[cleared + 2]).toEqual(["2026-11-01", expect.any(String), "JE-1", "Opening cash", null, "1300.00"]);
    expect(rows[cleared + 3].slice(2)).toEqual(["PAY-7", null, "Selam Cafe", "50.00"]);
    expect(rows[cleared + 5]).toEqual(["Total cleared", null, null, null, null, "1225.00"]);
    const open = rows.findIndex((r) => r[0] === "In the books, not yet on the statement (1)");
    expect(rows[open + 2].slice(2)).toEqual(["CHQ-12", "Cheque not yet presented", "Landlord", "-40.10"]);
    expect(rows.at(-1)).toEqual(["Total not yet on the statement", null, null, null, null, "-40.10"]);
    for (const r of rows) for (const c of r) expect(typeof c === "number").toBe(false);
  });

  it("says when and why an undone one was undone", () => {
    const undone = reconciliationReportRows({ ...report, status: "undone", undone_at: "2026-11-10 08:00:00+00", undo_reason: "Wrong statement" });
    expect(undone.find((r) => r[0] === "Status")?.[1]).toBe("Undone");
    expect(undone.find((r) => r[0] === "Undone on")?.[1]).toBe("2026-11-10T08:00:00+00:00");
    expect(undone.find((r) => r[0] === "Why it was undone")?.[1]).toBe("Wrong statement");
  });

  it("holds its two empty lists", () => {
    const empty = reconciliationReportRows({ ...report, cleared: [], outstanding: undefined, outstanding_total: undefined });
    expect(empty.at(-1)).toEqual(["Total not yet on the statement", null, null, null, null, "0.00"]);
    expect(empty.some((r) => r[0] === "Cleared (0)")).toBe(true);
  });
});

describe("reconciliation list rows", () => {
  const row: ReconciliationRow = {
    id: "r1", account_id: "a1", status: "completed", statement_date: "2026-11-08", opening_balance: "0.00", ending_balance: "1225.00",
    completed_at: "2026-11-09T07:15:09+00:00", undone_at: null, undo_reason: null, account: { id: "a1", code: "1010", name: "Main bank", currency: "ETB" },
    cleared_in: "1350.00", cleared_out: "125.00", outstanding_total: "-40.10", book_balance: "1184.90", completed_by: "Hana",
  };

  it("gives a heading row and one row per reconciliation", () => {
    const rows = reconciliationListRows([row, { ...row, id: "r2", status: "draft", cleared_in: null, cleared_out: null, outstanding_total: null, book_balance: null,
      completed_by: null, completed_at: null, account: null }]);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toHaveLength(16);
    expect(rows[1]).toEqual(["1010", "Main bank", "ETB", "2026-11-08", "Reconciled", "0.00", "1350.00", "125.00", "1225.00", "-40.10", "1184.90", "Hana",
      "2026-11-09T07:15:09+00:00", null, null, null]);
    expect(rows[2].slice(0, 5)).toEqual([null, null, null, "2026-11-08", "In progress"]);
    expect(rows[2][9]).toBeNull();
  });
});

describe("reconciliation addresses", () => {
  it("builds the list's address from the filters that are set", () => {
    expect(reconciliationsHref()).toBe("/banking/reconciliations");
    expect(reconciliationsHref({ status: "completed", account_id: undefined, page: "2" })).toBe("/banking/reconciliations?status=completed&page=2");
    expect(reconciliationHref("a 1", "r/1")).toBe("/banking/a%201/reconcile/r%2F1");
    expect(reconcileHref("a1")).toBe("/banking/a1/reconcile");
  });

  it("knows the three statuses and nothing else", () => {
    expect(["draft", "completed", "undone"].every(isReconciliationStatus)).toBe(true);
    expect(isReconciliationStatus("posted")).toBe(false);
    expect(isReconciliationStatus(["completed"])).toBe(false);
    expect(isReconciliationStatus("toString")).toBe(false);
  });

  it("reads a database moment as the ISO moment it is", () => {
    expect(isoMoment("2026-11-29 07:15:09.123+00")).toBe("2026-11-29T07:15:09.123+00:00");
    expect(isoMoment("2026-11-29T07:15:09Z")).toBe("2026-11-29T07:15:09Z");
    expect(isoMoment(null)).toBeNull();
  });
});

describe("finding reconciliation reports", () => {
  it("is in the Banking menu and under its own entry", () => {
    const banking = SECTIONS.find((s) => s.id === "banking")!;
    expect(banking.items.map((i) => i.href)).toContain(RECONCILIATIONS);
    expect(locate(RECONCILIATIONS)?.item.label).toBe("Reconciliations");
    // An account's own reconcile page stays under Bank and cash.
    expect(locate("/banking/0198-abc/reconcile")?.item.label).toBe("Bank and cash");
  });

  it("is found by the words people type in the search", () => {
    expect(SEARCH_INDEX.some((e) => e.href === RECONCILIATIONS)).toBe(true);
    for (const words of ["reconciliation report", "reconcile", "bank rec", "reconciliations", "statement"]) {
      expect(searchEntries(words, 50).map((e) => e.href), words).toContain(RECONCILIATIONS);
    }
    expect(searchEntries("reconciliation")[0].href).toBe(RECONCILIATIONS);
  });
});

describe("changes after a reconciliation (150)", () => {
  const change = (over: Partial<ReconciliationChange> = {}): ReconciliationChange => ({
    id: "c1", kind: "released", reconciliation: { id: "r1", statement_date: "2026-11-08", status: "completed" },
    account: { id: "a1", code: "1010", name: "Main bank", currency: "ETB" }, entry_id: "e2", number: "JV-7", source: { type: "manual", id: null, number: "JV-7" },
    memo: "Cash banked", old: { journal_line_id: "l1", date: "2026-11-05", amount: "60.00" }, new: { journal_line_id: "l2", date: "2026-11-05", amount: "65.00" },
    difference: "5.00", reason: "The slip says 65", by: "Hana", at: "2026-11-20 09:00:00+00", ...over,
  });

  it("adds a section to the report only when it changed, with the net difference", () => {
    expect(reconciliationReportRows(report).some((r) => String(r[0]).startsWith("Changes after"))).toBe(false);
    const rows = reconciliationReportRows({ ...report, changes: [change(), change({ id: "c2", kind: "carried", new: { journal_line_id: "l3", date: "2026-11-06", amount: "40.00" },
      old: { journal_line_id: "l4", date: "2026-11-06", amount: "40.00" }, difference: "0.00" })], changed: { count: 2, released: 1, difference: "5.00" } });
    const at = rows.findIndex((r) => r[0] === "Changes after it was completed (2)");
    expect(at).toBeGreaterThan(0);
    expect(rows[at + 1]).toEqual(["Changed on", "Type", "No.", "What", "Effect", "Was dated", "Was", "Now dated", "Now", "Difference", "By", "Why"]);
    expect(rows[at + 2]).toEqual(["2026-11-20T09:00:00+00:00", "Journal entry", "JV-7", "Cash banked", "Came off", "2026-11-05", "60.00", "2026-11-05", "65.00", "5.00", "Hana", "The slip says 65"]);
    expect(rows[at + 3][4]).toBe("Still reconciled");
    expect(rows.at(-1)).toEqual(["Net difference", null, null, null, null, null, null, null, null, "5.00"]);
  });

  it("says a voided transaction has nothing in its place, and leads with the account across accounts", () => {
    const [head, row] = reconciliationChangeRows([change({ new: null, difference: "-60.00" })], true);
    expect(head.slice(0, 5)).toEqual(["Account code", "Account", "Currency", "Statement ends", "Changed on"]);
    expect(row.slice(0, 4)).toEqual(["1010", "Main bank", "ETB", "2026-11-08"]);
    expect(row.slice(11, 14)).toEqual([null, null, "-60.00"]);
  });

  it("names the effect, sums it up and builds the report's address", () => {
    expect(CHANGE_KIND.carried).toBe("Still reconciled");
    expect([isChangeKind("released"), isChangeKind("moved"), isChangeKind(undefined)]).toEqual([true, false, false]);
    expect(changedSummary({ count: 3, released: 2, difference: "-35.00" })).toBe("3 changes, 2 came off, net difference -35.00");
    expect(changedSummary({ count: 1, released: 0, difference: "0.00" }, (v) => `ETB ${v}`)).toBe("1 change, none came off, net difference ETB 0.00");
    expect(reconciliationChangesHref()).toBe(RECONCILIATION_CHANGES);
    expect(reconciliationChangesHref({ kind: "released", account_id: undefined })).toBe("/banking/reconciliations/changes?kind=released");
  });
});
