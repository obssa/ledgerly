import type { BalanceSheet, BalanceSheetAccount, BalanceSheetGroup, CashFlowStatement, DirectCashFlow, ProfitAndLoss } from "./api";
import type { Collapse } from "./trialTree";
import { amountChange, mergeRows, pctChange, shows, type Diff, type Line } from "./compare";
import type { Cell } from "./csv";
import { parse, toString } from "./decimal";

/*
 * The financial statements as lines with a value per period (the report's own period first, then each comparison):
 * the same lines on screen (CompareTable) and in the CSV and Excel files, so they always agree.
 */

const heading = (key: string, label: string, n: number): Line => ({ key: `h:${key}`, label, kind: "heading", values: Array(n).fill(null) });
const total = (key: string, label: string, values: (string | null)[], kind: Line["kind"] = "total"): Line => ({ key: `t:${key}`, label, kind, values });

/** The profit and loss: income, cost of goods sold, gross profit, expenses, net profit; other comprehensive income when any. */
export function profitAndLossLines(results: ProfitAndLoss[]): Line[] {
  const n = results.length;
  const out: Line[] = [];
  const section = (key: "income" | "cost_of_sales" | "expenses", title: string) => {
    out.push(heading(key, title, n));
    out.push(...mergeRows(results.map((r) => r.sections[key]), (r) => r.code, (r) => r.current, (r) => r.name, (r) => r.code));
    out.push(total(key, `Total ${title.toLowerCase()}`, results.map((r) => r.totals[key].current)));
  };
  section("income", "Income");
  section("cost_of_sales", "Cost of goods sold");
  out.push(total("gross_profit", "Gross profit", results.map((r) => r.totals.gross_profit.current), "key"));
  section("expenses", "Expenses");
  out.push(total("net_profit", "Net profit before tax", results.map((r) => r.totals.net_profit.current), "grand"));
  const oci = results.map((r) => r.totals.other_comprehensive_income?.current ?? null);
  if (oci.some((v) => v !== null && Number(v) !== 0)) {
    out.push(total("oci", "Other comprehensive income: revaluation surplus", oci, "key"));
    out.push(total("tci", "Total comprehensive income", results.map((r) => r.totals.total_comprehensive_income?.current ?? null), "grand"));
  }
  return out;
}

/**
 * The balance sheet. With the API's groups (`layout`) and accounts: Assets (Current assets: Bank and cash, Accounts
 * receivable, Other current assets; Fixed assets; Other assets), Liabilities (Current: Accounts payable, Other current;
 * Long-term), Equity with the profit not yet closed to retained earnings inside it (IFRS for SMEs counts the period's
 * profit in equity), then Total liabilities and equity. Each group has its total; a sub-account sits under its parent,
 * which ends with its own total; a group or a parent can be folded into one line (`collapse`, lib/trialTree.ts).
 * Without them (an older API), the accounts of each section in a flat list.
 */
