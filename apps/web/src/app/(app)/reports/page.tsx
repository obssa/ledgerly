import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { ledgerHref } from "@/lib/drill";
import { Card, PageTitle, Segmented } from "@/components/ui";
import { parse } from "@/lib/decimal";
import { getCompanySettings, getProfitAndLoss, getProfitAndLossColumns, getReportPeriod } from "@/lib/data";
import { DISPLAY_BY, columnDrill, columnsRequest, percentOf, pickBasis, pickDisplayBy } from "@/lib/pnlColumns";
import { ProfitAndLossColumnsView } from "./ProfitAndLossColumnsView";
import { rangeLabel } from "@/lib/periods";
import { periodQuery, exportPeriod } from "@/lib/periodParams";
import { COMPARE_FIELDS, compareQuery, periodColumnLabel, pickDiff, pickRangeComparisons } from "@/lib/compare";
import { profitAndLossLines } from "@/lib/compareLines";
import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { FilterChips, FilterFields, FindNumber, readFilter } from "@/components/ReportFilters";
import { filterFields, statementDrill, withFilters } from "@/lib/reportFilters";
import { ExportLink } from "./ReportsNav";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainProfitAndLoss } from "@/lib/assist/narrative/profitAndLoss";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Profit and loss" };

/**
 * Module 10: the profit and loss for a period (the fiscal year to date by default), compared with up to three other
 * periods (the previous period by default; the same period last year or two years ago, any preset or dates of the
 * reader's own), with the change and % change against the first; or, with the "Display columns by", a column
 * per month, quarter or year (in the company's calendar) or per customer, location, class or project; and "% of
 * income" next to the figures. Filter (step 12): a kind or range of accounts, and the lines of a type, location, class
 * or project; Find a number opens the general ledger on a number.
 */
