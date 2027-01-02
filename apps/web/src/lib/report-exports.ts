import "server-only";
import { apiQuery, pickFilters, type FilterReport } from "./reportFilters";
import { TX_REPORTS, column, pickColumns, pickSort, sortRows, statusLabel, totals, typeLabel, type TxColumn, type TxRow } from "./transactionColumns";
import { ApiError, ledgerly } from "./api";
import { entryLabel } from "./journal";
import { DISPLAY_BY, columnsRequest, percentOf, pickBasis, pickDisplayBy } from "./pnlColumns";
import type { Calendar } from "./periods";
import { formatDate, pickDateFormat } from "./dates";
import { perUnit } from "./decimal";
import { pickAsOfComparisons, pickDiff, pickRangeComparisons, periodColumnLabel, type Line } from "./compare";
import { balanceSheetLines, cashFlowLines, directCashFlowLines, lineCells, profitAndLossLines } from "./compareLines";
import { PERIOD_GROSS, periodResults, pickCollapse, pickShowCodes, pickTbRows, trialBalanceTree } from "./trialTree";
import { measureLines } from "./compareLinesMeasure";
import { trialTotals } from "./ledger";
import { customTotalMeans } from "./reports";
import type { PeriodContext } from "./periods";
import { STATEMENT_DEFAULTS, STATEMENT_THEIRS, statementColumns, statementRow } from "./ledgerColumns";
import { AGE_COLUMNS, AGE_DEFAULTS, AGE_FOREIGN, AGE_THEIRS, BEYOND, DEFAULT_BUCKETS, NOT_APPLIED, OTHER_MOVEMENT, UNREALISED, ageRows, bucketLabel, filterAgeing, groupAgeRows, pickAgeOnly, pickPeriods, type AgeColumn, type AgeRow } from "./ageing";
import { chooseColumns, withoutEmpty, withoutUnusedForeign } from "./columns";
import { GL_COLUMNS, GL_DEFAULTS, GL_FOREIGN, GL_THEIRS, JOURNAL_COLUMNS, JOURNAL_DEFAULTS, JOURNAL_FOREIGN, glRow, journalEntries, type GlColumn, type JournalColumn } from "./ledgerColumns";
import type { Cell } from "./csv";
import { sheetForeign, trialForeign } from "./moneyPair";
import { isChangeKind, isReconciliationStatus, reconciliationChangeRows, reconciliationListRows, reconciliationReportRows } from "./reconciliations";
import { TAX_DOC_LABEL, documentsTotal, matchCleared, matchWithholding, matchWithholdingLines, taxDocuments, withheldByTax, type TaxSide } from "./taxDrill";
import { percentOf as ratePercent } from "./documentWithholding";
import { OPEN_FROM, OPEN_TO } from "./periodParams";


/*
 * Module 10: each report as rows for a CSV file, read from the same API the report page reads, under the same person's
 * session. Amounts stay decimal strings, as the API gives them.
 */

type Ctx = { token: string; companyId: string };
type Params = { mode?: string; cq?: Record<string, string>; periodCtx?: PeriodContext; from?: string; to?: string; as_of?: string; kind?: string; group?: string; account_id?: string; action?: string; user_id?: string; warehouse_id?: string;
  rows?: string; columns?: string; measure?: string; account_type?: string; project_id?: string; location_id?: string; class_id?: string;
  cols?: string; sort?: string; dir?: string; status?: string; view?: string; interval?: string; periods?: string; source?: string; by?: string; pct?: string; calendar?: Calendar; dateFormat?: string; compare?: string; basis?: string; open?: string; method?: string; weeks?: string; contact_id?: string;
  budget_id?: string; dimension_id?: string; from_period?: string; to_period?: string; months?: string;
  /** The trial balance: account codes hidden, folded parents; the general ledger: with sub-accounts. */
  codes?: string; collapse?: string; subs?: string;
  /** One reconciliation report (the API loads it through the company). */
  reconciliation_id?: string;
  /** The general ledger as a drill-down narrowed it (lib/drill.ts LedgerFilters). */
  account_code?: string; account_codes?: string; tag_id?: string; leave_out?: string; moved_cash?: string;
  /** The ageing detail narrowed to one column (with contact_id, one customer or supplier). */
  age?: string;
  /** The Filter bar of the ledger reports and the transaction lists (lib/reportFilters.ts). */
  number?: string; ref?: string; account_ids?: string; names?: string; words?: string; amount_min?: string; amount_max?: string;
  currency?: string; payment_method?: string; created_by?: string;
  /** Step 12: a range of account codes; one item or salesperson; a tax worksheet's side, rate and name or TIN. */
  account_from?: string; account_to?: string; item_id?: string; salesperson_id?: string; side?: string; rate?: string; party?: string };
/** The filters of a report with the Filter bar, as its page sends them (lib/reportFilters.ts): every report since step 12. */
const filtersOf = (report: FilterReport, p: Params) => apiQuery(report, pickFilters(report, p as unknown as Record<string, string | undefined>));
/** A report's rows; a heading or period line when the report names them itself (a statement's customer, a forecast's weeks). */
export type Export = { title: string; rows: Cell[][]; heading?: string; period?: string;
  /** The currency of the figures when it is not the company's (a foreign bank account); null when the rows mix currencies. */
  currency?: string | null };

export const EXPORTABLE = ["profit-and-loss", "balance-sheet", "trial-balance", "general-ledger", "cash-flow", "changes-in-equity",
  "profit-by-dimension", "sales", "purchases", "ar-ageing", "ap-ageing", "audit-log", "stock-movement", "stock-ageing", "custom",
  "transaction-list", "invoice-list", "open-invoices", "bill-list", "unpaid-bills", "payments-received", "payments-made", "journal",
  "cash-forecast", "inventory-valuation", "customer-statement", "supplier-statement", "realized-gains", "unrealized-gains", "budget-vs-actuals",
  "reconciliation", "reconciliations", "reconciliation-changes",
  // Step 12: exported and printed like the rest.
  "by-tag", "changes", "financial-health", "payables-receivables-check", "tax-worksheet"] as const;
export type ExportableReport = (typeof EXPORTABLE)[number];

type Ageing = Awaited<ReturnType<typeof ledgerly.arAgeing>>;

/** The company's period context, for comparisons (the export route passes it; Gregorian today otherwise). */
const periodCtx = (p: Params): PeriodContext => p.periodCtx ?? { today: new Date().toISOString().slice(0, 10), calendar: p.calendar ?? "gregorian", fiscalStartMonth: 1 };

/**
 * A report of one figure per row compared with other periods, as its page does: null when it is not compared. The
 * rows joined across the periods, a column per period, and the change columns asked for.
 */
