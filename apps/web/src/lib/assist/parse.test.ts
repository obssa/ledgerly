import { describe, expect, it } from "vitest";
import table from "./parse.cases.json";
import { FORMS, LISTS, REPORTS, type Understood } from "./intents";
import { understand } from "./parse";
import type { Day } from "./when";

/** The day everything here is said on: Tuesday 22 December 2026, which is Tahsas 13, 2019. */
const day = (calendar: Day["calendar"] = "gregorian", dateFormat: Day["dateFormat"] = "DD/MM/YYYY"): Day => ({ today: "2026-12-22", calendar, dateFormat });
const read = (say: string, calendar: Day["calendar"] = "gregorian"): Understood => understand(say, day(calendar));

interface Case { say: string; calendar: "gregorian" | "ethiopian"; expect: Understood }
const cases = table as Case[];

describe("what was typed, and the action it must produce (parse.cases.json)", () => {
  it("holds for every phrasing in the table", () => {
    const wrong = cases.filter((c) => JSON.stringify(read(c.say, c.calendar)) !== JSON.stringify(c.expect));
    // One at a time, so a failure shows the phrasing and both readings.
    for (const c of wrong.slice(0, 5)) expect(read(c.say, c.calendar), `${c.say} (${c.calendar})`).toEqual(c.expect);
    expect(wrong.length).toBe(0);
  });

  it("is a table of at least 300 different phrasings, in both calendars, of every kind of action", () => {
    expect(cases.length).toBeGreaterThanOrEqual(300);
    expect(new Set(cases.map((c) => `${c.calendar}|${c.say}`)).size).toBe(cases.length);
    expect(cases.filter((c) => c.calendar === "ethiopian").length).toBeGreaterThanOrEqual(25);
    const kinds = new Set(cases.map((c) => c.expect.kind));
    for (const kind of ["guide", "create", "report", "find", "document", "page", "tour"]) expect(kinds, kind).toContain(kind);
  });

  it("starts every form the assistant knows, opens most reports and searches every list", () => {
    const forms = new Set(cases.flatMap((c) => (c.expect.kind === "create" ? [c.expect.form, ...(c.expect.or ? [c.expect.or] : [])] : [])));
    for (const f of FORMS) expect(forms, f.id).toContain(f.id);
    const reports = new Set(cases.flatMap((c) => (c.expect.kind === "report" ? [c.expect.href] : [])));
    expect(reports.size).toBeGreaterThanOrEqual(25);
    for (const href of reports) expect(REPORTS.map((r) => r.href), href).toContain(href);
    const lists = new Set(cases.flatMap((c) => (c.expect.kind === "find" || (c.expect.kind === "document" && c.expect.list) ? [c.expect.list] : [])));
    const opened = new Set(cases.flatMap((c) => (c.expect.kind === "page" ? [c.expect.href] : [])));
    for (const l of LISTS) expect(lists.has(l.id) || opened.has(l.href), l.id).toBe(true);
  });
});

