import { describe, expect, it } from "vitest";
import { balancingAmount, blankLine, emptyLine, entryLabel, entryTitle, journalAccounts, journalBody, journalTotals, reclassifyBody, recurringBody, sourceHref, sourceWord } from "./journal";

describe("journalTotals", () => {
  it("adds debits and credits exactly and says when the entry balances", () => {
    expect(journalTotals([{ account_id: "a", debit: "1,250.50", credit: "", description: "" }, { account_id: "b", debit: "", credit: "1250.5", description: "" }]))
      .toEqual({ debit: "1250.50", credit: "1250.50", difference: "0.00", balanced: true });
    expect(journalTotals([{ account_id: "a", debit: "10", credit: "", description: "" }, { account_id: "b", debit: "", credit: "9.99", description: "" }]))
      .toMatchObject({ difference: "0.01", balanced: false });
    expect(journalTotals([]).balanced).toBe(false);
  });
});

describe("journalBody", () => {
  it("sends the lines with an account and an amount, without separators", () => {
    const f = new FormData();
    f.append("date", "2026-11-10");
    f.append("memo", " November rent accrued ");
    f.append("lines", JSON.stringify([
      { account_id: "rent", debit: "1,500", credit: "", description: " Rent ", location_id: "hq" },
      { account_id: "accrued", debit: "", credit: "1,500.00", description: "" },
      { account_id: "", debit: "5", credit: "", description: "no account" },
      { account_id: "spare", debit: "", credit: "", description: "no amount" },
    ]));
    expect(journalBody(f)).toEqual({ date: "2026-11-10", memo: "November rent accrued", lines: [
      { account_id: "rent", debit: "1500", description: "Rent", location_id: "hq" },
      { account_id: "accrued", credit: "1500.00" },
    ] });
    const broken = new FormData();
    broken.append("lines", "{not json");
    expect(journalBody(broken).lines).toEqual([]);
  });
});

describe("journalAccounts", () => {
  it("leaves out archived, foreign-currency and document-kept accounts", () => {
    const a = (over: object) => ({ is_active: true, subtype: null, system_key: null, currency: null, code: "0", ...over });
    expect(journalAccounts([
      a({ code: "6100" }), a({ code: "1200", subtype: "receivable", system_key: "accounts_receivable" }), a({ code: "1300", system_key: "inventory" }),
      a({ code: "1101", currency: "USD" }), a({ code: "6200", is_active: false }), a({ code: "1100", currency: "ETB" }), a({ code: "3100", system_key: "retained_earnings" }),
    ], "ETB").map((x) => x.code)).toEqual(["1100", "6100"]);
  });
});

describe("reverse_on and recurringBody", () => {
  const lines = JSON.stringify([{ account_id: "rent", debit: "300", credit: "", description: "" }, { account_id: "equity", debit: "", credit: "300", description: "" }]);
  it("sends when a journal reverses only when one is given", () => {
    const f = new FormData();
    f.append("date", "2026-11-30");
    f.append("memo", "Audit fee accrued");
    f.append("lines", lines);
    expect(journalBody(f)).not.toHaveProperty("reverse_on");
    f.append("reverse_on", "2026-12-01");
    expect(journalBody(f).reverse_on).toBe("2026-12-01");
  });
  it("sends a template's name and schedule with its lines, and no end as null", () => {
    const f = new FormData();
    for (const [k, v] of [["name", " Office rent "], ["memo", "Rent for the month"], ["frequency", "monthly"], ["next_on", "2026-12-31"], ["ends_on", ""], ["lines", lines]]) f.append(k, v);
    expect(recurringBody(f)).toEqual({ name: "Office rent", memo: "Rent for the month", frequency: "monthly", next_on: "2026-12-31", ends_on: null,
      lines: [{ account_id: "rent", debit: "300" }, { account_id: "equity", credit: "300" }] });
  });
});

describe("reclassifyBody", () => {
  it("sends each ticked line once, and the memo only when given", () => {
    const a = "01a1e5d0-ded7-7169-ab35-a3df7a7508e8";
    const b = "01a1e5d0-ded7-7169-ab35-a3df6a863dfa";
    const f = new FormData();
    for (const [k, v] of [["line_ids", a], ["line_ids", b], ["line_ids", a], ["line_ids", "not-an-id"], ["to_account_id", "acc"], ["date", "2026-11-12"], ["memo", " "]]) f.append(k, v);
    expect(reclassifyBody(f)).toEqual({ line_ids: [a, b], to_account_id: "acc", date: "2026-11-12" });
    f.set("memo", "Repairs, not rent");
    expect(reclassifyBody(f).memo).toBe("Repairs, not rent");
  });
});

