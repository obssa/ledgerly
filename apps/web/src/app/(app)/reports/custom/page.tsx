import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { measureLines } from "@/lib/compareLinesMeasure";
import { COMPARE_FIELDS, compareQuery, periodColumnLabel, pickDiff, pickRangeComparisons } from "@/lib/compare";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { exportPeriod } from "@/lib/periodParams";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { rangeLabel } from "@/lib/periods";
import { Card, PageTitle } from "@/components/ui";
import { getCustomReport, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { CUSTOM_COLUMNS, CUSTOM_MEASURES, CUSTOM_ROWS, CUSTOM_TYPES, columnLabel, customOptions, customTotalMeans } from "@/lib/reports";
import { ExportLink } from "../ReportsNav";
import { DrillAmount } from "@/components/DrillAmount";
import { customHref } from "@/lib/reportDrills";
import { periodQuery } from "@/lib/periodParams";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Custom report" };

/**
 * Module 10: a report put together here, from the ledger lines of the period: what the rows are, whether the columns are
 * the whole period or each month or quarter, which figure, and filters. A plain GET form, so it works without JavaScript
 * and the address can be saved, exported or scheduled like any other report. Its filters are the Filter bar's (step 12):
 * the accounts, a location, class or project (or none), a tag; and its own kind of account.
 */
export default async function CustomReportPage({ searchParams }: PageProps<"/reports/custom">) {
  const q = await searchParams;
  // Rows, columns and figure are the report's own; the kind of account, dimensions and tag are the Filter's (lib/reportFilters.ts).
  const pf = await readFilter("custom", q);
  const own = customOptions(q);
  const o = { rows: own.rows, columns: own.columns, measure: own.measure, account_type: pf.filters.account_type, project_id: pf.filters.project_id,
    location_id: pf.filters.location_id, class_id: pf.filters.class_id, tag_id: pf.filters.tag_id };
  const choice = { rows: o.rows, columns: o.columns, measure: o.measure };
  const period = await getReportPeriod(q);
  const cmp = pickRangeComparisons(q, period.picked, period.ctx);
  const diff = pickDiff(q, "pct");
  const ownLabel = period.picked.from && period.picked.to ? periodColumnLabel({ from: period.picked.from, to: period.picked.to }, period.ctx) : "This period";
  const headers = [ownLabel, ...cmp.periods.map((p) => p.label)];
  const comparedWith = cmp.periods.length ? `Compared with ${cmp.periods.map((p) => p.label).join(", ")}` : null;
  const kept = { ...choice, ...periodQuery(period.picked), ...compareQuery(cmp.slots, diff) };
  const here = `/reports/custom?${new URLSearchParams({ ...kept, ...pf.query })}`;
  // Narrowed to some accounts, a row of a kind, a name or a dimension is no one ledger: only an account's row opens it.
  const drill = (row: { key: string | null; code?: string | null }, range: { from?: string | null; to?: string | null }) =>
    pf.filters.account_ids && o.rows !== "account" ? null : customHref(o, row, range, here);
  const ranges = [{ from: period.from, to: period.to }, ...cmp.periods];
  const [r, ...others] = await Promise.all([getCustomReport({ ...choice, ...pf.api, from: period.from, to: period.to }),
    ...cmp.periods.map((x) => getCustomReport({ ...choice, ...pf.api, from: x.from, to: x.to }))]);
  const lines = cmp.periods.length && r && others.every(Boolean)
    ? measureLines([r, ...others] as NonNullable<typeof r>[], (x) => x.rows, (row) => row.key ?? "none", (row) => row.total,
      (row) => `${row.code ? `${row.code} ` : ""}${row.label}`, customTotalMeans(o) ? { label: "Total", value: (x) => x.total } : undefined)
    : null;
  const rowLabel = CUSTOM_ROWS.find(([v]) => v === o.rows)?.[1] ?? "Account";
  const select = (name: string, label: string, options: readonly (readonly [string, string])[], value: string | undefined, empty?: string) => (
    <div><label className="field-label" htmlFor={name}>{label}</label>
      <select className="field" id={name} name={name} defaultValue={value ?? ""}>
        {empty && <option value="">{empty}</option>}
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select></div>
  );

  return (
    <>
      <PageTitle title="Custom report" actions={<ExportLink nav="/reports/custom" report="custom" params={{ ...choice, ...exportPeriod(period.picked), ...compareQuery(cmp.slots, diff), ...pf.query }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["columns", "measure", "rows", ...COMPARE_FIELDS, ...filterFields("custom")]}>
          <CompareFilter slots={cmp.slots} diff={diff} />
          <FilterFields report="custom" filters={pf.filters} choices={pf.choices} hide={["account_type"]} />
          <BarPanel label="View" value={`By ${(CUSTOM_ROWS.find(([k]) => k === o.rows)?.[1] ?? "Account").toLowerCase()}${o.columns === "total" ? "" : `, ${(CUSTOM_COLUMNS.find(([k]) => k === o.columns)?.[1] ?? "").toLowerCase()}`}`} assist="report-view">
            <div className={PANEL_ROW}>
              {select("rows", "Rows", CUSTOM_ROWS, o.rows)}
              {select("columns", "Columns", CUSTOM_COLUMNS, o.columns)}
              {select("measure", "Figure", CUSTOM_MEASURES, o.measure)}
              {select("account_type", "Accounts", CUSTOM_TYPES, o.account_type, "All")}
            </div>
          </BarPanel>
        </DateRangeFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/custom", kept, f)} clear={withFilters("/reports/custom", kept, {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, for your role, or for that period.</p> : (
          <Card className="!p-2 min-w-0 flex-[4_1_560px]" label="Custom report">
            <div className="px-3 pt-3"><ReportHeader title="Custom report" period={rangeLabel(period.picked, period.ctx)} filters={[CUSTOM_MEASURES.find(([v]) => v === o.measure)?.[1], lines ? "Each row's total" : null, comparedWith, ...pf.labels]} /></div>
            {lines ? <CompareTable first={rowLabel} lines={lines} headers={headers} diff={diff}
              href={(l, i) => drill({ key: l.key === "none" ? null : l.key, code: l.code ?? r.rows.find((x) => x.key === l.key)?.code ?? null }, ranges[i])} /> : (<div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">{rowLabel}</th>
                  {r.columns.length > 1 && r.columns.map((c) => <th key={c} scope="col" className="!text-right">{columnLabel(c)}</th>)}
                  <th scope="col" className="!text-right">Total</th></tr></thead>
                <tbody>
                  {r.rows.length === 0 && <tr><td colSpan={r.columns.length + 2} className="text-muted">Nothing posted that matches, in the period.</td></tr>}
                  {r.rows.map((row) => (
                    <tr key={row.key ?? "none"}>
                      <td className={row.key ? "" : "text-muted"}>{row.code && <span className="num text-muted">{row.code} </span>}{row.label}</td>
                      {r.columns.length > 1 && row.values.map((v, i) => <td key={i} className="num text-right">{formatAmount(v)}</td>)}
                      <td className="num text-right font-semibold"><DrillAmount value={row.total} href={drill(row, ranges[0])} /></td>
                    </tr>
                  ))}
                </tbody>
                {customTotalMeans(o) && <tfoot><tr className="border-t-2 border-ink font-bold"><td>Total</td>
                  {r.columns.length > 1 && r.totals.map((t, i) => <td key={i} className="num text-right">{formatAmount(t)}</td>)}
                  <td className="num text-right">{formatAmount(r.total)}</td></tr></tfoot>}
              </table>
            </div>)}
            <p className="px-3 pb-2 text-[13px] text-muted">From the ledger lines of the period, year-end closing left out. &quot;Normal balance&quot; shows assets and expenses as debits less credits, and liabilities, equity and income as credits less debits; it has a total only for one account type, since adding different types means nothing.</p>
            <ReportFooter currency={r.currency} />
          </Card>
        )}
      </div>
    </>
  );
}
