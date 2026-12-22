import { describe, expect, it } from "vitest";
import type { ArAgeing, BalanceSheet, CashForecast, ProfitAndLoss } from "@/lib/api";
import { parse } from "@/lib/decimal";
import { explainProfitAndLoss } from "./profitAndLoss";
import { explainBalanceSheet, explainTrialBalance } from "./statements";
import { explainAgeing, explainCashForecast } from "./operations";
import { percentOf, plainText, type Explanation, type Part } from "./words";

const row = (code: string, name: string, current: string) => ({ code, name, current, previous: null });
const tot = (current: string) => ({ current, previous: null });

const november: ProfitAndLoss = {
  sections: {
    income: [row("4000", "Sales", "98000.00"), row("4100", "Services", "19000.00")],
    cost_of_sales: [row("5000", "Cost of goods sold", "30500.00")],
    expenses: [row("6100", "Fuel", "6000.00"), row("6200", "Salaries", "36000.00"), row("6300", "Rent", "10000.00")],
  },
  totals: { income: tot("117000.00"), cost_of_sales: tot("30500.00"), gross_profit: tot("86500.00"), expenses: tot("52000.00"), net_profit: tot("34500.00") },
};
const december: ProfitAndLoss = {
  sections: {
    income: [row("4000", "Sales", "100000.00"), row("4100", "Services", "20000.00")],
    cost_of_sales: [row("5000", "Cost of goods sold", "30000.00")],
    expenses: [row("6100", "Fuel", "15800.00"), row("6200", "Salaries", "40000.00"), row("6300", "Rent", "10000.00")],
  },
  totals: { income: tot("120000.00"), cost_of_sales: tot("30000.00"), gross_profit: tot("90000.00"), expenses: tot("65800.00"), net_profit: tot("24200.00") },
};

const text = (e: Explanation) => e.sentences.map(plainText);
const amounts = (e: Explanation) => e.sentences.flat().filter((p): p is Extract<Part, { amount: string }> => typeof p === "object" && "amount" in p);
/** Every figure a report holds, and the differences between them: what a sentence may say. */
const figuresOf = (...reports: ProfitAndLoss[]) => {
  const all = reports.flatMap((r) => [...Object.values(r.totals).map((t) => t!.current), ...Object.values(r.sections).flat().map((x) => x.current)]);
  return new Set(all.map((v) => parse(v)));
};

describe("explain this report: the profit and loss", () => {
  it("says the profit, how it moved and what moved it, against the period compared", () => {
    const e = explainProfitAndLoss({ current: december, previous: november, previousLabel: "Nov 2026", href: (c) => `/ledger?code=${c}`, why: true });
    expect(text(e)).toEqual([
      "Net profit was 24,200.00, down 10,300.00 (29.9%) on Nov 2026.",
      "Income rose 3,000.00 (2.6%) and costs rose 13,300.00 (16.1%).",
      "Most of the change: Fuel +9,800.00, Salaries +4,000.00 and Sales +2,000.00.",
    ]);
    // Each account's change is the report's two figures apart, links to its lines and can be asked Why?.
    const changes = amounts(e).filter((p) => p.signed);
    expect(changes.map((p) => [p.amount, p.href, p.why])).toEqual([
      ["9800.00", "/ledger?code=6100", "6100"], ["4000.00", "/ledger?code=6200", "6200"], ["2000.00", "/ledger?code=4000", "4000"]]);
    const by = (r: ProfitAndLoss, code: string) => parse(Object.values(r.sections).flat().find((x) => x.code === code)!.current);
    for (const p of changes) expect(parse(p.amount)).toBe(by(december, p.why!) - by(november, p.why!));
    expect(parse(amounts(e)[0].amount)).toBe(parse(december.totals.net_profit.current));
  });

  it("with nothing compared, says the margins and the largest costs, each figure the report's own", () => {
    const e = explainProfitAndLoss({ current: december });
    expect(text(e)).toEqual([
      "Net profit was 24,200.00 on income of 120,000.00 and costs of 95,800.00.",
      "Gross margin was 75.0% and net margin 20.2%.",
      "Most income came from Sales: 100,000.00 (83.3% of income).",
      "The largest costs: Salaries 40,000.00, Cost of goods sold 30,000.00 and Fuel 15,800.00.",
    ]);
    const known = figuresOf(december);
    known.add(parse(december.totals.cost_of_sales.current) + parse(december.totals.expenses.current));
    for (const p of amounts(e)) expect(known.has(parse(p.amount))).toBe(true);
    expect(amounts(e).some((p) => p.why)).toBe(false);
  });

  it("says a loss as a loss, and a period with nothing in it as such", () => {
    const loss = { ...december, totals: { ...december.totals, net_profit: tot("-4200.00") } };
    expect(text(explainProfitAndLoss({ current: loss }))[0]).toBe("Net loss was 4,200.00 on income of 120,000.00 and costs of 95,800.00.");
    const empty: ProfitAndLoss = { sections: { income: [], cost_of_sales: [], expenses: [] },
      totals: { income: tot("0.00"), cost_of_sales: tot("0.00"), gross_profit: tot("0.00"), expenses: tot("0.00"), net_profit: tot("0.00") } };
    expect(text(explainProfitAndLoss({ current: empty }))).toEqual(["Nothing was earned or spent in this period."]);
  });
});