export function balanceSheetLines(results: BalanceSheet[], collapse: Collapse = { all: false, codes: new Set() }): Line[] {
  const n = results.length;
  const layout = results[0]?.layout;
  if (!layout || !results.every((r) => r.accounts)) return flatBalanceSheet(results);
  const folded = (key: string, top: boolean) => (collapse.all && !top) || collapse.codes.has(key);

  // Every account listed at any date, with its amount at each, under its parent where the parent is listed.
  type Node = { a: BalanceSheetAccount; own: (string | null)[]; children: Node[] };
  const nodes = new Map<string, Node>();
  results.forEach((r, i) => (r.accounts ?? []).forEach((a) => {
    let node = nodes.get(a.account_id);
    if (!node) { node = { a, own: Array(n).fill(null), children: [] }; nodes.set(a.account_id, node); }
    node.own[i] = a.amount;
  }));
  const roots = new Map<string, Node[]>();
  for (const node of nodes.values()) {
    const parent = node.a.parent_id ? nodes.get(node.a.parent_id) : undefined;
    if (parent && parent !== node) parent.children.push(node);
    else roots.set(node.a.group, [...(roots.get(node.a.group) ?? []), node]);
  }
  const byCode = (x: Node, y: Node) => x.a.code.localeCompare(y.a.code, undefined, { numeric: true });
  const add = (xs: bigint[], ys: bigint[]) => xs.map((x, i) => x + ys[i]);
  const zero = () => Array<bigint>(n).fill(0n);
  const seen = new Set<Node>();
  const rolled = (node: Node): bigint[] => node.children.filter((c) => c !== node).reduce((t, c) => add(t, rolled(c)), node.own.map((v) => parse(v ?? "0")));
  const strings = (xs: bigint[]) => xs.map((x) => toString(x));

  const out: Line[] = [];
  const account = (node: Node, depth: number) => {
    if (seen.has(node)) return;
    seen.add(node);
    const base = { code: node.a.code, depth, keep: true, drill: true };
    if (node.children.length === 0) {
      out.push({ ...base, key: `a:${node.a.account_id}`, label: node.a.name, kind: "row", values: node.own });
      return;
    }
    if (folded(node.a.code, false)) {
      out.push({ ...base, key: `a:${node.a.account_id}`, label: node.a.name, kind: "row", values: strings(rolled(node)), subs: true, fold: { key: node.a.code, folded: true } });
      return;
    }
    out.push({ ...base, key: `a:${node.a.account_id}`, label: node.a.name, kind: "row", values: node.own, fold: { key: node.a.code, folded: false } });
    for (const c of [...node.children].sort(byCode)) account(c, depth + 1);
    out.push({ ...base, key: `ta:${node.a.account_id}`, label: `Total ${node.a.name}`, kind: "total", values: strings(rolled(node)), subs: true });
  };

  // The accounts under a group (its own, or its groups'), and their sum at each date.
  const leaves = (g: BalanceSheetGroup): string[] => (g.children.length ? g.children.flatMap(leaves) : [g.key]);
  const inGroup = (g: BalanceSheetGroup) => leaves(g).flatMap((k) => roots.get(k) ?? []);
  const sum = (g: BalanceSheetGroup) => inGroup(g).reduce((t, node) => add(t, rolled(node)), zero());

  const group = (g: BalanceSheetGroup, depth: number) => {
    if (inGroup(g).length === 0) return;
    const key = `g.${g.key}`;
    if (folded(key, false)) {
      out.push({ key: `f:${g.key}`, label: g.label, kind: "total", values: strings(sum(g)), depth, keep: true, fold: { key, folded: true } });
      return;
    }
    out.push({ key: `h:${g.key}`, label: g.label, kind: "heading", values: Array(n).fill(null), depth, fold: { key, folded: false } });
    if (g.children.length) g.children.forEach((c) => group(c, depth + 1));
    else for (const node of [...(roots.get(g.key) ?? [])].sort(byCode)) account(node, depth + 1);
    out.push({ key: `t:${g.key}`, label: `Total ${g.label.toLowerCase()}`, kind: "total", values: strings(sum(g)), depth, keep: true });
  };

  for (const section of layout) {
    const equity = section.key === "equity";
    const totals = results.map((r) => equity ? toString(parse(r.equation.equity) + parse(r.equation.profit_to_date))
      : r.equation[section.key as "assets" | "liabilities"]);
    const key = `g.${section.key}`;
    if (folded(key, true)) {
      out.push({ key: `f:${section.key}`, label: section.label, kind: "total", values: totals, depth: 0, keep: true, fold: { key, folded: true } });
      continue;
    }
    out.push({ key: `h:${section.key}`, label: section.label, kind: "heading", values: Array(n).fill(null), depth: 0, fold: { key, folded: false } });
    if (section.children.length) section.children.forEach((c) => group(c, 1));
    else for (const node of [...(roots.get(section.key) ?? [])].sort(byCode)) account(node, 1);
    if (equity) out.push({ key: "t:profit", label: "Profit for the year, not yet closed", kind: "row", values: results.map((r) => r.equation.profit_to_date), depth: 1, keep: true });
    out.push({ key: `t:${section.key}`, label: `Total ${section.label.toLowerCase()}`, kind: "total", values: totals, depth: 0, keep: true });
  }
  out.push(total("le", "Total liabilities and equity", results.map((r) => r.equation.liabilities_and_equity), "grand"));
  return out;
}

/** Every key that folds on a balance sheet (groups below the three sections, and parent accounts), for "Collapse all". */
export const balanceSheetFolds = (lines: Line[]): string[] => [...new Set(lines.flatMap((l) => (l.fold && !["g.assets", "g.liabilities", "g.equity"].includes(l.fold.key) ? [l.fold.key] : [])))];