async function comparedRange<R, T>(p: Params, fetch: (from: string, to: string) => Promise<R>, rows: (r: R) => readonly T[], key: (t: T) => string,
  value: (t: T) => string, label: (t: T) => string, total: { label: string; value: (r: R) => string } | undefined, first: string): Promise<Cell[][] | null> {
  const open = p.open === "1";
  const cmp = pickRangeComparisons(p.cq ?? {}, { from: open ? null : p.from ?? null, to: open ? null : p.to ?? null }, periodCtx(p));
  if (cmp.periods.length === 0) return null;
  const results = await Promise.all([{ from: p.from ?? "", to: p.to ?? "" }, ...cmp.periods].map((r) => fetch(r.from, r.to)));
  const own = p.from && p.to && !open ? periodColumnLabel({ from: p.from, to: p.to }, periodCtx(p)) : "This period";
  return lineCells(measureLines(results, rows, key, value, label, total), [own, ...cmp.periods.map((c) => c.label)], pickDiff(p.cq ?? {}, "pct"), undefined, first);
}

/** The same for a report at a date, compared with other dates. */
async function comparedAsOf<R, T>(p: Params, asOf: string, fetch: (date: string) => Promise<R>, rows: (r: R) => readonly T[], key: (t: T) => string,
  value: (t: T) => string, label: (t: T) => string, total: { label: string; value: (r: R) => string } | undefined, first: string): Promise<Cell[][] | null> {
  const cmp = pickAsOfComparisons(p.cq ?? {}, asOf, periodCtx(p));
  if (cmp.dates.length === 0) return null;
  const results = await Promise.all([asOf, ...cmp.dates.map((d) => d.asOf)].map((d) => fetch(d)));
  return lineCells(measureLines(results, rows, key, value, label, total), [day(p, asOf), ...cmp.dates.map((d) => d.label)], pickDiff(p.cq ?? {}, "pct"), undefined, first);
}

/** A date inside a line of text, written the company's way. */
const day = (p: Params, iso: string) => formatDate(iso, { calendar: p.calendar ?? "gregorian", dateFormat: pickDateFormat(p.dateFormat) });

/**
 * The ageing summary: one line per party, a column per ageing period (as many as were asked for), Not applied, the
 * unrealised exchange difference and Other ledger movement (each only when some party has any) and the total.
 */
const ageing = (title: string, r: Ageing): Export => {
  const buckets = r.buckets ?? DEFAULT_BUCKETS;
  const extra = ["not_applied", ...BEYOND.map(([key]) => key).filter((key) => r.rows.some((x) => x[key] && x[key] !== "0.00"))];
  return {
    title,
    rows: [["Name", ...buckets.map(bucketLabel), ...extra.map((c) => (c === "other" ? OTHER_MOVEMENT : c === "unrealised" ? UNREALISED : NOT_APPLIED)), "Total"],
      ...r.rows.map((x) => [x.name, ...[...buckets, ...extra].map((b) => x[b] ?? null), x.total]),
      ["Total", ...[...buckets, ...extra].map((b) => r.totals[b] ?? null), r.totals.total]],
  };
};

/** The ageing detail as on screen: the columns chosen, in groups (ageing period or party), each with its subtotal. */
const ageingDetail = (title: string, r: Ageing, p: Params): Export => {
  const list = ageRows(r);
  const q = { cols: p.cols };
  const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, AGE_COLUMNS, AGE_DEFAULTS), list, q, AGE_FOREIGN), list, q, AGE_THEIRS);
  const value = (row: AgeRow, c: AgeColumn): Cell => (c === "age" ? (row.age === "not_applied" ? NOT_APPLIED : bucketLabel(row.age)) : row[c] === "" ? null : row[c] ?? null);
  const rows: Cell[][] = [cols.map((c) => AGE_COLUMNS.find((d) => d.key === c)!.label)];
  const open = cols.indexOf("open_balance");
  const line = (label: string, amount: string | null) => cols.map((c, i) => (i === 0 ? label : i === open ? amount : null));
  for (const g of groupAgeRows(r, list, p.group === "name" ? "name" : "age")) {
    rows.push(line(g.label, null));
    for (const row of g.rows) rows.push(row.type === "other" || row.type === "unrealised" ? line(row.name, row.open_balance) : cols.map((c) => value(row, c)));
    if (g.unrealised) rows.push(line(UNREALISED, g.unrealised));
    if (g.other) rows.push(line(OTHER_MOVEMENT, g.other));
    if (g.total !== null) rows.push(line(`Total ${g.label}`, g.total));
  }
  rows.push(line("Total", r.totals.total ?? null));
  return { title, rows };
};

