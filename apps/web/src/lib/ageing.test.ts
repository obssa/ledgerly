import { describe, expect, it } from "vitest";
import { AGE_COLUMNS, AGE_DEFAULTS, AGE_FOREIGN, AGE_THEIRS, ageRows, bucketLabel, filterAgeing, groupAgeRows, ledgerAgreement, pickAgeOnly, pickPeriods, sumOf } from "./ageing";
import { chooseColumns, withoutEmpty, withoutUnusedForeign } from "./columns";
import { GL_COLUMNS, GL_DEFAULTS, statementRow } from "./ledgerColumns";
import type { ArAgeing } from "./api";

const doc = (o: Partial<NonNullable<ArAgeing["documents"]>[number]>) => ({
  id: "d1", contact_id: "c1", number: "INV-1", reference: null, issue_date: "2026-11-02", due_date: null, days_late: 28, bucket: "days_1_30",
  currency: "ETB", total: "1050.00", amount_due: "1000.00", amount: "1000.00", type: "invoice", base_total: "1050.00", exchange_rate: "1.000000", ...o,
});
const ageing: ArAgeing = {
  as_of: "2026-11-30", currency: "ETB", buckets: ["current", "days_1_30", "days_31_60", "days_61_90", "over_90"],
  rows: [
    { contact_id: "c1", name: "Abebe", current: "0.00", days_1_30: "1000.00", days_31_60: "0.00", days_61_90: "0.00", over_90: "0.00", not_applied: "-300.00", other: "0.00", credits: "-300.00", total: "700.00" },
    { contact_id: "c2", name: "Sara", current: "0.00", days_1_30: "0.00", days_31_60: "0.00", days_61_90: "0.00", over_90: "460.00", not_applied: "0.00", other: "25.00", credits: "25.00", total: "485.00" },
  ],
  totals: { current: "0.00", days_1_30: "1000.00", days_31_60: "0.00", days_61_90: "0.00", over_90: "460.00", not_applied: "-300.00", other: "25.00", credits: "-275.00", total: "1185.00" },
  documents: [doc({}), doc({ id: "d2", contact_id: "c2", number: "INV-2", days_late: 120, bucket: "over_90", currency: "USD", total: "8.00", amount_due: "8.00", amount: "460.00", base_total: "460.00", exchange_rate: "57.500000" })],
  not_applied: [{ id: "p1", contact_id: "c1", type: "payment_received", number: "PAY-1", reference: null, memo: null, date: "2026-11-20", currency: "ETB",
    total: "500.00", open: "300.00", amount: "-300.00", base_total: "500.00", exchange_rate: "1.000000" }],
};

describe("the ageing periods", () => {
  it("are the days per period and number of periods, in range or the standard 30 and 4", () => {
    expect(pickPeriods({})).toEqual({ interval: 30, periods: 4 });
    expect(pickPeriods({ interval: "15", periods: "6" })).toEqual({ interval: 15, periods: 6 });
    expect(pickPeriods({ interval: "0", periods: "13" })).toEqual({ interval: 30, periods: 4 });
    expect(pickPeriods({ interval: "1;DROP", periods: ["5"] })).toEqual({ interval: 30, periods: 4 });
  });

  it("are named as on the report", () => {
    expect(["current", "days_1_30", "days_16_30", "over_90", "odd"].map(bucketLabel)).toEqual(["Current", "1–30 days", "16–30 days", "Over 90 days", "odd"]);
  });
});

