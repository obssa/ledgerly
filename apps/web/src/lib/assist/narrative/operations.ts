import type { ArAgeing, BudgetVsActuals, CashForecast, DocumentAnalysis, FinancialHealth } from "@/lib/api";
import { bucketLabel } from "@/lib/ageing";
import { parse, type Scaled } from "@/lib/decimal";
import { abs, amount, day, listOf, percent, percentOf, said, sum, type Explanation, type Part, type Sentence } from "./words";

const bigFirst = <T,>(rows: T[], v: (r: T) => Scaled): T[] => [...rows].sort((a, b) => (v(b) > v(a) ? 1 : v(b) < v(a) ? -1 : 0));

/**
 * The AR or AP ageing summary in words: the total owed, how much of it is past due and how much is in the oldest
 * period, who owes (or is owed) the most, and the credits not applied.
 */
export function explainAgeing(o: { ageing: ArAgeing; kind: "invoice" | "bill"; drill?: (contactId: string) => string | null }): Explanation {
  const a = o.ageing;
  const report = o.kind === "bill" ? "AP ageing" : "AR ageing";
  const buckets = a.buckets ?? [];
  const total = parse(a.totals.total ?? "0");
  const late = sum(buckets.slice(1).map((b) => a.totals[b]));
  const oldest = buckets.length > 1 ? buckets[buckets.length - 1] : null;
  const owing = a.rows.filter((r) => parse(r.total) > 0n);
  if (owing.length === 0 && total === 0n) {
    return { report, sentences: [said(o.kind === "bill" ? "Nothing is owed to suppliers on " : "No customer owes anything on ", day(a.as_of))] };
  }
  const out: Sentence[] = [o.kind === "bill"
    ? said("On ", day(a.as_of), ", you owe suppliers ", amount(total), " in all")
    : said("On ", day(a.as_of), ", customers owe ", amount(total), " in all")];
  if (total > 0n) {
    const share = percent(late, total);
    const old = oldest ? parse(a.totals[oldest] ?? "0") : 0n;
    out.push(late === 0n ? said("None of it is past due")
      : said(amount(late), share ? [" (", share, ")"] : null, " is past due", oldest && old !== 0n ? [", of which ", amount(old), ` is ${bucketLabel(oldest).toLowerCase()} late`] : null));
  }
  const top = bigFirst(owing, (r) => parse(r.total)).slice(0, 3);
  if (top.length) {
    const who = top.map((r) => (o.kind === "bill" ? ["you owe ", r.name, " ", amount(r.total, o.drill?.(r.contact_id))] : [r.name, " owes ", amount(r.total, o.drill?.(r.contact_id))]) as Part[]);
    out.push(said(top.length === 1 ? "Most: " : "The largest: ", listOf(who)));
  }
  const credits = parse(a.totals.not_applied ?? a.totals.credits ?? "0");
  if (credits < 0n) out.push(said("Credits not yet applied: ", amount(-credits), o.kind === "bill" ? ". Apply them to bills to pay less" : ". Apply them to invoices, or refund them"));
  return { report, sentences: out };
}

/** Budget vs actuals in words: income, costs and net income against the budget, and the accounts furthest from it. */
export function explainBudget(o: { report: BudgetVsActuals; href?: (code: string) => string | null }): Explanation {
  const t = o.report.totals;
  const s = o.report.sections;
  if (!t || !s) return { report: "Budget vs actuals", sentences: [] };
  const link = (code: string) => o.href?.(code) ?? null;
  const against = (label: string, actual: Scaled, budget: Scaled): Sentence =>
    said(label, amount(actual), " against a budget of ", amount(budget), budget !== 0n ? [": ", percent(actual, budget)!, " of budget"] : null);
  const out: Sentence[] = [against("Income was ", parse(t.income.total.actual), parse(t.income.total.budget))];
  out.push(against("Costs were ", parse(t.cost_of_sales.total.actual) + parse(t.expenses.total.actual), parse(t.cost_of_sales.total.budget) + parse(t.expenses.total.budget)));
  const net = parse(t.net_income.total.actual);
  out.push(said(net < 0n ? "Net loss was " : "Net income was ", amount(abs(net)), " against a budget of ", amount(t.net_income.total.budget)));
  const over = bigFirst([...s.cost_of_sales, ...s.expenses].filter((r) => parse(r.total.over) > 0n), (r) => parse(r.total.over)).slice(0, 3);
  if (over.length) out.push(said("Costs furthest over budget: ", listOf(over.map((r) => [`${r.name} `, amount(r.total.over, link(r.code)), " over"]))));
  const short = bigFirst(s.income.filter((r) => parse(r.total.over) < 0n), (r) => -parse(r.total.over)).slice(0, 2);
  if (short.length) out.push(said("Income furthest below budget: ", listOf(short.map((r) => [`${r.name} `, amount(-parse(r.total.over), link(r.code)), " short"]))));
  return { report: "Budget vs actuals", sentences: out };
}