/** The rows of a report for the period or date given (each report's own default otherwise). */
export async function exportRows(report: ExportableReport, p: Params, ctx: Ctx): Promise<Export> {
  switch (report) {
    case "profit-and-loss": {
      const by = pickDisplayBy(p.by);
      const pct = p.pct === "1";
      if (by !== "total") {
        // Display columns by, as on screen: a column per period or per customer or tag, a Total, and % of income.
        const split = columnsRequest(by, { from: p.from ?? "", to: p.to ?? "" }, p.calendar ?? "gregorian");
        if (split) {
          const c = await ledgerly.profitAndLossColumns({ from: p.from ?? "", to: p.to ?? "", by: split.by, ...(split.starts ? { starts: split.starts } : {}), ...filtersOf("profit-and-loss", p) }, ctx);
          const income = c.totals.income.total;
          const line = (l: { values: string[]; total: string }): Cell[] => [...l.values, l.total, ...(pct ? [percentOf(l.total, income)] : [])];
          const rows: Cell[][] = [["Section", "Code", "Account", ...c.columns.map((col, i) => split.labels?.[i] ?? col.label), "Total", ...(pct ? ["% of income"] : [])]];
          for (const [section, list, total] of [["Income", c.sections.income, c.totals.income], ["Cost of goods sold", c.sections.cost_of_sales, c.totals.cost_of_sales],
            ["Expenses", c.sections.expenses, c.totals.expenses]] as const) {
            for (const r of list) rows.push([section, r.code, r.name, ...line(r)]);
            rows.push([`Total ${section.toLowerCase()}`, null, null, ...line(total)]);
          }
          rows.push(["Gross profit", null, null, ...line(c.totals.gross_profit)], ["Net profit", null, null, ...line(c.totals.net_profit)]);
          return { title: "profit-and-loss", rows };
        }
      }
      // As on screen: the period, then each comparison (the previous period unless the page chose otherwise; an open
      // period has none), on the accrual or cash basis, with the change columns asked for.
      const cmp = pickRangeComparisons(p.cq ?? {}, { from: p.open === "1" ? null : p.from ?? null, to: p.open === "1" ? null : p.to ?? null }, periodCtx(p), ["previous_period"]);
      const diff = pickDiff(p.cq ?? {}, "pct");
      const results = await Promise.all([{ from: p.from ?? "", to: p.to ?? "" }, ...cmp.periods].map((r) =>
        ledgerly.profitAndLoss({ from: r.from, to: r.to, basis: p.basis === "cash" ? "cash" as const : "accrual" as const, ...filtersOf("profit-and-loss", p) }, ctx)));
      const own = p.from && p.to && p.open !== "1" ? periodColumnLabel({ from: p.from, to: p.to }, periodCtx(p)) : "This period";
      const income = results[0].totals.income.current;
      return { title: "profit-and-loss", rows: lineCells(profitAndLossLines(results), [cmp.periods.length ? own : "Amount", ...cmp.periods.map((c) => c.label)], diff,
        pct ? { header: "% of income", value: (l) => (l.values[0] === null ? "—" : percentOf(l.values[0], income)) } : undefined) };
    }
    case "balance-sheet": {
      // As on screen: the date, then each date compared with, every account in any of them, the change columns asked for.
      const asOf = p.as_of ?? p.to ?? "";
      const cmp = pickAsOfComparisons(p.cq ?? {}, asOf, periodCtx(p));
      const diff = pickDiff(p.cq ?? {}, p.cq?.pct === "1" ? "pct" : "none");
      // The accounts the page listed (Rows), in their groups, folded as on the page, with or without codes.
      const results = await Promise.all([asOf, ...cmp.dates.map((d) => d.asOf)].map((d) => ledgerly.balanceSheet(d, ctx, filtersOf("balance-sheet", p), pickTbRows(p.rows))));
      // Show foreign currency: an account kept in another currency, its balance in that currency; a folded main account and
      // a main account's total, its sub-accounts' with it (137), as on screen.
      const foreign = results[0].accounts ?? [...results[0].sections.assets, ...results[0].sections.liabilities, ...results[0].sections.equity]
        .map((r) => ({ ...r, account_id: r.code, parent_id: null }));
      const fx = p.cq?.fx === "1" ? { header: "Foreign balance", value: (l: Line) => { const f = sheetForeign(foreign, l); return f ? `${f.currency} ${f.amount}` : ""; } } : undefined;
      return { title: "balance-sheet", rows: lineCells(balanceSheetLines(results, pickCollapse(p.collapse)), [day(p, asOf), ...cmp.dates.map((d) => d.label)], diff, fx, "Account", pickShowCodes(p.codes)) };
    }
    case "trial-balance": {
      if (p.mode === "period") {
        // For a period, as on screen: each account's balance brought forward, its debits and credits in the period and
        // its balance at the end, for the period and each period compared with. A file keeps the two sides of a balance
        // in two columns, so every column adds up.
        const cmp = pickRangeComparisons(p.cq ?? {}, { from: p.open === "1" ? null : p.from ?? null, to: p.open === "1" ? null : p.to ?? null }, periodCtx(p), []);
        const own = p.from && p.to && p.open !== "1" ? periodColumnLabel({ from: p.from, to: p.to }, periodCtx(p)) : "This period";
        const periods = [{ from: p.from ?? "", to: p.to ?? "", label: own }, ...cmp.periods];
        const results = await Promise.all(periods.map((r) => ledgerly.trialBalancePeriod({ from: r.from, to: r.to }, ctx, filtersOf("trial-balance", p), pickTbRows(p.rows)).then((x) => x.data)));
        const fx = p.cq?.fx === "1";
        const codes = pickShowCodes(p.codes);
        const foreign = (l: { kind: "account" | "total"; folded: boolean; account_id: string }) => trialForeign(results[0], l);
        const heads = ["Opening debit", "Opening credit", "Debit", "Credit", "Closing debit", "Closing credit"];
        return { title: "trial-balance", rows: [[...(codes ? ["Code"] : []), "Account", ...(fx ? ["Currency", "Foreign balance"] : []),
          ...periods.flatMap((r) => heads.map((h) => (periods.length > 1 ? `${h} ${r.label}` : h)))],
          ...trialBalanceTree(results.flatMap(periodResults), pickCollapse(p.collapse), periods.flatMap(() => [...PERIOD_GROSS]))
            .map((l) => [...(codes ? [l.kind === "total" ? null : l.code] : []), `${"    ".repeat(l.depth)}${l.name}`,
              ...(fx ? [foreign(l)?.currency ?? null, foreign(l)?.amount ?? null] : []), ...l.values]),
          [...(codes ? [""] : []), "Total", ...(fx ? [null, null] : []), ...results.flatMap((r) => periodResults(r).flatMap((s) => { const t = trialTotals(s); return [t.debit, t.credit]; }))]] };
      }
      // Each account's debit and credit at the date, and at each date compared with: the accounts the page listed,
      // sub-accounts under their parent (indented) with its total, folded parents as one line, codes as shown.
      const asOf = p.as_of ?? p.to ?? "";
      const cmp = pickAsOfComparisons(p.cq ?? {}, asOf, periodCtx(p));
      const dates = [asOf, ...cmp.dates.map((d) => d.asOf)];
      const results = await Promise.all(dates.map((d) => ledgerly.trialBalance(d, ctx, filtersOf("trial-balance", p), pickTbRows(p.rows)).then((r) => r.data)));
      const compared = dates.length > 1;
      const fx = p.cq?.fx === "1";
      const codes = pickShowCodes(p.codes);
      // An account's balance in its own currency, in its natural sign; a folded or total line with its sub-accounts' (137).
      const own = (l: { kind: "account" | "total"; folded: boolean; account_id: string }) => trialForeign(results[0], l);
      return { title: "trial-balance", rows: [[...(codes ? ["Code"] : []), "Account", ...(fx ? ["Currency", "Foreign balance"] : []),
        ...dates.flatMap((d) => (compared ? [`Debit ${day(p, d)}`, `Credit ${day(p, d)}`] : ["Debit", "Credit"]))],
        ...trialBalanceTree(results, pickCollapse(p.collapse)).map((l) => [...(codes ? [l.kind === "total" ? null : l.code] : []), `${"    ".repeat(l.depth)}${l.name}`,
          ...(fx ? [own(l)?.currency ?? null, own(l)?.amount ?? null] : []), ...l.values]),
        [...(codes ? [""] : []), "Total", ...(fx ? [null, null] : []), ...results.flatMap((r) => { const t = trialTotals(r); return [t.debit, t.credit]; })]] };
    }
    case "general-ledger": {
      // The same lines as on screen: the Filter bar and what an amount's drill-down narrowed the list by (lib/reportFilters.ts).
      // And the columns chosen on screen (Customize), after the account each line is on.
      const gl = await ledgerly.generalLedger({ from: p.from, to: p.to, ...filtersOf("general-ledger", p) }, ctx);
      const q = { cols: p.cols };
      const all = gl.accounts.flatMap((a) => a.lines);
      const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, GL_COLUMNS, GL_DEFAULTS), all.map((l) => ({ currency: l.currency ?? null })), q, GL_FOREIGN), all, q, GL_THEIRS);
      const value = (v: string | null, c: GlColumn): Cell => (v === "" ? null : c === "type" && v ? typeLabel(v) : v);
      // The amounts in the company's currency say so, beside a foreign account's own (137).
      const inBase = new Set<GlColumn>(["debit", "credit", "amount", "balance"]);
      const rows: Cell[][] = [["Account code", "Account", ...cols.map((c) => { const label = GL_COLUMNS.find((d) => d.key === c)!.label; return inBase.has(c) ? `${label} (${gl.currency})` : label; })]];
      for (const a of gl.accounts) {
        rows.push([a.code, a.name, ...cols.map((c, i) => (c === "balance" ? a.opening : i === 0 ? `Brought forward at ${day(p, gl.from)}` : null))]);
        for (const l of a.lines) {
          const r = glRow(l);
          // A line with no number of its own (a manual journal, a transfer) shows its journal number, as on screen.
          rows.push([a.code, a.name, ...cols.map((c) => value(c === "number" && !r.number ? r.entry : r[c], c))]);
        }
        rows.push([a.code, a.name, ...cols.map((c, i) => (c === "balance" ? a.closing : c === "debit" ? a.debits : c === "credit" ? a.credits : i === 0 ? `Balance at ${day(p, gl.to)}` : null))]);
      }
      return { title: "general-ledger", rows };
    }
    case "journal": {
      // Every entry with its lines, in the columns chosen on screen, each entry followed by its totals.
      const j = await ledgerly.journalReport({ from: p.from, to: p.to, ...filtersOf("journal", p) }, ctx);
      const q = { cols: p.cols };
      const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, JOURNAL_COLUMNS, JOURNAL_DEFAULTS), j.lines.map((l) => ({ currency: l.currency ?? null })), q, JOURNAL_FOREIGN),
        j.lines, q, GL_THEIRS as JournalColumn[]);
      const rows: Cell[][] = [cols.map((c) => JOURNAL_COLUMNS.find((d) => d.key === c)!.label)];
      for (const e of journalEntries(j.lines)) {
        // A line with no number of its own (a manual journal, a transfer) shows its journal number, as on screen.
        for (const r of e.rows) rows.push(cols.map((c) => { const v = c === "number" && !r.number ? r.entry : r[c]; return v === "" ? null : c === "type" && v ? typeLabel(v) : v; }));
        rows.push(cols.map((c) => (c === "debit" ? e.debits : c === "credit" ? e.credits : null)));
      }
      return { title: "journal", rows };
    }
    case "cash-flow": {
      // As on screen: the period, then each comparison, indirect or direct method.
      const cmp = pickRangeComparisons(p.cq ?? {}, { from: p.open === "1" ? null : p.from ?? null, to: p.open === "1" ? null : p.to ?? null }, periodCtx(p));
      const diff = pickDiff(p.cq ?? {}, "none");
      const ranges = [{ from: p.from ?? "", to: p.to ?? "" }, ...cmp.periods];
      const own = p.from && p.to && p.open !== "1" ? periodColumnLabel({ from: p.from, to: p.to }, periodCtx(p)) : "This period";
      const headers = [cmp.periods.length ? own : "Amount", ...cmp.periods.map((c) => c.label)];
      if (p.method === "direct") {
        const results = await Promise.all(ranges.map((r) => ledgerly.directCashFlow({ from: r.from, to: r.to, ...filtersOf("cash-flow", p) }, ctx)));
        return { title: "cash-flow-direct", rows: lineCells(directCashFlowLines(results), headers, diff) };
      }
      const results = await Promise.all(ranges.map((r) => ledgerly.cashFlow({ from: r.from, to: r.to, ...filtersOf("cash-flow", p) }, ctx)));
      return { title: "cash-flow", rows: lineCells(cashFlowLines(results), headers, diff) };
    }
    case "changes-in-equity": {
      const compared = await comparedRange(p, (from, to) => ledgerly.changesInEquity({ from, to, ...filtersOf("changes-in-equity", p) }, ctx), (x) => x.lines, (l) => l.code ?? l.name, (l) => l.closing,
        (l) => l.name, { label: "Total equity", value: (x) => x.closing }, "Equity at the end");
      if (compared) return { title: "changes-in-equity", rows: compared };
      const s = await ledgerly.changesInEquity({ from: p.from, to: p.to, ...filtersOf("changes-in-equity", p) }, ctx);
      return { title: "changes-in-equity", rows: [["Code", "Equity", "At the start", "Movement", "At the end"], ...s.lines.map((l) => [l.code, l.name, l.opening, l.movement, l.closing]),
        [null, "Total equity", s.opening, s.movement, s.closing]] };
    }
    case "profit-by-dimension": {
      const kind = p.kind ?? "location";
      const compared = await comparedRange(p, (from, to) => ledgerly.profitByDimension({ kind, from, to, ...filtersOf("profit-by-dimension", p) }, ctx), (x) => x.rows, (x) => x.id ?? "none", (x) => x.profit,
        (x) => `${x.code ? `${x.code} ` : ""}${x.name}`, { label: "Total profit", value: (x) => x.totals.profit }, `Profit by ${kind}`);
      if (compared) return { title: `profit-by-${kind}`, rows: compared };
      const r = await ledgerly.profitByDimension({ kind, from: p.from, to: p.to, ...filtersOf("profit-by-dimension", p) }, ctx);
      return { title: `profit-by-${r.kind}`, rows: [["Code", r.kind, "Income", "Cost of sales", "Expenses", "Profit", "Margin %"],
        ...r.rows.map((x) => [x.code, x.name, x.income, x.cost_of_sales, x.expenses, x.profit, x.margin]),
        [null, "Total", r.totals.income, r.totals.cost_of_sales, r.totals.expenses, r.totals.profit, null]] };
    }
    case "transaction-list": case "invoice-list": case "open-invoices": case "bill-list": case "unpaid-bills": case "payments-received": case "payments-made": {
      // The columns, order and sort chosen on screen (Customize), and a total of the amount columns.
      const def = TX_REPORTS[report];
      const data = await ledgerly.transactionReport({ report: def.api, from: p.from, to: p.to, ...(p.status ? { status: p.status } : {}), ...filtersOf(report, p) }, ctx);
      const cols = pickColumns({ cols: p.cols }, def.columns);
      const order = pickSort({ sort: p.sort, dir: p.dir }, cols);
      const list = sortRows(data.rows, order.sort, order.dir);
      const sum = totals(list, cols);
      const value = (r: TxRow, c: TxColumn): Cell => (c === "type" ? typeLabel(r.type) : c === "status" ? statusLabel(r.status) : r[c] ?? null);
      return { title: report, rows: [cols.map((c) => column(c).label), ...list.map((r) => cols.map((c) => value(r, c))),
        ...(list.length > 0 ? [cols.map((c, i) => (i === 0 ? "Total" : sum[c] ?? null))] : [])] };
    }
    case "custom": {
      // Its rows, columns and measure, and the Filter (some accounts, the kind, a location, class, project or tag).
      const o = { rows: p.rows, columns: p.columns, measure: p.measure, ...filtersOf("custom", p) };
      const compared = await comparedRange(p, (from, to) => ledgerly.customReport({ from, to, ...o }, ctx), (x) => x.rows, (x) => x.key ?? "none", (x) => x.total,
        (x) => `${x.code ? `${x.code} ` : ""}${x.label}`, customTotalMeans(o) ? { label: "Total", value: (x) => x.total } : undefined, "Row");
      if (compared) return { title: `custom-by-${p.rows ?? "account"}`, rows: compared };
      const r = await ledgerly.customReport({ from: p.from, to: p.to, ...o }, ctx);
      const many = r.columns.length > 1;
      return { title: `custom-by-${p.rows ?? "account"}`, rows: [["Code", "Name", ...(many ? r.columns : []), "Total"],
        ...r.rows.map((x) => [x.code, x.label, ...(many ? x.values : []), x.total]), ...(customTotalMeans(o) ? [[null, "Total", ...(many ? r.totals : []), r.total]] : [])] };
    }
    case "sales":
    case "purchases": {
      // Compared by customer, supplier, item or salesperson (months do not line up across periods).
      const group = p.group ?? "contact";
      const compared = group === "month" ? null : await comparedRange(p, (from, to) => ledgerly.documentAnalysis(report, { group, from, to, ...filtersOf(report, p) }, ctx), (x) => x.rows,
        (x) => x.key ?? "none", (x) => x.amount, (x) => x.label, { label: "Total", value: (x) => x.totals.amount }, "Name");
      if (compared) return { title: `${report}-by-${group}`, rows: compared };
      const r = await ledgerly.documentAnalysis(report, { group, from: p.from, to: p.to, ...filtersOf(report, p) }, ctx);
      const heading = ({ contact: report === "sales" ? "Customer" : "Supplier", item: "Product/service", month: "Month", salesperson: "Salesperson" } as Record<string, string>)[r.group] ?? r.group;
      return { title: `${report}-by-${r.group}`, rows: [[heading, "Quantity", "Documents", "Amount", "Tax", "Share %"],
        ...r.rows.map((x) => [x.label, x.quantity, x.documents, x.amount, x.tax, x.share]), ["Total", null, null, r.totals.amount, r.totals.tax, null]] };
    }
    case "reconciliation": {
      // One finished reconciliation: its summary, what cleared, and what is not yet on the statement.
      if (!p.reconciliation_id) throw new ApiError(404, "A reconciliation report needs its reconciliation.");
      const r = await ledgerly.reconciliation(p.reconciliation_id, ctx);
      if (r.status === "draft") throw new ApiError(422, "This reconciliation is still in progress: it has no report yet.");
      return { title: "reconciliation", rows: reconciliationReportRows(r), heading: `Reconciliation report: ${r.account.code} ${r.account.name}`,
        period: `Statement to ${day(p, r.statement_date)}`, currency: r.account.currency };
    }
    case "reconciliations": {
      // Every reconciliation the page's filters give (up to 10,000), page by page as the API gives them.
      const all: Awaited<ReturnType<typeof ledgerly.allReconciliations>>["data"] = [];
      for (let page = 1; page <= 200; page++) {
        const list = await ledgerly.allReconciliations({ bank_account_id: p.account_id, status: isReconciliationStatus(p.status) ? p.status : undefined,
          from: p.from, to: p.to, page: String(page) }, ctx);
        all.push(...list.data);
        if (!list.more) break;
      }
      return { title: "reconciliations", rows: reconciliationListRows(all), currency: null };   // each account in its own currency, named per row
    }
    case "reconciliation-changes": {
      // 150: every change the page's filters give (up to 20,000), page by page as the API gives them, newest first.
      const all: Awaited<ReturnType<typeof ledgerly.reconciliationChanges>>["data"] = [];
      let difference: string | null = null;
      for (let page = 1; page <= 200; page++) {
        const list = await ledgerly.reconciliationChanges({ bank_account_id: p.account_id, kind: isChangeKind(p.kind) ? p.kind : undefined,
          from: p.from, to: p.to, page: String(page) }, ctx);
        all.push(...list.data);
        difference = list.difference;
        if (!list.more) break;
      }
      const rows = reconciliationChangeRows(all, true);
      if (difference !== null && all.length > 0) rows.push(["Net difference", ...Array<null>(12).fill(null), difference]);
      return { title: "reconciliation-changes", rows, currency: null };   // each account in its own currency, named per row
    }
    case "audit-log": {
      // Every row of the period (up to 50,000), page by page as the API gives them.
      const rows: Cell[][] = [["Id", "When", "Who", "Action", "Record", "Record id", "Before", "After", "Reason", "IP"]];
      let before: string | undefined;
      for (let page = 0; page < 500; page++) {
        const log = await ledgerly.auditLog({ from: p.from, to: p.to, action: p.action, user_id: p.user_id, before_id: before, ...filtersOf("audit-log", p) }, ctx);
        for (const e of log.data) rows.push([e.id, e.at, e.user?.name ?? e.actor_type, e.action, e.subject_type, e.subject_id,
          e.before ? JSON.stringify(e.before) : null, e.after ? JSON.stringify(e.after) : null, e.reason, e.ip]);
        if (!log.more || log.next_before_id === null) break;
        before = String(log.next_before_id);
      }
      return { title: "audit-log", rows };
    }
    case "stock-movement": {
      const r = await ledgerly.stockMovement({ from: p.from, to: p.to, ...filtersOf("stock-movement", p) }, ctx);
      return { title: "stock-movement", rows: [["SKU", "Product", "Unit", "Opening quantity", "Opening value", "In quantity", "In value", "Out quantity", "Out value",
        "Sold quantity", "Closing quantity", "Closing value"],
        ...r.rows.map((x) => [x.item.sku, x.item.name, x.item.unit, x.opening_qty, x.opening_value, x.in_qty, x.in_value, x.out_qty, x.out_value, x.sold_qty,
          x.closing_qty, x.closing_value]),
        ["Total", null, null, null, r.totals.opening_value, null, r.totals.in_value, null, r.totals.out_value, null, null, r.totals.closing_value]] };
    }
    case "cash-forecast": {
      // Week by week from today: what comes in and goes out, and the cash at the end of each week.
      const weeks = [4, 8, 13, 26].includes(Number(p.weeks)) ? Number(p.weeks) : 13;
      const f = await ledgerly.cashForecast(weeks, ctx);
      const rows: Cell[][] = [["Week", "From", "To", "Customers owe", "Due to suppliers", "Coming in", "Going out", "Net", "Cash at the end"]];
      for (const w of f.data) rows.push([w.week, w.from, w.to, w.receivables, w.payables, w.in, w.out, w.net, w.closing]);
      rows.push(["Overdue", null, null, f.overdue.receivables, f.overdue.payables, null, null, null, null], ["Cash now", null, null, null, null, null, null, null, f.opening],
        ["Cash at the end", null, null, null, null, null, null, null, f.closing]);
      return { title: "cash-forecast", rows, period: `The next ${weeks} weeks, from ${day(p, f.as_of)}` };
    }
    case "inventory-valuation": {
      const compared = await comparedAsOf(p, p.as_of ?? p.to ?? "", (d) => ledgerly.inventoryValuation(d, ctx, filtersOf("inventory-valuation", p)), (x) => x.rows, (r) => `${r.item_id}|${r.warehouse}`,
        (r) => r.value, (r) => `${r.name}${r.sku ? ` (${r.sku})` : ""} · ${r.warehouse}`, { label: "Total", value: (x) => x.stock_value }, "Item · warehouse");
      if (compared) return { title: "inventory-valuation", rows: compared };
      const v = await ledgerly.inventoryValuation(p.as_of, ctx, filtersOf("inventory-valuation", p));
      return { title: "inventory-valuation", rows: [["SKU", "Product", "Unit", "Warehouse", "Quantity", "Average cost", "Value"],
        ...v.rows.map((r) => [r.sku, r.name, r.unit, r.warehouse, r.quantity, perUnit(r.value, r.quantity), r.value]),
        ["Total", null, null, null, null, null, v.stock_value],
        // Narrowed to an item or a warehouse, the stock is not set against the inventory account (the API gives no difference).
        ...(v.difference === null ? [] : [["Inventory account", null, null, null, null, null, v.inventory_account], ["Difference", null, null, null, null, null, v.difference]])] };
    }
    case "customer-statement": case "supplier-statement": {
      // A customer's or supplier's statement for the period, in its standard columns, named in the heading.
      const payable = report === "supplier-statement";
      if (!p.contact_id) throw new Error("A statement needs its customer or supplier.");
      const q = { from: p.from, to: p.to, ...filtersOf(report, p) };
      const s = payable ? await ledgerly.supplierStatement(p.contact_id, q, ctx) : await ledgerly.customerStatement(p.contact_id, q, ctx);
      const who = "supplier" in s ? s.supplier : s.customer;
      const defs = statementColumns(payable);
      const cols = STATEMENT_DEFAULTS.filter((c) => !["foreign_amount", "currency"].includes(c) || s.lines.some((l) => l.currency))
        .filter((c) => !STATEMENT_THEIRS.includes(c) || s.lines.some((l) => l.their_reference));
      const rows: Cell[][] = [cols.map((c) => defs.find((d) => d.key === c)!.label)];
      rows.push(cols.map((c, i) => (c === "balance" ? s.opening : i === 0 ? `Balance brought forward at ${day(p, s.from)}` : null)));
      s.lines.forEach((l, i) => { const r = statementRow(l, i, payable); rows.push(cols.map((c) => (c === "type" ? typeLabel(r.type) : r[c] === "" ? null : r[c]))); });
      rows.push(cols.map((c, i) => (c === "balance" ? s.closing : i === 0 ? `${payable ? "We owe" : "Owes"} at ${day(p, s.to)}` : null)));
      return { title: report, rows, heading: `${payable ? "Supplier" : "Customer"} statement: ${who.name}` };
    }
    case "stock-ageing": {
      const r = await ledgerly.stockAgeing({ as_of: p.as_of, ...filtersOf("stock-ageing", p) }, ctx);
      return { title: "stock-ageing", rows: [["SKU", "Product", "Unit", "Quantity", "Value", "Last sold", "Last received", "Days since sale", "Band"],
        ...r.rows.map((x) => [x.item.sku, x.item.name, x.item.unit, x.quantity, x.value, x.last_sold_on, x.last_received_on, x.days_since_sale, x.band]),
        ["Total", null, null, null, r.total_value, null, null, null, null]] };
    }
    case "realized-gains": {
      const r = await ledgerly.realizedGains({ from: p.from ?? "", to: p.to ?? "", ...filtersOf("realized-gains", p) }, ctx);
      return { title: "realized-gains", rows: [["Date", "Transaction type", "No.", "Name", "Currency", "Foreign amount", "Exchange rate", `Gain or loss (${r.currency})`],
        ...r.lines.map((l) => [l.date, l.payment_id ? (l.direction === "in" ? "Payment received" : "Payment made") : typeLabel(l.document_type ?? l.source_type),
          l.document_number ?? l.reference ?? entryLabel({ number: l.entry }), l.name, l.currency, l.foreign_amount, l.exchange_rate, l.gain]),
        ["Total", null, null, null, null, null, null, r.total]] };
    }
    case "budget-vs-actuals": {
      // As on screen: the budget, its periods, one location, class or project or all, by month or in total.
      const r = await ledgerly.budgetVsActuals(Object.fromEntries(Object.entries({ budget_id: p.budget_id, from_period: p.from_period, to_period: p.to_period,
        dimension_id: p.dimension_id, months: p.months, ...filtersOf("budget-vs-actuals", p) }).filter(([, v]) => v !== undefined)) as Record<string, string>, ctx);
      if (!r.budget || !r.sections || !r.totals || !r.periods) return { title: "budget-vs-actuals", rows: [["No budget"]] };
      const figures = ["Actual", "Budget", "Over budget", "% of budget"];
      const cols = r.columns ?? [];
      const cells = (row: { cells: { actual: string; budget: string; over: string; pct: string | null }[]; total: { actual: string; budget: string; over: string; pct: string | null } }): Cell[] =>
        [...row.cells, row.total].flatMap((c) => [c.actual, c.budget, c.over, c.pct]);
      const rows: Cell[][] = [["Section", "Code", "Account", ...[...cols.map((c) => c.label), "Total"].flatMap((l) => figures.map((f) => `${l}: ${f}`))]];
      for (const [label, key] of [["Income", "income"], ["Cost of sales", "cost_of_sales"], ["Expenses", "expenses"]] as const) {
        for (const a of r.sections[key]) rows.push([label, a.code, a.name, ...cells(a)]);
        if (r.sections[key].length) rows.push([`Total ${label.toLowerCase()}`, null, null, ...cells(r.totals[key])]);
        if (key === "cost_of_sales" && r.sections[key].length) rows.push(["Gross profit", null, null, ...cells(r.totals.gross_profit)]);
      }
      rows.push(["Net income", null, null, ...cells(r.totals.net_income)]);
      const first = r.periods[(r.from_period ?? 1) - 1]?.label ?? "";
      const last = r.periods[(r.to_period ?? 12) - 1]?.label ?? "";
      const part = r.dimension ? ` · ${r.dimension.name}` : "";
      return { title: "budget-vs-actuals", rows, period: `${first === last ? first : `${first} – ${last}`} · ${r.budget.name} (${r.budget.year})${part}` };
    }
    case "unrealized-gains": {
      const r = await ledgerly.unrealizedGains(p.as_of ?? p.to ?? "", ctx);
      return { title: "unrealized-gains", rows: [["Item", "Reference", "Name", "Currency", "Foreign open balance", `In the books (${r.currency})`, "Rate", `At the rate (${r.currency})`, "Unrealized gain or loss"],
        ...r.lines.map((l) => [l.kind, l.label, l.name, l.currency, l.amount, l.booked, l.rate, l.restated, l.difference]),
        ["Net", null, null, null, null, null, null, null, r.net]] };
    }
    case "ar-ageing": case "ap-ageing": {
      // The periods asked for (days per period, how many); the detail when the page showed it.
      const periods = pickPeriods({ interval: p.interval, periods: p.periods });
      // The summary compared: what each customer (or supplier) owes at each date.
      const f = filtersOf(report, p);
      const owed = (d?: string) => (report === "ar-ageing" ? ledgerly.arAgeing(d, ctx, periods, f) : ledgerly.apAgeing(d, ctx, periods, f));
      const compared = p.view === "detail" ? null : await comparedAsOf(p, p.as_of ?? p.to ?? "", owed, (x) => x.rows, (x) => x.contact_id, (x) => x.total, (x) => x.name,
        { label: "Total", value: (x) => x.totals.total ?? "0.00" }, report === "ar-ageing" ? "Customer" : "Supplier");
      if (compared) return { title: report, rows: compared };
      const r = await owed(p.as_of);
      // The detail as an amount of the summary narrowed it: one customer or supplier, one column.
      if (p.view === "detail") return ageingDetail(report, filterAgeing(r, pickAgeOnly({ contact_id: p.contact_id, age: p.age }, r.buckets)), p);
      return ageing(report, r);
    }
    case "by-tag": {
      // Each tag's accounts and its income, expenses and profit; compared, each tag's profit per period. A transaction
      // with two tags counts under each, so there is no total across tags.
      const f = filtersOf("by-tag", p);
      const compared = await comparedRange(p, (from, to) => ledgerly.tagReport(from || OPEN_FROM, to || OPEN_TO, ctx, f), (x) => x.data, (t) => t.id, (t) => t.profit, (t) => t.name, undefined, "Tag");
      if (compared) return { title: "profit-by-tag", rows: compared };
      const r = await ledgerly.tagReport(p.from || OPEN_FROM, p.to || OPEN_TO, ctx, f);
      const rows: Cell[][] = [["Tag", "Code", "Account", "Amount"]];
      for (const t of r.data) {
        for (const a of t.accounts) rows.push([t.name, a.code, a.name, a.amount]);
        rows.push([t.name, null, "Income", t.income], [t.name, null, "Expenses", t.expenses], [t.name, null, "Profit", t.profit]);
      }
      return { title: "profit-by-tag", rows };
    }
    case "changes": {
      // Every edit, void and credit of a document in the period (up to 50,000), newest first.
      const rows: Cell[][] = [["When", "Document", "Number", "What happened", "By", "Before", "After", "Reason"]];
      let before: string | undefined;
      for (let page = 0; page < 500; page++) {
        const log = await ledgerly.auditLog({ from: p.from, to: p.to, user_id: p.user_id, before_id: before, ...filtersOf("changes", p), group: "document_changes" }, ctx);
        for (const e of log.data) rows.push([e.at, (e.document?.type ?? e.subject_type).replace(/_/g, " "), e.document?.number ?? null, e.action.replace(/_/g, " "),
          e.user?.name ?? "Evenbooks", e.before ? JSON.stringify(e.before) : null, e.after ? JSON.stringify(e.after) : null, e.reason]);
        if (!log.more || log.next_before_id === null) break;
        before = String(log.next_before_id);
      }
      return { title: "changes", rows };
    }
    case "financial-health": {
      // Each measure, its figure, and the figures it is worked out from.
      const h = await ledgerly.financialHealth({ from: p.from, to: p.to }, ctx);
      const f = h.figures, r = h.ratios;
      return { title: "financial-health", rows: [["Measure", "Value", "Worked out from"],
        ["Current ratio", r.current_ratio, `Current assets ${f.current_assets} ÷ current liabilities ${f.current_liabilities}`],
        ["Quick ratio", r.quick_ratio, `(Current assets − inventory ${f.inventory}) ÷ current liabilities ${f.current_liabilities}`],
        ["Cash runway (months)", r.cash_runway_months, f.monthly_cash_outflow ? `Cash ${f.cash} ÷ average monthly outflow ${f.monthly_cash_outflow} (last 3 months)` : `Cash ${f.cash}; it did not fall over the last 3 months`],
        ["Days sales outstanding", r.dso_days, `Receivables ${f.receivables} ÷ credit sales ${f.credit_sales} × ${h.days} days`],
        ["Days payable outstanding", r.dpo_days, `Payables ${f.payables} ÷ purchases ${f.purchases} × ${h.days} days`],
        ["Gross margin %", r.gross_margin, `Gross profit ${f.gross_profit} ÷ revenue ${f.revenue}`],
        ["Net margin %", r.net_margin, `Net profit ${f.net_profit} ÷ revenue ${f.revenue}`]], currency: h.currency };
    }
    case "payables-receivables-check": {
      // Each control account against its open items; the names that differ, the lines with no name, sub-accounts with a balance.
      const r = await ledgerly.payablesReceivablesCheck(p.as_of, ctx);
      const rows: Cell[][] = [["Account", "Line", "Name or journal", "Ledger", "Open items", "Difference"]];
      for (const a of r.accounts) {
        const account = `${a.code} ${a.name}`;
        rows.push([account, "Balance", null, a.ledger, a.open_items, a.difference]);
        for (const c of a.contacts) rows.push([account, "Name differs", c.name || "No name", c.ledger, c.open_items, c.difference]);
        if (a.no_contact.count > 0) rows.push([account, `Lines with no name (${a.no_contact.count})`, null, a.no_contact.total, null, null]);
        for (const l of a.no_contact.lines) rows.push([account, l.date, l.journal_no, l.debit !== "0.00" ? l.debit : `-${l.credit}`, null, null]);
        for (const x of a.sub_accounts) rows.push([account, "Sub-account with a balance", `${x.code} ${x.name}`, x.balance, null, null]);
      }
      return { title: "payables-receivables-check", rows, period: undefined, currency: r.currency };
    }
    case "tax-worksheet": {
      // The worksheet's figures, then its documents (or payments with tax withheld) as the page's Filter listed them,
      // each list ending in its total (lib/taxDrill.ts: the page and the file narrow alike).
      const kind = p.kind === "withholding" || p.kind === "tot" ? p.kind : "vat";
      const sheet = await ledgerly.taxWorksheet({ kind, from: p.from, to: p.to }, ctx);
      const f = filtersOf("tax-worksheet", p);
      const rows: Cell[][] = [["Section", "Date", "Document", "Reference", "Customer or supplier", "TIN", "Taxable", "Tax", "Gross"]];
      const figure = (label: string, amount: string) => rows.push([label, null, null, null, null, null, null, amount, null]);
      figure(kind === "vat" ? "Output VAT (sales)" : kind === "tot" ? "Turnover tax (sales)" : "Withheld from suppliers", sheet.output_tax);
      if (kind === "vat") figure("Input VAT (purchases)", sheet.input_tax);
      figure("Net for the period", sheet.net);
      if (sheet.due !== undefined) figure("Due to the authority", sheet.due);
      if (sheet.credit_carried_forward && sheet.credit_carried_forward !== "0.00") figure("Credit carried forward", sheet.credit_carried_forward);
      for (const side of (kind === "withholding" ? [] : kind === "tot" ? ["sales"] : ["sales", "purchases"]) as TaxSide[]) {
        const s = sheet[side];
        if (!s) continue;
        const label = side === "sales" ? "Sales" : "Purchases";
        for (const rate of s.rates) rows.push([`${label} at ${rate.name}`, null, null, null, null, null, rate.taxable, rate.tax, null]);
        const list = taxDocuments(sheet, side, f, kind === "tot" ? (d) => d.tax !== "0.00" : undefined);
        if (!list.shown) continue;
        for (const d of list.rows) rows.push([label, d.date, `${TAX_DOC_LABEL[d.type] ?? d.type} ${d.number ?? ""}`.trim(), d.reference ?? null, d.contact, d.tax_id, d.taxable, d.tax, documentsTotal([d]).gross]);
        const t = documentsTotal(list.rows);
        rows.push([list.rate ? `Total ${label.toLowerCase()} documents at ${list.rate.name}` : `Total ${label.toLowerCase()} documents`, null, null, null, null, null, t.taxable, t.tax, t.gross]);
      }
      if (kind === "withholding") {
        for (const [label, reg] of [["Withheld from suppliers", sheet.withheld], ["Withheld by customers", sheet.withheld_by_customers]] as const) {
          if (!reg) continue;
          const shown = matchWithholding(reg, f);
          // The payment's gross in Taxable, the tax withheld in Tax; the certificate in Document.
          for (const x of shown.payments) rows.push([label, x.date, x.certificate, x.reference, x.contact, x.tax_id, x.base ?? x.gross, x.withheld, x.gross]);
          rows.push([`Total ${label.toLowerCase()}`, null, null, null, null, null, shown.base ?? shown.gross, shown.tax, shown.gross]);
          // That total tax by tax, as the page's By tax: what it was withheld on in Taxable, the tax in Tax.
          for (const t of withheldByTax(shown)) rows.push([`${label}: ${[t.name, ratePercent(t.rate)].filter(Boolean).join(" at ")}`, null, null, null, null, null, t.base, t.withheld, null]);
        }
        // 172: the bill and expense lines that paid the authority or paid in advance, and the clearings, as the page
        // lists them under the same Filter; the amount in Tax. Then what each account holds at the end.
        for (const [label, all] of [["Paid to the tax authority", sheet.withheld?.paid_to_authority], ["Tax paid in advance", sheet.withheld_by_customers?.paid_in_advance]] as const) {
          const shown = all ? matchWithholdingLines(all, f) : undefined;
          if (!shown || shown.lines.length === 0) continue;
          for (const l of shown.lines) rows.push([label, l.date, `${TAX_DOC_LABEL[l.type] ?? l.type} ${l.number ?? ""}`.trim(), l.reference, l.contact, null, null, l.amount, null]);
          rows.push([`Total ${label.toLowerCase()}`, null, null, null, null, null, null, shown.total, null]);
        }
        const cleared = sheet.withheld_by_customers?.cleared ? matchCleared(sheet.withheld_by_customers.cleared, f) : undefined;
        if (cleared && cleared.rows.length > 0) {
          for (const r of cleared.rows) rows.push([r.undoing ? "Clearing undone" : "Cleared", r.date, `Journal ${r.display_number ?? r.number}`, null, null, null, null, r.amount, null]);
          rows.push(["Total cleared", null, null, null, null, null, null, cleared.total, null]);
        }
        if (sheet.balances) {
          figure(`Withholding payable on ${sheet.to}`, sheet.balances.payable);
          figure(`Withholding receivable on ${sheet.to}`, sheet.balances.receivable);
        }
      }
      return { title: `tax-worksheet-${kind}`, rows, currency: sheet.currency };
    }
  }
}

