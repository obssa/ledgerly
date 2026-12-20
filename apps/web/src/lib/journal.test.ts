import { describe, expect, it } from "vitest";
import { balancingAmount, lineTax, ratesOn, blankLine, controlSide, emptyLine, entryLabel, entryTitle, itemDirection, journalAccounts, journalBody, journalTotals, namesFor, openItemLabel, openItemNote, reclassifyBody, recurringBody, sourceHref, sourceLabel, sourceWord, type OpenItem } from "./journal";

describe("journalTotals", () => {
  it("adds debits and credits exactly and says when the entry balances", () => {
    expect(journalTotals([{ account_id: "a", debit: "1,250.50", credit: "", description: "" }, { account_id: "b", debit: "", credit: "1250.5", description: "" }]))
      .toEqual({ debit: "1250.50", credit: "1250.50", difference: "0.00", balanced: true, tax: "0.00" });
    expect(journalTotals([{ account_id: "a", debit: "10", credit: "", description: "" }, { account_id: "b", debit: "", credit: "9.99", description: "" }]))
      .toMatchObject({ difference: "0.01", balanced: false });
    expect(journalTotals([]).balanced).toBe(false);
  });

  it("adds each line's tax on its own side, rounded half-up to the cent (step 12)", () => {
    const rates = [{ id: "v", code: "VAT15", name: "VAT 15%", kind: "vat", rate: "0.150000", effective_from: "1900-01-01", effective_to: null }];
    const sale = [{ account_id: "bank", debit: "1,150", credit: "", description: "" }, { account_id: "sales", debit: "", credit: "1000", description: "", tax_rate_id: "v" }];
    expect(journalTotals(sale, rates)).toEqual({ debit: "1150.00", credit: "1150.00", difference: "0.00", balanced: true, tax: "150.00" });
    expect(lineTax({ account_id: "x", debit: "0.03", credit: "", description: "", tax_rate_id: "v" }, rates)).toBe(0n);
    expect(lineTax({ account_id: "x", debit: "0.10", credit: "", description: "", tax_rate_id: "v" }, rates)).toBe(2n);   // 1.5 cents rounds up
    expect(balancingAmount([sale[1]], rates)).toEqual({ side: "debit", amount: "1150.00" });
    expect(ratesOn([...rates, { ...rates[0], id: "w", kind: "withholding" }, { ...rates[0], id: "old", effective_to: "2020-01-01" }], "2026-11-30").map((r) => r.id)).toEqual(["v"]);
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

  it("offers Accounts receivable and payable themselves where a line can name its customer or supplier, never their sub-accounts", () => {
    const a = (over: object) => ({ is_active: true, subtype: null, system_key: null, currency: null, code: "0", ...over });
    const all = [
      a({ code: "6100" }), a({ code: "1200", subtype: "receivable", system_key: "accounts_receivable" }), a({ code: "1210", subtype: "receivable" }),
      a({ code: "2000", subtype: "payable", system_key: "accounts_payable" }), a({ code: "2010", subtype: "payable" }), a({ code: "1300", system_key: "inventory" }),
      a({ code: "1250", subtype: "receivable", system_key: "accounts_receivable", is_active: false }), a({ code: "3100", system_key: "retained_earnings" }),
    ];
    expect(journalAccounts(all, "ETB", "ETB", true).map((x) => x.code)).toEqual(["1200", "2000", "6100"]);
    expect(journalAccounts(all, "ETB").map((x) => x.code)).toEqual(["6100"]);
    expect(controlSide({ system_key: "accounts_receivable" })).toBe("receivable");
    expect(controlSide({ system_key: "accounts_payable" })).toBe("payable");
    expect(controlSide({ system_key: "inventory" })).toBeNull();
    expect(controlSide({ system_key: null })).toBeNull();
    expect(controlSide(undefined)).toBeNull();
  });
});

describe("a line on Accounts receivable or payable (140)", () => {
  const names = [
    { id: "c", name: "Addis Roasters", customer: true, supplier: false }, { id: "s", name: "Sidama Growers", customer: false, supplier: true },
    { id: "b", name: "Harar Traders", customer: true, supplier: true }, { id: "e", name: "An employee" },
  ];

  it("lists only customers on the receivable, only suppliers on the payable, everyone elsewhere", () => {
    expect(namesFor(names, "receivable").map((n) => n.id)).toEqual(["c", "b"]);
    expect(namesFor(names, "payable").map((n) => n.id)).toEqual(["s", "b"]);
    expect(namesFor(names, null).map((n) => n.id)).toEqual(["c", "s", "b", "e"]);
  });

  it("knows which way the balance moves", () => {
    expect(itemDirection("receivable", true)).toBe("owed");
    expect(itemDirection("receivable", false)).toBe("credit");
    expect(itemDirection("payable", false)).toBe("owed");
    expect(itemDirection("payable", true)).toBe("credit");
  });

  it("says what the line does, that nothing is applied, and where the usual way is", () => {
    const debit = { debit: "1,000,000.00", credit: "" };
    const credit = { debit: "", credit: "250.00" };
    expect(openItemNote("payable", debit, "Sidama Growers", "1,000,000.00")).toEqual({
      text: "This lowers what you owe Sidama Growers by 1,000,000.00.", unapplied: "It is not applied to a bill yet.",
      usual: "To pay bills in the usual way, use", href: "/payments-made/new", link: "Pay bills",
    });
    expect(openItemNote("payable", credit, "Sidama Growers", "250.00")).toMatchObject({ text: "This raises what you owe Sidama Growers by 250.00.", href: "/bills/new" });
    expect(openItemNote("receivable", credit, "Addis Roasters", "250.00")).toEqual({
      text: "This lowers what Addis Roasters owes you by 250.00.", unapplied: "It is not applied to an invoice yet.",
      usual: "To record money from a customer in the usual way, use", href: "/payments/new", link: "Receive payment",
    });
    expect(openItemNote("receivable", debit, null, "1,000,000.00")).toMatchObject({ text: "This raises what the customer owes you by 1,000,000.00.", href: "/invoices/new" });
    expect(openItemNote("receivable", { debit: "", credit: "" }, "Addis Roasters", "")).toBeNull();
  });

  it("sends the due date of such a line, null when it has none, and none at all on other lines", () => {
    const f = new FormData();
    f.append("date", "2026-11-10");
    f.append("memo", "Supplier balance agreed");
    f.append("lines", JSON.stringify([
      { account_id: "ap", debit: "1,000", credit: "", description: "", contact_id: "s", due_date: "2026-12-10" },
      { account_id: "ar", debit: "400", credit: "", description: "", contact_id: "c", due_date: "" },
      { account_id: "bank", debit: "", credit: "1,400", description: "" },
    ]));
    expect(journalBody(f).lines).toEqual([
      { account_id: "ap", debit: "1000", contact_id: "s", due_date: "2026-12-10" },
      { account_id: "ar", debit: "400", contact_id: "c", due_date: null },
      { account_id: "bank", credit: "1400" },
    ]);
  });

  it("labels a posted line's open item", () => {
    const item: OpenItem = { id: "i", side: "payable", direction: "credit", currency: "ETB", amount: "1000000.00", amount_open: "1000000.00", due_date: null, status: "open", closed_on: null };
    const shown = (v: string) => Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 });
    expect(openItemLabel(item, shown)).toBe("Open item: 1,000,000.00 not applied");
    expect(openItemLabel({ ...item, amount_open: "250000.00" }, shown, "USD")).toBe("Open item: USD 250,000.00 of 1,000,000.00 not applied");
    expect(openItemLabel({ ...item, amount_open: "0.00" }, shown)).toBe("Open item: fully applied");
    expect(openItemLabel({ ...item, amount_open: "0.00", status: "closed", closed_on: "2026-11-12" }, shown)).toBe("Open item: closed");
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
    // A kind with no record of its own (the API gives its kind and no id) is still a journal.
    expect(entryTitle({ number: 9, display_number: "JV-1809-001", source_type: "manual", source: { type: "manual", id: null, number: "JV-1809-001" } })).toBe("Journal JV-1809-001");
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
    expect(sourceLabel({ type: "bill", id: "b1", number: "BILL-0001" })).toBe("Bill BILL-0001");
    expect(sourceLabel({ type: "transfer", id: null })).toBe("Transfer");
    expect(sourceWord({ source_type: "bill", source: { type: "bill", id: "b1" } })).toBe("Bill");
    expect(sourceWord({ source_type: "payment", source: { type: "payment_made", id: "p" } })).toBe("Payment made");
    expect(sourceWord({ source_type: "manual" })).toBe("Manual journal");
    expect(sourceWord({ source_type: "fx_gain" })).toBe("Fx gain");
  });

  it("opens every kind of record on its own page, and anything else on its journal entry", () => {
    // Every kind that has a page: the number opens the record, whether or not the entry is known.
    const pages: [string, string][] = [
      ["invoice", "/invoices/x1"], ["credit_note", "/invoices/x1"], ["bill", "/bills/x1"], ["vendor_credit", "/bills/x1"],
      ["expense", "/expenses/x1"], ["sales_receipt", "/sales-receipts/x1"], ["payment_received", "/payments/x1"], ["payment_made", "/payments-made/x1"],
      ["refund", "/refunds/x1"], ["deposit", "/banking/deposits/x1"], ["expense_claim", "/expense-claims/x1"], ["goods_receipt", "/goods-received/x1"],
      ["delivery_note", "/delivery-notes/x1"], ["asset_disposal", "/fixed-assets/x1"], ["asset_revaluation", "/fixed-assets/x1"],
      ["asset_impairment", "/fixed-assets/x1"], ["lease", "/leases/x1"], ["lease_payment", "/leases/x1"], ["tax_settlement", "/tax/returns/x1"],
      ["closing", "/close/years/x1"], ["transfer", "/banking/transfers/x1"],
    ];
    for (const [type, href] of pages) {
      expect(sourceHref({ type, id: "x1" }), type).toBe(href);
      expect(sourceHref({ type, id: "x1" }, "e1"), type).toBe(href);
      // The kind without its record (a note since voided, a run of many assets): the journal entry.
      expect(sourceHref({ type, id: null }, "e1"), type).toBe("/journal/e1");
      expect(sourceHref({ type, id: null }), type).toBeNull();
    }
    // Kinds with no page of their own open their journal entry, with or without an id; nothing when there is no entry.
    for (const type of ["manual", "reversal", "opening", "depreciation", "stock_adjustment", "cash_count", "payment_allocation", "bank_transaction", "revaluation", "anything_new"]) {
      expect(sourceHref({ type, id: null }, "e 1"), type).toBe("/journal/e%201");
      expect(sourceHref({ type, id: "x1" }, "e1"), type).toBe("/journal/e1");
      expect(sourceHref({ type, id: "x1" }), type).toBeNull();
    }
    expect(sourceHref(null, "e1")).toBe("/journal/e1");
    expect(sourceHref(undefined, null)).toBeNull();
    // Ids are escaped.
    expect(sourceHref({ type: "refund", id: "r 1" })).toBe("/refunds/r%201");
  });
});