describe("explain this report: the balance sheet, trial balance, ageing and forecast", () => {
  it("says what was owned and owed, and the largest of each", () => {
    const sheet: BalanceSheet = {
      sections: {
        assets: [{ code: "1000", name: "Bank", amount: "150000.00" }, { code: "1100", name: "Accounts receivable", amount: "200000.00" }, { code: "1200", name: "Inventory", amount: "150000.00" }],
        liabilities: [{ code: "2000", name: "Accounts payable", amount: "120000.00" }, { code: "2500", name: "Loan", amount: "80000.00" }],
        equity: [{ code: "3000", name: "Share capital", amount: "250000.00" }],
      },
      equation: { assets: "500000.00", liabilities: "200000.00", equity: "250000.00", profit_to_date: "50000.00", liabilities_and_equity: "500000.00", difference: "0.00", balanced: true },
    };
    expect(text(explainBalanceSheet({ sheet, asOf: "2026-11-30" }))).toEqual([
      "On 2026-11-30, the company owned 500,000.00 and owed 200,000.00, leaving equity of 300,000.00.",
      "Equity includes a profit of 50,000.00 not yet closed to retained earnings.",
      "The largest assets: Accounts receivable 200,000.00, Bank 150,000.00 and Inventory 150,000.00.",
      "The largest liabilities: Accounts payable 120,000.00 and Loan 80,000.00.",
    ]);
  });

  it("says whether the trial balance balances", () => {
    const rows = [{ account_id: "a", code: "1000", name: "Bank", type: "asset", debit: "700.00", credit: "0.00" },
      { account_id: "b", code: "3000", name: "Capital", type: "equity", debit: "0.00", credit: "700.00" }];
    expect(text(explainTrialBalance({ rows, asOf: "2026-11-30" }))).toEqual([
      "On 2026-11-30, debits and credits both come to 700.00: the trial balance balances.", "2 accounts have a balance."]);
    expect(text(explainTrialBalance({ rows: [rows[0]], asOf: "2026-11-30" }))[0]).toBe("On 2026-11-30, debits come to 700.00 and credits to 0.00: they differ by 700.00.");
  });

  it("says how much customers owe, how late, who owes most and the credits not applied", () => {
    const ageing: ArAgeing = {
      as_of: "2026-11-30", buckets: ["current", "days_1_30", "days_31_60", "days_61_90", "over_90"],
      rows: [{ contact_id: "c", name: "Tomoca", credits: "0.00", total: "15000.00" }, { contact_id: "a", name: "Abebe Trading", credits: "0.00", total: "40000.00" },
        { contact_id: "b", name: "Sheger Hotel", credits: "-2000.00", total: "28000.00" }],
      totals: { current: "50000.00", days_1_30: "20000.00", days_31_60: "10000.00", days_61_90: "0.00", over_90: "5000.00", not_applied: "-2000.00", credits: "-2000.00", total: "83000.00" },
    };
    const e = explainAgeing({ ageing, kind: "invoice", drill: (id) => `/reports/ar-ageing?contact_id=${id}` });
    expect(text(e)).toEqual([
      "On 2026-11-30, customers owe 83,000.00 in all.",
      "35,000.00 (42.2%) is past due, of which 5,000.00 is over 90 days late.",
      "The largest: Abebe Trading owes 40,000.00, Sheger Hotel owes 28,000.00 and Tomoca owes 15,000.00.",
      "Credits not yet applied: 2,000.00. Apply them to invoices, or refund them.",
    ]);
    expect(amounts(e).find((p) => p.amount === "40000.00")?.href).toBe("/reports/ar-ageing?contact_id=a");
    expect(text(explainAgeing({ ageing, kind: "bill" }))[0]).toBe("On 2026-11-30, you owe suppliers 83,000.00 in all.");
  });

  it("says where cash is expected to go, and calls it an estimate", () => {
    const forecast: CashForecast = { as_of: "2026-12-22", weeks: 13, opening: "100000.00", closing: "80000.00", goes_below_zero: false,
      overdue: { receivables: "5000.00", payables: "0.00" }, lowest: { week: 3, from: "2027-01-04", closing: "20000.00" }, data: [] };
    expect(text(explainCashForecast({ forecast }))).toEqual([
      "Over the next 13 weeks, cash is expected to go from 100,000.00 to 80,000.00.",
      "The lowest point is 20,000.00, in the week of 2027-01-04.",
      "Overdue: customers owe 5,000.00.",
      "This is an estimate, from open invoices and bills, cheques, recurring documents and orders as they stand today.",
    ]);
  });
});

describe("explain this report: percentages", () => {
  it("rounds half away from zero to one decimal, and has none of nothing", () => {
    expect(percentOf(parse("1"), parse("3"))).toBe("33.3");
    expect(percentOf(parse("2"), parse("3"))).toBe("66.7");
    expect(percentOf(parse("-50"), parse("200"))).toBe("-25.0");
    expect(percentOf(parse("5"), 0n)).toBeNull();
  });
});