describe("the ageing detail", () => {
  it("has each document's fields, with foreign amounts only for another currency, then each credit not applied", () => {
    const [etb, usd, credit] = ageRows(ageing);
    expect(etb).toMatchObject({ date: "2026-11-02", type: "invoice", name: "Abebe", days_past_due: 28, amount: "1050.00", open_balance: "1000.00", currency: null, foreign_amount: null });
    expect(usd).toMatchObject({ name: "Sara", currency: "USD", foreign_amount: "8.00", foreign_open_balance: "8.00", exchange_rate: "57.500000", open_balance: "460.00" });
    expect(credit).toMatchObject({ type: "payment_received", number: "PAY-1", name: "Abebe", age: "not_applied", amount: "-500.00", open_balance: "-300.00", due_date: null, currency: null });
  });

  it("groups by ageing period, then Not applied, then Other ledger movement; or by party with what each owes", () => {
    const rows = ageRows(ageing);
    const byAge = groupAgeRows(ageing, rows, "age");
    expect(byAge.map((g) => [g.label, g.rows.length, g.total])).toEqual([
      ["1–30 days", 1, "1000.00"], ["Over 90 days", 1, "460.00"], ["Not applied", 1, "-300.00"], ["Other ledger movement", 1, "25.00"]]);
    expect(byAge[3].rows[0]).toMatchObject({ type: "other", name: "Sara", open_balance: "25.00" });
    // The groups add up to the total: the ledger.
    expect(byAge.reduce((s, g) => s + Number(g.total), 0).toFixed(2)).toBe(ageing.totals.total);
    const byName = groupAgeRows(ageing, rows, "name");
    expect(byName.map((g) => [g.label, g.rows.map((r) => r.number), g.other, g.total])).toEqual([
      ["Abebe", ["INV-1", "PAY-1"], null, "700.00"], ["Sara", ["INV-2"], "25.00", "485.00"]]);
  });

  it("names a revaluation on the date as the unrealised exchange difference, before other ledger movement (169)", () => {
    const revalued: ArAgeing = { ...ageing, rows: ageing.rows.map((r) => (r.contact_id === "c2" ? { ...r, unrealised: "40.00", total: "525.00" } : { ...r, unrealised: "0.00" })) };
    const byAge = groupAgeRows(revalued, ageRows(revalued), "age");
    expect(byAge.map((g) => [g.key, g.label, g.total])).toEqual([["days_1_30", "1–30 days", "1000.00"], ["over_90", "Over 90 days", "460.00"],
      ["not_applied", "Not applied", "-300.00"], ["unrealised", "Unrealised exchange difference", "40.00"], ["other", "Other ledger movement", "25.00"]]);
    expect(byAge[3].rows[0]).toMatchObject({ type: "unrealised", name: "Sara", open_balance: "40.00" });
    const sara = groupAgeRows(revalued, ageRows(revalued), "name").find((g) => g.key === "c2")!;
    expect([sara.unrealised, sara.other, sara.total]).toEqual(["40.00", "25.00", "525.00"]);
    // Its amount on the summary opens the detail narrowed to it.
    expect(pickAgeOnly({ age: "unrealised" })).toEqual({ age: "unrealised" });
    expect(filterAgeing(revalued, { age: "unrealised" }).rows.map((r) => [r.name, r.total])).toEqual([["Sara", "40.00"]]);
  });

  it("sets the report against the trial balance in one line (169)", () => {
    expect(ledgerAgreement("receivable", "1234500.00", "1234500.00", "report")).toEqual({
      sentence: "Trade receivables in the ledger 1,234,500.00. This report 1,234,500.00. No difference.", differs: false, difference: "0.00", unexplained: null });
    const off = ledgerAgreement("payable", "5000.00", "4800.00", "list");
    expect([off.sentence, off.differs, off.difference]).toEqual(["Trade payables in the ledger 5,000.00. These balances 4,800.00. Difference 200.00.", true, "200.00"]);
    expect(ledgerAgreement("receivable", "100.00", "100.00", "report", "-60.00").unexplained).toBe("-60.00");
    expect(ledgerAgreement("receivable", "100.00", "100.00", "report", "0.00").unexplained).toBeNull();
  });

  it("has no Other ledger movement group when the open items explain the ledger", () => {
    const plain: ArAgeing = { ...ageing, rows: ageing.rows.map((r) => ({ ...r, other: "0.00" })) };
    expect(groupAgeRows(plain, ageRows(plain), "age").map((g) => g.key)).toEqual(["days_1_30", "over_90", "not_applied"]);
  });

  it("totals foreign amounts only when the rows share a currency", () => {
    const rows = ageRows(ageing).slice(0, 2);
    expect(sumOf(rows, "open_balance")).toBe("1460.00");
    expect(sumOf(rows, "foreign_open_balance")).toBeNull();
    expect(sumOf(rows.slice(1), "foreign_open_balance")).toBe("8.00");
  });

  it("shows the foreign columns by default only when a document is in another currency", () => {
    const cols = chooseColumns({}, AGE_COLUMNS, AGE_DEFAULTS);
    expect(withoutUnusedForeign(cols, ageRows(ageing).slice(0, 1), {}, AGE_FOREIGN)).not.toContain("currency");
    expect(withoutUnusedForeign(cols, ageRows(ageing), {}, AGE_FOREIGN)).toContain("currency");
    // Columns the reader chose stay as chosen.
    expect(withoutUnusedForeign(["date", "currency"], [], { cols: "date,currency" }, AGE_FOREIGN)).toEqual(["date", "currency"]);
  });

  it("shows their number by default only when an item carries one, and never a payment's own number twice", () => {
    const cols = chooseColumns({}, AGE_COLUMNS, AGE_DEFAULTS);
    expect(cols.slice(0, 4)).toEqual(["date", "type", "number", "reference"]);
    // Nothing carries their number: the column is not shown; one item does: it is.
    expect(withoutEmpty(cols, ageRows(ageing), {}, AGE_THEIRS)).not.toContain("reference");
    const theirs = { ...ageing, documents: ageing.documents!.map((d, i) => (i === 0 ? { ...d, reference: "PO-4471" } : d)) };
    expect(withoutEmpty(cols, ageRows(theirs), {}, AGE_THEIRS)).toContain("reference");
    expect(ageRows(theirs)[0].reference).toBe("PO-4471");
    // The columns the reader chose stay as chosen, empty or not; and it never empties the table.
    expect(withoutEmpty(["date", "reference"], ageRows(ageing), { cols: "date,reference" }, AGE_THEIRS)).toEqual(["date", "reference"]);
    expect(withoutEmpty(["reference"], ageRows(ageing), {}, AGE_THEIRS)).toEqual(["reference"]);
    // A payment not applied: its reference is its number here, so it is not their number as well.
    const paid = { ...ageing, not_applied: ageing.not_applied!.map((c) => ({ ...c, reference: c.number })) };
    expect(ageRows(paid).filter((r) => r.age === "not_applied").map((r) => r.reference)).toEqual([null]);
    const cheque = { ...ageing, not_applied: ageing.not_applied!.map((c) => ({ ...c, reference: "CHQ-9" })) };
    expect(ageRows(cheque).filter((r) => r.age === "not_applied").map((r) => r.reference)).toEqual(["CHQ-9"]);
  });
});