describe("what the assistant never does", () => {
  const things = ["invoice INV-2026-0012", "the bill", "bill BILL-0003", "this payment", "the journal entry", "customer Abebe", "all invoices"];

  it("never acts on a request to delete, approve, void, send, post or reverse: the guide answers", () => {
    for (const verb of ["delete", "remove", "approve", "void", "cancel", "send", "email", "post", "reverse", "unpost", "archive", "reject"]) {
      for (const thing of things) expect(read(`${verb} ${thing}`), `${verb} ${thing}`).toEqual({ kind: "guide" });
    }
    expect(read("please delete invoice INV-2026-0012 for me")).toEqual({ kind: "guide" });
    expect(read("can you approve the bill from Total")).toEqual({ kind: "guide" });
  });

  it("never starts a new record from the number of one that exists", () => {
    expect(read("create invoice INV-2026-0012")).toEqual({ kind: "guide" });
    expect(read("new bill BILL-0045")).toEqual({ kind: "guide" });
    // A product's own code is not a document's number.
    expect(read("new item Laptop stand sku LS-01")).toMatchObject({ kind: "create", form: "product", said: { name: "Laptop stand", sku: "LS-01" } });
  });

  it("never writes a total, a tax or an account: only what was said, each line's price as the price of one", () => {
    const allowed = new Set(["party", "date", "due", "currency", "lines", "entries", "memo", "amount", "name", "email", "phone", "taxNumber", "price", "cost", "unit", "sku", "service"]);
    for (const c of cases) {
      const got = read(c.say, c.calendar);
      if (got.kind !== "create") continue;
      for (const key of Object.keys(got.said)) expect(allowed, `${c.say}: ${key}`).toContain(key);
      for (const line of got.said.lines ?? []) for (const key of Object.keys(line)) expect(["item", "quantity", "unit", "price"], `${c.say}: ${key}`).toContain(key);
    }
    // A total for several is the price of one only when it divides exactly; otherwise it is said back, not rounded.
    expect(read("invoice Abebe 5 bags for 6000")).toMatchObject({ said: { lines: [{ quantity: "5", unit: "bags", price: "1200.00" }] }, unused: [] });
    expect(read("invoice Abebe 7 boxes for 1,000")).toMatchObject({ said: { lines: [{ quantity: "7", unit: "boxes" }] }, unused: ["for 1,000"] });
  });

  it("takes a question to the guide, unless it asks for a figure a report shows", () => {
    for (const q of ["how do I create an invoice", "what is a trial balance", "why is my balance sheet out of balance", "can I edit a posted invoice", "should i use fifo", "is vat included in the price"]) {
      expect(read(q), q).toEqual({ kind: "guide" });
    }
    expect(read("what is my profit this month")).toEqual({ kind: "report", href: "/reports", period: { preset: "this_month" }, unread: null });
    expect(read("who owes me")).toEqual({ kind: "report", href: "/reports/ar-ageing", period: null, unread: null });
    expect(read("how much do we owe suppliers")).toEqual({ kind: "report", href: "/reports/ap-ageing", period: null, unread: null });
  });

  it("offers nothing for what it did not fully understand", () => {
    for (const say of ["", "   ", "hello", "thanks", "coffee", "abebe", "5000", "invoices that are overdue", "profit and loss compared with the budget by department", "payroll"]) {
      expect(read(say), say).toEqual({ kind: "guide" });
    }
    expect(read(Array.from({ length: 90 }, () => "invoice").join(" "))).toEqual({ kind: "guide" });
  });
});

describe("what it says back instead of dropping", () => {
  it("says back the words of a new record it could not use", () => {
    expect(read("new invoice for Abebe 5 bags of coffee at 1200 with 10% discount")).toMatchObject({ kind: "create", form: "invoice", unused: ["with 10% discount"] });
    expect(read("new expense of 2,500 for rent to Mekdes paid from petty cash")).toMatchObject({ kind: "create", form: "expense", unused: ["paid from petty cash"] });
    // A form it only opens says back everything after its name.
    expect(read("transfer 10,000 from CBE to petty cash")).toEqual({ kind: "create", form: "transfer", said: {}, unused: ["10,000 from CBE to petty cash"] });
  });

  it("says back a period it could not read or the report cannot show", () => {
    // A fiscal year named by a number is the year it starts in for some and the year it ends in for others.
    expect(read("profit and loss fy 2025")).toEqual({ kind: "report", href: "/reports", period: null, unread: "fy 2025" });
    expect(read("budget report this year")).toEqual({ kind: "report", href: "/reports/budget-vs-actuals", period: null, unread: "this year" });
    expect(read("financial health all time")).toEqual({ kind: "report", href: "/reports/financial-health", period: null, unread: "all time" });
  });
});