describe("a journal's number, currency and name (130)", () => {
  it("sends the journal number as typed, or none when cleared; the currency and rate only when another", () => {
    const f = new FormData();
    f.append("date", "2026-11-10");
    f.append("memo", "Loan interest\nNovember");
    f.append("reference", " JE-0042 ");
    f.append("currency", "USD");
    f.append("fx_rate", "134.5233");
    f.append("lines", JSON.stringify([
      { account_id: "interest", debit: "10", credit: "", description: "", contact_id: "bank-c" },
      { account_id: "loan", debit: "", credit: "10", description: "" },
      { account_id: "", debit: "", credit: "", description: "" },
    ]));
    expect(journalBody(f)).toEqual({
      date: "2026-11-10", memo: "Loan interest\nNovember", reference: "JE-0042", currency: "USD", fx_rate: "134.5233",
      lines: [{ account_id: "interest", debit: "10", contact_id: "bank-c" }, { account_id: "loan", credit: "10" }],
    });
    const cleared = new FormData();
    cleared.append("reference", "  ");
    cleared.append("reason", " Wrong month ");
    expect(journalBody(cleared)).toMatchObject({ reference: null, reason: "Wrong month" });
    expect("reference" in journalBody(new FormData())).toBe(false);   // an edit without the field keeps its number
  });

  it("offers what is left to balance, on the side that balances it", () => {
    const line = (debit: string, credit: string) => ({ ...emptyLine(), account_id: "a", debit, credit });
    expect(balancingAmount([line("450", ""), line("", "100")])).toEqual({ side: "credit", amount: "350.00" });
    expect(balancingAmount([line("", "75.50")])).toEqual({ side: "debit", amount: "75.50" });
    expect(balancingAmount([line("10", ""), line("", "10")])).toBeNull();
    expect(blankLine(emptyLine())).toBe(true);
    expect(blankLine({ ...emptyLine(), contact_id: "c" })).toBe(false);
  });

  it("offers accounts in the company's currency, and those in the journal's when it is another", () => {
    const a = (code: string, currency: string | null) => ({ code, currency, is_active: true, system_key: null, subtype: null });
    const all = [a("2510", "USD"), a("6100", null), a("2520", "EUR"), a("1000", "ETB")];
    expect(journalAccounts(all, "ETB").map((x) => x.code)).toEqual(["1000", "6100"]);
    expect(journalAccounts(all, "ETB", "USD").map((x) => x.code)).toEqual(["1000", "2510", "6100"]);
  });
});

describe("an entry's journal number", () => {
  it("shows the journal number, else JE- and the books' own number, never #", () => {
    expect(entryLabel({ number: 9, display_number: "JV-1809-001" })).toBe("JV-1809-001");
    expect(entryLabel({ number: 9, display_number: "BILL-09-2018-0001" })).toBe("BILL-09-2018-0001");
    expect(entryLabel({ number: 9, display_number: null })).toBe("JE-9");
    expect(entryLabel({ number: 12 })).toBe("JE-12");
    expect(entryLabel({ number: 12, display_number: "" })).toBe("JE-12");
  });

  it("names the entry page by what made it", () => {
    expect(entryTitle({ number: 9, display_number: "JV-1809-001", source_type: "manual", source: null })).toBe("Journal JV-1809-001");
    expect(entryTitle({ number: 9, display_number: "BILL-09-2018-0001", source_type: "bill", source: { type: "bill", id: "b1", number: "BILL-09-2018-0001" } }))
      .toBe("Bill BILL-09-2018-0001 · journal");
    expect(entryTitle({ number: 9, display_number: "DEP-3", source_type: "deposit", source: { type: "deposit", id: "d1", number: "DEP-3" } })).toBe("Deposit DEP-3 · journal");
    expect(entryTitle({ number: 9, display_number: null, source_type: "transfer" })).toBe("Journal JE-9");
  });

  it("links to the record that made it, and says what it is", () => {
    expect(sourceHref({ type: "bill", id: "b 1" })).toBe("/bills/b%201");
    expect(sourceHref({ type: "credit_note", id: "c1" })).toBe("/invoices/c1");
    expect(sourceHref({ type: "payment_received", id: "p1" })).toBe("/payments/p1");
    expect(sourceHref({ type: "payment_made", id: "p2" })).toBe("/payments-made/p2");
    expect(sourceHref({ type: "refund", id: "r1" })).toBe("/refunds/r1");
    expect(sourceHref({ type: "deposit", id: "d1" })).toBe("/banking/deposits/d1");
    expect(sourceHref({ type: "something_else", id: "x" })).toBeNull();
    expect(sourceHref(null)).toBeNull();
    expect(sourceWord({ source_type: "bill", source: { type: "bill", id: "b1" } })).toBe("Bill");
    expect(sourceWord({ source_type: "payment", source: { type: "payment_made", id: "p" } })).toBe("Payment made");
    expect(sourceWord({ source_type: "manual" })).toBe("Manual journal");
    expect(sourceWord({ source_type: "fx_gain" })).toBe("Fx gain");
  });
});