export default async function ReportsPage({ searchParams }: PageProps<"/reports">) {
  const q = await searchParams;
  const [period, settings] = await Promise.all([getReportPeriod(q), getCompanySettings()]);
  // Display columns by (accrual basis; comparisons are the one-column report's), and % of income.
  const by = pickDisplayBy(q.by);
  // Accrual (when invoiced or billed), or cash: when the money moved. The one chosen on the page, else the company's
  // "Profit and loss defaults to"; the columns are always accrual. The figures, the title, the footer and the export
  // all follow this one value.
  const cash = by === "total" && pickBasis(q.basis, settings.accounting_basis) === "cash";
  const pct = q.pct === "1";
  const split = by === "total" ? null : columnsRequest(by, { from: period.from, to: period.to }, period.ctx.calendar);
  const cmp = pickRangeComparisons(q, period.picked, period.ctx, ["previous_period"]);
  const compared = by === "total" ? cmp.periods : [];
  const diff = pickDiff(q, "pct");
  const basis = { basis: cash ? ("cash" as const) : ("accrual" as const) };
  // The Filter (lib/reportFilters.ts): the accounts shown, and the lines counted (of a type: only invoices, only expenses ...).
  const pf = await readFilter("profit-and-loss", q);
  const dims = pf.api;
  const drill = statementDrill(pf.filters);
  const [results, columns] = await Promise.all([
    Promise.all([{ from: period.from, to: period.to }, ...compared].map((p) => getProfitAndLoss({ from: p.from, to: p.to, ...basis, ...dims }))),
    split ? getProfitAndLossColumns({ from: period.from, to: period.to, by: split.by, ...(split.starts ? { starts: split.starts } : {}), ...dims }) : Promise.resolve(null),
  ]);
  const shown = { ...(by !== "total" ? { by } : {}), ...(pct ? { pct: "1" } : {}), ...compareQuery(cmp.slots, diff), ...dims };
  const link = (o: { cash?: boolean }) =>
    `/reports?${new URLSearchParams({ ...periodQuery(period.picked), basis: (o.cash ?? cash) ? "cash" : "accrual", ...shown })}`;
  const currency = settings.base_currency;
  const t = results[0].totals;
  const lines = profitAndLossLines(results);
  const ownLabel = period.picked.from && period.picked.to ? periodColumnLabel({ from: period.picked.from, to: period.picked.to }, period.ctx) : "This period";
  const headers = [compared.length ? ownLabel : "Amount", ...compared.map((c) => c.label)];
  // No income yet (a new company) means no margin, not a division by zero.
  const margin = (num: string, den: string) => {
    const d = parse(den);
    if (d === 0n) return "—";
    const tenths = (parse(num) * 1000n) / d;
    const abs = tenths < 0n ? -tenths : tenths;
    return `${tenths < 0n ? "−" : ""}${abs / 10n}.${abs % 10n}%`;
  };

  // Explain (the assistant): the figures above in words, with the first period compared; an account's figure opens its
  // lines for the period shown, and on the accrual basis Why? asks what is behind its change.
  const explanation = by === "total" ? explainProfitAndLoss({
    current: results[0], previous: results[1] ?? null, previousLabel: compared[0]?.label ?? null,
    href: cash ? undefined : (code) => ledgerHref({ code, from: period.picked.from, to: period.picked.to, ...drill, leaveOut: ["closing"], back: link({}) }),
    why: !cash,
  }) : null;
  const why = !cash ? { from: period.from, to: period.to, ...(compared[0] ? { compare_from: compared[0].from, compare_to: compared[0].to } : {}), ...dims } : undefined;

  return (
    <>
      <PageTitle title="Profit and loss"
        actions={<ExportLink nav="/reports" report="profit-and-loss" params={{ ...exportPeriod(period.picked), ...shown, ...basis }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["by", "pct", "compare", ...COMPARE_FIELDS, ...filterFields("profit-and-loss")]}>
          {by === "total" && <CompareFilter slots={cmp.slots} diff={diff} />}
          <FilterFields report="profit-and-loss" filters={pf.filters} choices={pf.choices} />
          <BarPanel label="View" value={[by !== "total" ? DISPLAY_BY.find(([k]) => k === by)![1] : cash ? "Cash basis" : "Accrual", pct ? "% of income" : null].filter(Boolean).join(", ")} assist="report-view">
            {by === "total" && <Segmented label="Basis" size="sm" className="!mb-3" items={[
              { key: "accrual", href: link({ cash: false }), label: "Accrual", active: !cash },
              { key: "cash", href: link({ cash: true }), label: "Cash basis", active: cash },
            ]} />}
            <div className={PANEL_ROW}>
              <div>
                <label className="field-label" htmlFor="by">Display columns by</label>
                <select className="field" id="by" name="by" defaultValue={by}>{DISPLAY_BY.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
              </div>
              <label className="flex h-[42px] items-center gap-2 text-sm"><input type="checkbox" name="pct" value="1" defaultChecked={pct} className="size-4" /> % of income</label>
            </div>
          </BarPanel>
        </DateRangeFilter>
        <FindNumber />
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports", { ...periodQuery(period.picked), ...basis, ...shown }, f)}
        clear={withFilters("/reports", { ...periodQuery(period.picked), ...basis, ...shown }, {})} />
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[4_1_560px]" label="Profit and loss statement">
          <ReportHeader title={by !== "total" ? `Profit and loss by ${DISPLAY_BY.find(([k]) => k === by)![1].toLowerCase()}` : cash ? "Profit and loss (cash basis)" : "Profit and loss"}
            period={rangeLabel(period.picked, period.ctx)} filters={[compared.length ? `Compared with ${compared.map((c) => c.label).join(", ")}` : null, ...pf.labels]} />
          {by !== "total" && (columns ? <ProfitAndLossColumnsView data={columns} labels={split?.labels} pct={pct}
            href={(code, column) => ledgerHref({ ...columnDrill({ by: columns.by, keys: columns.columns.map((c) => c.key), starts: split?.starts?.split(",") ?? [], from: period.from, to: period.to, dims: drill.dims }, column), code, leaveOut: ["closing"], source: drill.source, back: link({}) })} />
            : <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">More than 60 columns: choose a shorter period or longer columns.</p>)}
          {by === "total" && <>
            {explanation && <ExplainReport explanation={explanation} why={why} />}
            {cash && <p className="mb-3 text-center text-[12px] text-muted">Income and expenses when the money moved: invoices and bills as they are paid, cash sales and expenses on their day.</p>}
            <CompareTable lines={lines} headers={headers} diff={diff}
              // Accrual: an amount is its account's lines of the period, year-end closing left out as the statement leaves
              // it. Cash basis: a figure is a share of each invoice or bill as it was paid, which no list of ledger lines
              // adds up to, so it stays a plain figure.
              href={cash ? undefined : (l, i) => l.code ? ledgerHref({ code: l.code, ...(i === 0 ? { from: period.picked.from, to: period.picked.to } : compared[i - 1] ?? {}), ...drill, leaveOut: ["closing"], back: link({}) }) : null}
              extra={pct ? { header: "% of income", value: (l) => (l.values[0] === null ? "—" : percentOf(l.values[0], t.income.current)) } : undefined} />
          </>}
          <p className="mt-3 text-[13px] text-muted">Read from the ledger. A closed year still shows the profit it made: closing entries are left out.{by !== "total" ? " Columns are on the accrual basis." : ""}</p>
          <ReportFooter basis={cash ? "cash" : "accrual"} currency={currency} />
        </Card>
        <aside className="flex min-w-0 flex-[1_1_240px] flex-col gap-4">
          <Card><div className="text-[13px] text-muted">Gross margin</div><div className="num mt-1.5 text-[26px] font-semibold">{margin(t.gross_profit.current, t.income.current)}</div></Card>
          <Card><div className="text-[13px] text-muted">Net margin</div><div className="num mt-1.5 text-[26px] font-semibold">{margin(t.net_profit.current, t.income.current)}</div></Card>
        </aside>
      </div>
    </>
  );
}