/** The balance sheet as a flat list of each section's accounts (an API without groups). */
function flatBalanceSheet(results: BalanceSheet[]): Line[] {
  const n = results.length;
  const out: Line[] = [];
  for (const [key, title] of [["assets", "Assets"], ["liabilities", "Liabilities"], ["equity", "Equity"]] as const) {
    out.push(heading(key, title, n));
    const rows = mergeRows(results.map((r) => r.sections[key]), (r) => r.code, (r) => r.amount, (r) => r.name, (r) => r.code);
    out.push(...rows.sort((a, b) => (a.code ?? "").localeCompare(b.code ?? "")).map((l) => ({ ...l, drill: true })));
    if (key === "equity") {
      out.push({ key: "t:profit", label: "Profit for the year, not yet closed", kind: "row", values: results.map((r) => r.equation.profit_to_date) });
      out.push(total(key, "Total equity", results.map((r) => toString(parse(r.equation.equity) + parse(r.equation.profit_to_date)))));
    } else {
      out.push(total(key, `Total ${title.toLowerCase()}`, results.map((r) => r.equation[key])));
    }
  }
  out.push(total("le", "Total liabilities and equity", results.map((r) => r.equation.liabilities_and_equity), "grand"));
  return out;
}

const CASH_SECTIONS = [["operating", "Operating activities"], ["investing", "Investing activities"], ["financing", "Financing activities"]] as const;

function cashFoot(results: { net_change: string; opening_cash: string; closing_cash: string }[]): Line[] {
  return [
    total("net_change", "Net change in cash", results.map((r) => r.net_change), "key"),
    { key: "t:opening", label: "Cash at the start", kind: "row", values: results.map((r) => r.opening_cash) },
    total("closing", "Cash at the end", results.map((r) => r.closing_cash), "grand"),
  ];
}

/** The cash flow statement, indirect method: net profit, adjustments and working capital, investing, financing. */
export function cashFlowLines(results: CashFlowStatement[]): Line[] {
  const n = results.length;
  const out: Line[] = [];
  for (const [key, title] of CASH_SECTIONS) {
    out.push(heading(key, title, n));
    if (key === "operating") out.push({ key: "r:net_profit", label: "Net profit for the period", kind: "row", values: results.map((r) => r.net_profit) });
    out.push(...mergeRows(results.map((r) => r.sections[key]), (r) => `${r.code}|${r.name}`, (r) => r.amount, (r) => r.name, (r) => r.code));
    out.push(total(key, `Cash from ${title.toLowerCase()}`, results.map((r) => r.totals[key])));
  }
  return [...out, ...cashFoot(results)];
}

/** The cash flow statement, direct method: what the cash accounts received and paid, by what it was for. */
export function directCashFlowLines(results: DirectCashFlow[]): Line[] {
  const n = results.length;
  const out: Line[] = [];
  const groups = { operating: ["customers", "suppliers", "employees", "taxes", "other"], investing: ["investing"], financing: ["financing"] } as const;
  for (const [key, title] of CASH_SECTIONS) {
    out.push(heading(key, title, n));
    const keys = groups[key] as readonly string[];
    out.push(...mergeRows(results.map((r) => r.lines.filter((l) => keys.includes(l.key))), (l) => l.key, (l) => l.amount, (l) => l.label));
    out.push(total(key, `Cash from ${title.toLowerCase()}`, results.map((r) => r.totals[key])));
  }
  return [...out, ...cashFoot(results)];
}

/** The lines as a file's rows: Code, Account, a column per period, then the change columns asked for. */
export function lineCells(lines: Line[], headers: string[], diff: Diff, extra?: { header: string; value: (l: Line) => string }, first = "Account", codes = true): Cell[][] {
  const compared = headers.length > 1;
  const amount = compared && (diff === "amount" || diff === "both");
  const pct = compared && (diff === "pct" || diff === "both");
  const code = (c: Cell): Cell[] => (codes ? [c] : []);
  // A line under its group or parent is indented, as on screen.
  const label = (l: Line) => `${"    ".repeat(l.depth ?? 0)}${l.label}`;
  const rows: Cell[][] = [[...code("Code"), first, ...headers, ...(extra ? [extra.header] : []), ...(amount ? ["Change"] : []), ...(pct ? ["% change"] : [])]];
  for (const l of lines.filter(shows)) {
    if (l.kind === "heading") { rows.push([...code(null), label(l)]); continue; }
    rows.push([...code(l.kind === "row" ? l.code ?? null : null), label(l), ...l.values, ...(extra ? [extra.value(l)] : []), ...(amount ? [amountChange(l.values)] : []), ...(pct ? [pctChange(l.values)] : [])]);
  }
  return rows;
}
