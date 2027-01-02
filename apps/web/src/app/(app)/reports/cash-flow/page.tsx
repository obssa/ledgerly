import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { Card, PageTitle, Pill, Segmented } from "@/components/ui";
import { getCashFlow, getDirectCashFlow, getReportPeriod } from "@/lib/data";
import { rangeLabel } from "@/lib/periods";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { COMPARE_FIELDS, compareQuery, periodColumnLabel, pickDiff, pickRangeComparisons } from "@/lib/compare";
import { cashFlowLines, directCashFlowLines } from "@/lib/compareLines";
import { periodQuery, exportPeriod } from "@/lib/periodParams";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, FindNumber, NarrowedNote, readFilter } from "@/components/ReportFilters";
import { filterFields, statementDrill, withFilters } from "@/lib/reportFilters";
import { cashFlowHref } from "@/lib/reportDrills";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainCashFlow } from "@/lib/assist/narrative/statements";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel } from "@/components/report/BarPanel";

export const metadata = { title: "Cash flow statement" };

/**
 * Module 10: the cash flow statement for a period, indirect or direct method, reconciled to the cash accounts, compared
 * with up to three other periods (previous period, the same period last year, any preset or dates of the reader's own).
 */
export default async function CashFlowPage({ searchParams }: PageProps<"/reports/cash-flow">) {
  const params = await searchParams;
  const period = await getReportPeriod(params);
  // The Filter (step 12): the accounts shown, the lines counted (a type, location, class or project); either method.
  const pf = await readFilter("cash-flow", params);
  const dims = pf.api;
  const drill = statementDrill(pf.filters);
  const direct = params.method === "direct";
  const cmp = pickRangeComparisons(params, period.picked, period.ctx);
  const diff = pickDiff(params, "none");
  const shown = compareQuery(cmp.slots, diff);
  const link = (method: string) => `/reports/cash-flow?${new URLSearchParams({ ...periodQuery(period.picked), ...shown, ...dims, ...(method === "direct" ? { method } : {}) })}`;
  // The way back from a ledger: this statement as it stands, its filter too.
  const here = `/reports/cash-flow?${new URLSearchParams({ ...periodQuery(period.picked), ...shown, ...dims, ...(direct ? { method: "direct" } : {}) })}`;
  const ranges = [{ from: period.from, to: period.to }, ...cmp.periods];
  const results = direct
    ? await Promise.all(ranges.map((r) => getDirectCashFlow({ from: r.from, to: r.to, ...dims })))
    : await Promise.all(ranges.map((r) => getCashFlow({ from: r.from, to: r.to, ...dims })));
  const first = results[0];
  const all = results.every(Boolean);
  const ownLabel = period.picked.from && period.picked.to ? periodColumnLabel({ from: period.picked.from, to: period.picked.to }, period.ctx) : "This period";
  const headers = [cmp.periods.length ? ownLabel : "Amount", ...cmp.periods.map((p) => p.label)];
  const lines = !all ? [] : direct
    ? directCashFlowLines(results as NonNullable<Awaited<ReturnType<typeof getDirectCashFlow>>>[])
    : cashFlowLines(results as NonNullable<Awaited<ReturnType<typeof getCashFlow>>>[]);

  return (
    <>
      <PageTitle title="Cash flow statement"
        actions={<ExportLink nav="/reports/cash-flow" report="cash-flow" params={{ ...exportPeriod(period.picked), ...shown, ...dims, ...(direct ? { method: "direct" } : {}) }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={params} fields={[...COMPARE_FIELDS, ...filterFields("cash-flow")]}>
          <CompareFilter slots={cmp.slots} diff={diff} />
          <FilterFields report="cash-flow" filters={pf.filters} choices={pf.choices} />
          <BarPanel label="View" value={direct ? "Direct method" : "Indirect method"} assist="report-view" run={null}>
            <Segmented label="Method" size="sm" className="!mb-0" items={[
              { key: "indirect", href: link("indirect"), label: "Indirect (from the profit)", active: !direct },
              { key: "direct", href: link("direct"), label: "Direct (cash received and paid)", active: direct },
            ]} />
          </BarPanel>
        </DateRangeFilter>
        <FindNumber />
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/cash-flow", { ...periodQuery(period.picked), ...shown, ...(direct ? { method: "direct" } : {}) }, f)}
        clear={withFilters("/reports/cash-flow", { ...periodQuery(period.picked), ...shown, ...(direct ? { method: "direct" } : {}) }, {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!first || !all ? <p className="text-[14px] text-muted">Not available in the demo, for your role, or for that period.</p> : (
          <Card className="min-w-0 flex-[4_1_560px]" label={direct ? "Cash flow statement, direct method" : "Cash flow statement"}>
            {/* The header across the whole card, the logo and names centred; the check under it. */}
            <ReportHeader title={direct ? "Cash flow statement (direct method)" : "Cash flow statement (indirect method)"} period={rangeLabel(period.picked, period.ctx)}
              filters={[cmp.periods.length ? `Compared with ${cmp.periods.map((p) => p.label).join(", ")}` : null, ...pf.labels]} />
            <div data-assist="cash-check" className="mb-3 flex flex-wrap items-center justify-center gap-3">
              <NarrowedNote filters={pf.filters} filtered={first.filtered} />
              {first.balanced ? <Pill tone="good">Agrees with the cash accounts</Pill> : <Pill tone="bad">Does not agree with the cash accounts</Pill>}
            </div>
            {!direct && <ExplainReport explanation={explainCashFlow({ flow: first as NonNullable<Awaited<ReturnType<typeof getCashFlow>>> })} />}
            <CompareTable lines={lines} headers={headers} diff={diff}
              href={(l, i) => cashFlowHref(l, { direct, range: ranges[i], ...drill, back: here,
                accounts: direct ? (results[i] as Awaited<ReturnType<typeof getDirectCashFlow>>)?.lines.find((x) => x.key === l.key)?.accounts.map((a) => a.code) : undefined })} />
            <p className="mt-3 text-[13px] text-muted">
              {direct
                ? <>Every entry that moved a cash, bank or mobile-money account is shown by its other side: sales and receivables are received from customers, expenses,
                  stock and payables are paid to suppliers, and so on. Money moved between the company&apos;s own cash accounts cancels out.</>
                : <>Cash is the cash, bank and mobile-money accounts (receipts not yet banked included). Investing is property, plant and equipment at cost; financing is
                  loans and capital; everything else on the balance sheet is working capital, with depreciation added back as a charge that used no cash.</>}
            </p>
            <ReportFooter basis={null} currency={first.currency} />
          </Card>
        )}
      </div>
    </>
  );
}