const GROUP_WORDS: Record<string, string> = { contact: "", item: "item", month: "month", salesperson: "salesperson", location: "location", class: "class", project: "project" };

/** What a report is called in its header and file name ("Sales by customer", "Profit by location"). */
export function reportTitle(report: ExportableReport, o: { group?: string; kind?: string; view?: string; by?: string; method?: string } = {}): string {
  switch (report) {
    case "profit-and-loss": {
      const by = pickDisplayBy(o.by);
      return by === "total" ? "Profit and loss" : `Profit and loss by ${DISPLAY_BY.find(([k]) => k === by)![1].toLowerCase()}`;
    }
    case "balance-sheet": return "Balance sheet";
    case "trial-balance": return "Trial balance";
    case "general-ledger": return "General ledger";
    case "journal": return "Journal";
    case "realized-gains": return "Realized gains and losses";
    case "unrealized-gains": return "Unrealized gains and losses";
    case "budget-vs-actuals": return "Budget vs actuals";
    case "cash-flow": return o.method === "direct" ? "Cash flow statement (direct method)" : "Cash flow statement";
    case "changes-in-equity": return "Statement of changes in equity";
    case "profit-by-dimension": return `Profit by ${GROUP_WORDS[o.kind ?? "location"] || "location"}`;
    case "sales": return `Sales by ${o.group && o.group !== "contact" ? GROUP_WORDS[o.group] ?? o.group : "customer"}`;
    case "purchases": return `Purchases by ${o.group && o.group !== "contact" ? GROUP_WORDS[o.group] ?? o.group : "supplier"}`;
    case "ar-ageing": return `Accounts receivable ageing ${o.view === "detail" ? "detail" : "summary"}`;
    case "ap-ageing": return `Accounts payable ageing ${o.view === "detail" ? "detail" : "summary"}`;
    case "audit-log": return "Audit log";
    case "stock-movement": return "Stock movement";
    case "stock-ageing": return "Stock ageing";
    case "cash-forecast": return "Cash forecast";
    case "inventory-valuation": return "Inventory valuation";
    case "customer-statement": return "Customer statement";
    case "supplier-statement": return "Supplier statement";
    case "custom": return "Custom report";
    case "reconciliation": return "Reconciliation report";
    case "reconciliations": return "Reconciliation reports";
    case "reconciliation-changes": return "Changes to reconciled transactions";
    case "transaction-list": case "invoice-list": case "open-invoices": case "bill-list": case "unpaid-bills": case "payments-received": case "payments-made":
      return TX_REPORTS[report].title;
    case "by-tag": return "Profit by tag";
    case "changes": return "Changes: who changed what";
    case "financial-health": return "Financial health";
    case "payables-receivables-check": return "Payables and receivables check";
    case "tax-worksheet": return o.kind === "withholding" ? "Withholding tax worksheet" : o.kind === "tot" ? "Turnover tax worksheet" : "VAT worksheet";
  }
}

/** Reports with a basis in their footer: accrual, except a profit and loss on the cash basis (exportBasis). */
export const ON_A_BASIS: readonly ExportableReport[] = ["profit-and-loss", "balance-sheet", "trial-balance", "general-ledger", "changes-in-equity", "profit-by-dimension", "custom"];

/**
 * The basis an export's figures are on, and so its footer: a profit and loss of one column on the basis asked for or
 * else the company's default (as the page shows it); its columns by month, customer and so on, and every other
 * report with a basis, on the accrual basis; null for reports without one.
 */
export function exportBasis(report: ExportableReport, asked: unknown, by: unknown, companyDefault: string | null | undefined): "accrual" | "cash" | null {
  if (!ON_A_BASIS.includes(report)) return null;
  return report === "profit-and-loss" && pickDisplayBy(by) === "total" ? pickBasis(asked, companyDefault) : "accrual";
}