/** The cash forecast in words: where cash is expected to go, its lowest week, and what is overdue. An estimate. */
export function explainCashForecast(o: { forecast: CashForecast }): Explanation {
  const f = o.forecast;
  const out: Sentence[] = [said(`Over the next ${f.weeks} weeks, cash is expected to go from `, amount(f.opening), " to ", amount(f.closing))];
  if (f.lowest) {
    out.push(f.goes_below_zero
      ? said("It goes below zero: the lowest is ", amount(f.lowest.closing), " in the week of ", day(f.lowest.from), ". Plan for that week now")
      : said("The lowest point is ", amount(f.lowest.closing), ", in the week of ", day(f.lowest.from)));
  }
  const r = parse(f.overdue.receivables);
  const p = parse(f.overdue.payables);
  if (r !== 0n || p !== 0n) out.push(said("Overdue: ", listOf([...(r !== 0n ? [["customers owe ", amount(r)] as Part[]] : []), ...(p !== 0n ? [[amount(p), " is owed to suppliers"] as Part[]] : [])])));
  out.push(said("This is an estimate, from open invoices and bills, cheques, recurring documents and orders as they stand today"));
  return { report: "Cash forecast", sentences: out };
}

/** Financial health in words: the ratios, each said as what it means. */
export function explainFinancialHealth(o: { health: FinancialHealth }): Explanation {
  const r = o.health.ratios;
  const out: Sentence[] = [];
  // Ratios are said as the report shows them, not as money.
  const num = (v: string): Part => v;
  if (r.current_ratio !== null) out.push(said("For every 1.00 owed in the coming year there is ", num(r.current_ratio), " in current assets (current ratio)",
    parse(r.current_ratio) < 100n ? ": less than what is owed" : null));
  if (r.quick_ratio !== null) out.push(said("Without stock, it is ", num(r.quick_ratio), " (quick ratio)"));
  if (r.cash_runway_months !== null) out.push(said("At the average monthly spending, cash lasts about ", num(r.cash_runway_months), " months"));
  if (r.dso_days !== null) out.push(said("Customers take about ", num(r.dso_days), " days to pay", r.dpo_days !== null ? [", and suppliers are paid in about ", num(r.dpo_days), " days"] : null));
  if (r.gross_margin !== null && r.net_margin !== null) out.push(said("Gross margin was ", { percent: r.gross_margin }, " and net margin ", { percent: r.net_margin }));
  return { report: "Financial health", sentences: out };
}

/** Sales or purchases analysis in words: the total, and how much rests on the largest customer, supplier, item or month. */
export function explainAnalysis(o: { analysis: DocumentAnalysis; href?: (key: string | null) => string | null }): Explanation {
  const a = o.analysis;
  const report = a.side === "sales" ? "Sales analysis" : "Purchases analysis";
  const total = parse(a.totals.amount);
  const rows = bigFirst(a.rows.filter((r) => parse(r.amount) > 0n), (r) => parse(r.amount));
  if (rows.length === 0) return { report, sentences: [said(a.side === "sales" ? "There were no sales in this period" : "There were no purchases in this period")] };
  const documents = a.rows.reduce((n, r) => n + r.documents, 0);
  const out: Sentence[] = [said(a.side === "sales" ? "Sales were " : "Purchases were ", amount(total), a.group !== "item" ? ` over ${documents} ${documents === 1 ? "document" : "documents"}` : null, ", before tax")];
  const first = rows[0];
  const what = a.group === "month" ? "month" : a.group === "item" ? "item" : a.side === "sales" ? "customer" : "supplier";
  const share = percent(parse(first.amount), total);
  out.push(said(`The largest ${what}, ${first.label}, was `, amount(first.amount, o.href?.(first.key)), share ? [": ", share, " of the total"] : null));
  if (rows.length > 3 && a.group !== "month") {
    const three = percentOf(sum(rows.slice(0, 3).map((r) => r.amount)), total);
    if (three) out.push(said(`The largest three ${what === "item" ? "items" : `${what}s`} together were `, { percent: three }, " of the total", Number(three) >= 75 ? ". Much rests on few" : null));
  }
  if (a.group === "month" && rows.length > 1) {
    const low = rows[rows.length - 1];
    out.push(said("The smallest month was ", low.label, ": ", amount(low.amount, o.href?.(low.key))));
  }
  return { report, sentences: out };
}