describe("the ledger and statement columns", () => {
  it("default to the general ledger columns and drop unknown ones", () => {
    expect(chooseColumns({}, GL_COLUMNS, GL_DEFAULTS).slice(0, 10)).toEqual(["date", "type", "number", "their_reference", "name", "memo", "split", "debit", "credit", "balance"]);
    expect(chooseColumns({ cols: "split,password,date" }, GL_COLUMNS, GL_DEFAULTS)).toEqual(["split", "date"]);
  });

  it("read a supplier's bills as charges and payments as payments, the foreign amount with them", () => {
    const line = { date: "2026-11-02", entry: 7, source_type: "bill", memo: null, reference: "BILL-1", document_id: "b1", debit: "0.00", credit: "500.00", balance: "500.00",
      type: "bill", journal_no: "BILL-1", foreign_amount: "-10.00", currency: "USD" };
    expect(statementRow(line, 0, true)).toMatchObject({ charge: "500.00", payment: "0.00", foreign_amount: "10.00", number: "BILL-1", entry: "BILL-1" });
    expect(statementRow({ ...line, debit: "500.00", credit: "0.00", foreign_amount: "10.00", type: "invoice" }, 0, false)).toMatchObject({ charge: "500.00", foreign_amount: "10.00" });
  });
});

describe("the detail an amount of the summary opens", () => {
  const C1 = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
  it("reads the party and the column from the address, and nothing else", () => {
    expect(pickAgeOnly({ contact_id: C1, age: "over_90" }, ageing.buckets)).toEqual({ contactId: C1, age: "over_90" });
    expect(pickAgeOnly({ contact_id: C1, age: "not_applied" }, ageing.buckets)).toEqual({ contactId: C1, age: "not_applied" });
    expect(pickAgeOnly({ contact_id: "c1' or 1=1", age: "days_999" }, ageing.buckets)).toEqual({});
  });
  it("one party's period: its open items of that period, ending in the amount on the summary", () => {
    const a = filterAgeing(ageing, { contactId: "c1", age: "days_1_30" });
    expect(a.documents?.map((d) => d.id)).toEqual(["d1"]);
    expect(a.not_applied).toEqual([]);
    expect([a.totals.days_1_30, a.totals.not_applied, a.totals.total]).toEqual(["1000.00", "0.00", ageing.rows[0].days_1_30]);
  });
  it("one party's total: everything of theirs, ending in their total on the summary", () => {
    const a = filterAgeing(ageing, { contactId: "c2" });
    expect(a.rows.map((r) => r.contact_id)).toEqual(["c2"]);
    expect(a.documents?.map((d) => d.id)).toEqual(["d2"]);
    expect([a.totals.over_90, a.totals.other, a.totals.total]).toEqual(["460.00", "25.00", ageing.rows[1].total]);
  });
  it("credits not applied are their own column", () => {
    const a = filterAgeing(ageing, { contactId: "c1", age: "not_applied" });
    expect(a.documents).toEqual([]);
    expect(a.not_applied?.map((c) => c.id)).toEqual(["p1"]);
    expect(a.totals.total).toBe("-300.00");
  });
  it("with nothing to narrow to it is the ageing as it was", () => {
    expect(filterAgeing(ageing, {})).toBe(ageing);
  });
});
