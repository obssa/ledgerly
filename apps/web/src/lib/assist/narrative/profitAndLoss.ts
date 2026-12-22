import type { ProfitAndLoss, ProfitAndLossRow } from "@/lib/api";
import { parse, type Scaled } from "@/lib/decimal";
import { abs, amount, listOf, moved, percent, said, signed, type Explanation, type Sentence } from "./words";

type Row = ProfitAndLossRow & { section: "income" | "cost_of_sales" | "expenses" };

const rowsOf = (r: ProfitAndLoss): Row[] =>
  (["income", "cost_of_sales", "expenses"] as const).flatMap((section) => r.sections[section].map((row) => ({ ...row, section })));

/**
 * The profit and loss in words: the net profit (and how it moved against the period compared), income and costs, then
 * the accounts that moved it most, or with nothing compared the largest costs and the margins. `href` is the link to
 * an account's lines for the period shown (the report's own); with `why`, the accounts that moved most can be asked
 * "Why?" (assist/explain, on the accrual basis only).
 */
export function explainProfitAndLoss(o: {
  current: ProfitAndLoss;
  previous?: ProfitAndLoss | null;
  /** What the period compared is called on the report: "Nov 2026", "2025/26". */
  previousLabel?: string | null;
  href?: (code: string) => string | null;
  why?: boolean;
}): Explanation {
  const t = o.current.totals;
  const income = parse(t.income.current);
  const costs = parse(t.cost_of_sales.current) + parse(t.expenses.current);
  const net = parse(t.net_profit.current);
  const out: Sentence[] = [];
  const rows = rowsOf(o.current);
  if (income === 0n && costs === 0n && rows.every((r) => parse(r.current) === 0n)) {
    return { report: "Profit and loss", sentences: [said("Nothing was earned or spent in this period")] };
  }
  const link = (code: string) => o.href?.(code) ?? null;
  const prev = o.previous ?? null;
  const label = o.previousLabel ?? "the period before";

  if (prev) {
    const pt = prev.totals;
    const was = parse(pt.net_profit.current);
    const change = net - was;
    out.push(said(net < 0n ? "Net loss was " : "Net profit was ", amount(abs(net)),
      change === 0n ? [`, the same as ${label}`] : [", ", ...moved(net, was, "up", "down"), ` on ${label}`]));
    const wasCosts = parse(pt.cost_of_sales.current) + parse(pt.expenses.current);
    out.push(said("Income ", moved(income, parse(pt.income.current)), " and costs ", moved(costs, wasCosts)));
    // The accounts that moved the profit most, either way; an account in one period only counts from nil.
    const before = new Map(rowsOf(prev).map((r) => [r.code, r]));
    const all = new Map<string, { row: Row; change: Scaled }>();
    for (const r of rows) all.set(r.code, { row: r, change: parse(r.current) - parse(before.get(r.code)?.current ?? "0") });
    for (const r of before.values()) if (!all.has(r.code)) all.set(r.code, { row: r, change: -parse(r.current) });
    const top = [...all.values()].filter((c) => c.change !== 0n)
      .sort((a, b) => (abs(b.change) > abs(a.change) ? 1 : abs(b.change) < abs(a.change) ? -1 : a.row.code.localeCompare(b.row.code))).slice(0, 3);
    if (top.length > 0 && change !== 0n) {
      out.push(said("Most of the change: ", listOf(top.map((c) => [`${c.row.name} `, signed(c.change, link(c.row.code), o.why ? c.row.code : undefined)]))));
    }
  } else {
    out.push(said(net < 0n ? "Net loss was " : "Net profit was ", amount(abs(net)), " on income of ", amount(income), " and costs of ", amount(costs)));
    if (income > 0n) {
      const gross = percent(parse(t.gross_profit.current), income);
      const kept = percent(net, income);
      if (kept) {
        out.push(said(parse(t.cost_of_sales.current) !== 0n && gross ? ["Gross margin was ", gross, " and net margin "] : ["Net margin was "], kept));
      }
      const sales = rows.filter((r) => r.section === "income" && parse(r.current) > 0n).sort((a, b) => (parse(b.current) > parse(a.current) ? 1 : -1));
      if (sales.length > 1) {
        const share = percent(parse(sales[0].current), income);
        out.push(said("Most income came from ", sales[0].name, ": ", amount(sales[0].current, link(sales[0].code)), share ? [" (", share, " of income)"] : null));
      }
    }
    const largest = rows.filter((r) => r.section !== "income" && parse(r.current) > 0n)
      .sort((a, b) => (parse(b.current) > parse(a.current) ? 1 : parse(b.current) < parse(a.current) ? -1 : a.code.localeCompare(b.code))).slice(0, 3);
    if (largest.length > 0) {
      out.push(said(largest.length === 1 ? "The largest cost: " : "The largest costs: ", listOf(largest.map((r) => [`${r.name} `, amount(r.current, link(r.code))]))));
    }
  }
  return { report: "Profit and loss", sentences: out };
}
