import type { BalanceSheet, CashFlowStatement, TrialBalanceRow } from "@/lib/api";
import { parse, type Scaled } from "@/lib/decimal";
import { trialTotals } from "@/lib/ledger";
import { abs, amount, day, listOf, moved, said, type Explanation, type Sentence } from "./words";

const largest = <T extends { amount: string }>(rows: T[], n: number): T[] =>
  rows.filter((r) => parse(r.amount) > 0n).sort((a, b) => (parse(b.amount) > parse(a.amount) ? 1 : parse(b.amount) < parse(a.amount) ? -1 : 0)).slice(0, n);

/**
 * The balance sheet in words: what the company owned and owed at the date and the equity left, whether it balances,
 * the largest assets and liabilities, and with a date compared how assets and liabilities moved.
 */
export function explainBalanceSheet(o: {
  sheet: BalanceSheet; asOf: string; previous?: BalanceSheet | null; previousLabel?: string | null; href?: (code: string) => string | null;
}): Explanation {
  const e = o.sheet.equation;
  const assets = parse(e.assets);
  const liabilities = parse(e.liabilities);
  const equity = parse(e.liabilities_and_equity) - liabilities;
  const link = (code: string) => o.href?.(code) ?? null;
  if (assets === 0n && liabilities === 0n && equity === 0n) {
    return { report: "Balance sheet", sentences: [said("Nothing is in the books yet on ", day(o.asOf))] };
  }
  const out: Sentence[] = [
    said("On ", day(o.asOf), ", the company owned ", amount(assets), " and owed ", amount(liabilities), equity < 0n
      ? [", so equity is negative: ", amount(equity), ". Liabilities are more than assets"]
      : [", leaving equity of ", amount(equity)]),
  ];
  if (!e.balanced) out.push(said("Assets and liabilities plus equity differ by ", amount(abs(parse(e.difference))), ". Look at the trial balance on the same date"));
  const profit = parse(e.profit_to_date);
  if (profit !== 0n) out.push(said("Equity includes ", profit < 0n ? "a loss of " : "a profit of ", amount(abs(profit)), " not yet closed to retained earnings"));
  const big = largest(o.sheet.sections.assets, 3);
  if (big.length) out.push(said(big.length === 1 ? "The largest asset: " : "The largest assets: ", listOf(big.map((r) => [`${r.name} `, amount(r.amount, link(r.code))]))));
  const owed = largest(o.sheet.sections.liabilities, 2);
  if (owed.length) out.push(said(owed.length === 1 ? "The largest liability: " : "The largest liabilities: ", listOf(owed.map((r) => [`${r.name} `, amount(r.amount, link(r.code))]))));
  if (o.previous) {
    const p = o.previous.equation;
    out.push(said(`Since ${o.previousLabel ?? "the date compared"}, assets `, moved(assets, parse(p.assets)), " and liabilities ", moved(liabilities, parse(p.liabilities))));
  }
  return { report: "Balance sheet", sentences: out };
}

/** "brought in 5,000.00" or "used 5,000.00". */
const flow = (v: Scaled): Sentence => (v < 0n ? ["used ", amount(-v)] : ["brought in ", amount(v)]);

/**
 * The cash flow statement in words: how cash moved over the period, what each kind of activity brought in or used, and
 * how the operating cash differs from the net profit.
 */
export function explainCashFlow(o: { flow: CashFlowStatement; href?: (code: string) => string | null }): Explanation {
  const f = o.flow;
  const opening = parse(f.opening_cash);
  const closing = parse(f.closing_cash);
  const link = (code: string) => o.href?.(code) ?? null;
  const out: Sentence[] = [said("Cash went from ", amount(opening), " to ", amount(closing), closing === opening ? ": no change" : [": ", closing > opening ? "up " : "down ", amount(abs(closing - opening))])];
  const parts = (["operating", "investing", "financing"] as const).map((k) => [k, parse(f.totals[k])] as const).filter(([, v]) => v !== 0n);
  const words = { operating: "Operating activities ", investing: "investing ", financing: "financing " };
  if (parts.length) out.push(said(listOf(parts.map(([k, v], i) => [i === 0 ? words[k].replace(/^./, (c) => c.toUpperCase()) : words[k], ...flow(v)]))));
  const net = parse(f.net_profit);
  const operating = parse(f.totals.operating);
  if (operating !== net) {
    const others = f.sections.operating.filter((l) => parse(l.amount) !== 0n)
      .sort((a, b) => (abs(parse(b.amount)) > abs(parse(a.amount)) ? 1 : abs(parse(b.amount)) < abs(parse(a.amount)) ? -1 : 0)).slice(0, 2);
    out.push(said(net < 0n ? "The net loss was " : "The net profit was ", amount(abs(net)), "; operating cash was ", amount(abs(operating - net)),
      operating > net ? " more" : " less", others.length ? [", mostly from ", ...listOf(others.map((l) => [`${l.name} `, { amount: l.amount, signed: true, ...(link(l.code) ? { href: link(l.code) } : {}) }]))] : null));
  }
  if (!f.balanced) out.push(said("The statement does not agree with the change in the cash accounts. Look at the cash accounts' lines"));
  return { report: "Cash flow", sentences: out };
}

/** The trial balance in words: whether debits equal credits, and how many accounts carry a balance. */
export function explainTrialBalance(o: { rows: TrialBalanceRow[]; asOf: string }): Explanation {
  const t = trialTotals(o.rows);
  const withBalance = o.rows.filter((r) => parse(r.debit || "0") !== 0n || parse(r.credit || "0") !== 0n).length;
  if (withBalance === 0) return { report: "Trial balance", sentences: [said("No account has a balance on ", day(o.asOf))] };
  const out: Sentence[] = [t.balanced
    ? said("On ", day(o.asOf), ", debits and credits both come to ", amount(t.debit), ": the trial balance balances")
    : said("On ", day(o.asOf), ", debits come to ", amount(t.debit), " and credits to ", amount(t.credit), ": they differ by ", amount(abs(parse(t.debit) - parse(t.credit))))];
  out.push(said(withBalance === 1 ? "One account has a balance" : `${withBalance} accounts have a balance`));
  return { report: "Trial balance", sentences: out };
}