describe("the same words, the company's own way", () => {
  it("reads a typed date in the order the company writes dates", () => {
    expect(understand("bill from Total 500 dated 3/12/2026", day("gregorian", "DD/MM/YYYY"))).toMatchObject({ said: { date: "2026-12-03" } });
    expect(understand("bill from Total 500 dated 3/12/2026", day("gregorian", "MM/DD/YYYY"))).toMatchObject({ said: { date: "2026-03-12" } });
    expect(understand("bill from Total 500 dated 2026-12-03", day("gregorian", "MM/DD/YYYY"))).toMatchObject({ said: { date: "2026-12-03" } });
  });

  it("reads a typed date and a year in the company's calendar", () => {
    expect(read("bill from Total 12,500 dated 3/4/2019", "ethiopian")).toMatchObject({ said: { date: "2026-12-12" } });
    expect(read("profit and loss 2018", "ethiopian")).toMatchObject({ period: { from: "2025-09-11", to: "2026-09-10" } });
    expect(read("profit and loss 2018", "gregorian")).toMatchObject({ period: { from: "2018-01-01", to: "2018-12-31" } });
    // A year too far ahead to be the company's own is the other calendar's.
    expect(read("profit and loss 2026", "ethiopian")).toMatchObject({ period: { from: "2026-01-01", to: "2026-12-31" } });
  });

  it("reads an Ethiopian month by its name in either kind of company, and Pagume as its own days", () => {
    for (const calendar of ["gregorian", "ethiopian"] as const) {
      expect(read("profit and loss hidar", calendar), calendar).toMatchObject({ period: { from: "2026-11-10", to: "2026-12-09" } });
    }
    expect(read("sales report pagume", "ethiopian")).toMatchObject({ period: { from: "2026-09-06", to: "2026-09-10" } });
  });

  it("gives the same reading every time", () => {
    for (const c of cases.slice(0, 60)) expect(read(c.say, c.calendar)).toEqual(read(c.say, c.calendar));
  });
});

describe("one thing or the other", () => {
  it("looks for a customer, supplier or product named without \"new\", and starts one only when asked to", () => {
    expect(read("customer Abebe")).toEqual({ kind: "find", list: "customers", text: "Abebe", period: null });
    expect(read("new customer Abebe")).toMatchObject({ kind: "create", form: "customer", said: { name: "Abebe" } });
    expect(read("item coffee")).toEqual({ kind: "find", list: "products", text: "coffee", period: null });
  });

  it("opens one document by its number, the list when more than one is meant, and a new one otherwise", () => {
    expect(read("invoice 12")).toEqual({ kind: "document", number: "12", list: "invoices" });
    expect(read("invoices")).toEqual({ kind: "page", href: "/invoices" });
    expect(read("invoice")).toEqual({ kind: "create", form: "invoice", said: {}, unused: [] });
    expect(read("invoices for Abebe last month")).toEqual({ kind: "find", list: "invoices", text: "Abebe", period: { preset: "last_month" } });
  });

  it("offers both forms when a payment is said without its direction", () => {
    expect(read("record a payment")).toEqual({ kind: "create", form: "payment_in", or: "payment_out", said: {}, unused: [] });
    expect(read("payment from Abebe 5000")).toMatchObject({ form: "payment_in", said: { party: "Abebe", amount: "5000.00" } });
    expect(read("pay Total 3,000")).toMatchObject({ form: "payment_out", said: { party: "Total", amount: "3000.00" } });
    // Money spent on something is an expense, not a supplier paid off.
    expect(read("paid 450 for fuel")).toMatchObject({ form: "expense", said: { lines: [{ item: "fuel", price: "450.00" }] } });
  });

  it("takes \"bill\" as a supplier's bill, and a report whose name starts like a form as the report", () => {
    expect(read("I need to bill Abebe for 5 bags for 6000")).toMatchObject({ kind: "create", form: "bill", said: { party: "Abebe" } });
    expect(read("journal report this month")).toEqual({ kind: "report", href: "/reports/journal", period: { preset: "this_month" }, unread: null });
    expect(read("invoice list last month")).toEqual({ kind: "report", href: "/reports/invoice-list", period: { preset: "last_month" }, unread: null });
  });
});
