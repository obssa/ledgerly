import { periodQuery } from "@/lib/periodParams";
import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { measureLines } from "@/lib/compareLinesMeasure";
import { COMPARE_FIELDS, compareQuery, periodColumnLabel, pickDiff, pickRangeComparisons } from "@/lib/compare";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { exportPeriod } from "@/lib/periodParams";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { rangeLabel } from "@/lib/periods";
import { Card, PageTitle } from "@/components/ui";
import { getDocumentAnalysis, getReportPeriod } from "@/lib/data";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainAnalysis } from "@/lib/assist/narrative/operations";
import { formatAmount } from "@/lib/format";
import { perUnit } from "@/lib/decimal";
import { ExportLink } from "./ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { apiQuery, filterFields, pickFilters, withFilters } from "@/lib/reportFilters";
import Link from "@/components/Link";
import { Dt } from "@/components/Dt";
import { DrillAmount } from "@/components/DrillAmount";
import { analysisRow, analysisRowHref } from "@/lib/reportDrills";
import { sourceHref } from "@/lib/journal";
import { typeLabel } from "@/lib/transactionColumns";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel } from "@/components/report/BarPanel";

/**
 * Sales or purchases in a period by customer or supplier, item or month (credits taken off, base currency). Filter (step
 * 12): whose, which item, whose sale, a document by its number, a location or class.
 */
export async function DocumentAnalysisView({ side, q }: { side: "sales" | "purchases"; q: Record<string, string | string[] | undefined> }) {
  const party = side === "sales" ? "Customer" : "Supplier";
  const groups: [string, string][] = [["contact", party], ["item", "Product/service"], ["month", "Month"], ...(side === "sales" ? [["salesperson", "Salesperson"] as [string, string]] : [])];
  const group = groups.some(([g]) => g === q.group) ? (q.group as string) : "contact";
  const period = await getReportPeriod(q);
  const cmp = pickRangeComparisons(group === "month" ? { c1: "none" } : q, period.picked, period.ctx);
  const diff = pickDiff(q, "pct");
  const own = period.picked.from && period.picked.to ? periodColumnLabel({ from: period.picked.from, to: period.picked.to }, period.ctx) : "This period";
  const headers = [own, ...cmp.periods.map((p) => p.label)];
  const comparedWith = cmp.periods.length ? `Compared with ${cmp.periods.map((p) => p.label).join(", ")}` : null;
  // The Filter (lib/reportFilters.ts): the lines of one class or location (a line's own, else its document's), an item, whose.
  const pf = await readFilter(side, q);
  const dims = pf.api;
  // An amount that was clicked: its row, whose documents the report then lists under the table (this period's only).
  const row = analysisRow(q.row);
  const [r, ...others] = await Promise.all([{ from: period.from, to: period.to, row }, ...cmp.periods.map((p) => ({ ...p, row: undefined }))].map((x) => getDocumentAnalysis(side, { group, from: x.from, to: x.to, row: x.row, ...dims })));
  const lines = cmp.periods.length && r && others.every(Boolean)
    ? measureLines([r, ...others] as NonNullable<typeof r>[], (x) => x.rows, (row) => row.key ?? "none", (row) => row.amount, (row) => row.label, { label: "Total", value: (x) => x.totals.amount })
    : null;
  const label = groups.find(([g]) => g === group)?.[1] ?? party;
  // The drill-down: a customer's (or supplier's) row opens their invoices (or bills) of the period.
  // The list takes the number, location and class; narrowed by an item or a salesperson, the row's documents are listed here instead.
  const list = side === "sales" ? "invoice-list" : "bill-list";
  const href = (key: string | null) => (group === "contact" && key && !pf.filters.item_id && !pf.filters.salesperson_id
    ? `/reports/${list}?${new URLSearchParams({ ...periodQuery(period.picked), ...apiQuery(list, pickFilters(list, { ...pf.query, names: key })) })}` : null);

  const here = { ...periodQuery(period.picked), ...dims };
  const drill = (key: string | null) => analysisRowHref(side, group, here, key);
  const detail = r?.detail;
  const detailOf = detail ? r.rows.find((x) => (x.key ?? "none") === detail.row) : undefined;

  return (
    <>
      <PageTitle title={side === "sales" ? "Sales analysis" : "Purchases analysis"} actions={<ExportLink nav={`/reports/${side}`} report={side} params={{ group, ...exportPeriod(period.picked), ...(group !== "month" ? compareQuery(cmp.slots, diff) : {}), ...dims }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["group", "row", ...COMPARE_FIELDS, ...filterFields(side)]}>
          {group !== "month" && <CompareFilter slots={cmp.slots} diff={diff} />}
          <FilterFields report={side} filters={pf.filters} choices={pf.choices} />
          <BarPanel label="View" value={`By ${label.toLowerCase()}`} assist="report-view">
            <label className="field-label" htmlFor="group">By</label>
            <select className="field" id="group" name="group" defaultValue={group}>{groups.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </BarPanel>
        </DateRangeFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters(`/reports/${side}`, { ...periodQuery(period.picked), group, ...(group !== "month" ? compareQuery(cmp.slots, diff) : {}) }, f)}
        clear={withFilters(`/reports/${side}`, { ...periodQuery(period.picked), group, ...(group !== "month" ? compareQuery(cmp.slots, diff) : {}) }, {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, for your role, or for that period.</p> : (
          <Card className="!p-2 min-w-0 flex-[4_1_560px]" label={side === "sales" ? "Sales" : "Purchases"}>
            <div className="px-3 pt-3"><ReportHeader title={`${side === "sales" ? "Sales" : "Purchases"} by ${label.toLowerCase()}`} period={rangeLabel(period.picked, period.ctx)}
              filters={[`Before tax, ${side === "sales" ? "credit notes" : "supplier credits"} taken off`, comparedWith, ...pf.labels]} />
              <ExplainReport explanation={explainAnalysis({ analysis: r })} /></div>
            {lines ? <CompareTable first={label} lines={lines} headers={headers} diff={diff} /> : (<div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">{label}</th>{group === "item" && <><th scope="col" className="!text-right">Quantity</th><th scope="col" className="!text-right">Average price</th></>}<th scope="col" className="!text-right">Documents</th>
                  <th scope="col" className="!text-right">Amount</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Share</th></tr></thead>
                <tbody>
                  {r.rows.length === 0 && <tr><td colSpan={group === "item" ? 7 : 5} className="text-muted">{pf.chips.length ? "Nothing in the period matches the filter." : "Nothing posted in the period."}</td></tr>}
                  {r.rows.map((row) => {
                    const link = href(row.key);
                    return (
                      <tr key={row.key ?? "none"}>
                        <td>{link ? <a href={link} className="hover:underline">{row.label}</a> : <span className={row.key ? "" : "text-muted"}>{row.label}</span>}</td>
                        {group === "item" && <><td className="num text-right">{row.quantity ?? ""}</td>
                          <td className="num text-right text-muted">{row.quantity && perUnit(row.amount, row.quantity) !== null ? formatAmount(perUnit(row.amount, row.quantity)!) : "—"}</td></>}
                        <td className="num text-right">{row.documents}</td>
                        <td className="num text-right font-semibold"><DrillAmount value={row.amount} href={drill(row.key)} what="the documents behind" /></td><td className="num text-right"><DrillAmount value={row.tax} href={drill(row.key)} what="the documents behind" /></td>
                        <td className="num text-right">{row.share === null ? "—" : `${row.share}%`}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={group === "item" ? 4 : 2}>Total</td>
                  <td className="num text-right">{formatAmount(r.totals.amount)}</td><td className="num text-right">{formatAmount(r.totals.tax)}</td><td /></tr></tfoot>
              </table>
            </div>)}
            <ReportFooter basis={null} currency={r.currency} />
            {detail && (
              <div id="documents" className="mt-4 overflow-x-auto border-t border-line pt-3 print:hidden">
                <h2 className="px-3 text-[14px] font-bold">Documents behind {detailOf?.label ?? "the row"}
                  <Link href={`/reports/${side}?${new URLSearchParams({ ...here, group } as Record<string, string>)}`} className="ml-2 inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2 py-0.5 text-[12px] font-semibold" aria-label="Close the list of documents">Close <span aria-hidden="true">×</span></Link>
                </h2>
                <table className="tbl">
                  <thead><tr><th scope="col">Date</th><th scope="col">Document</th><th scope="col">{party}</th><th scope="col" className="!text-right">Amount</th><th scope="col" className="!text-right">Tax</th></tr></thead>
                  <tbody>
                    {detail.documents.length === 0 && <tr><td colSpan={5} className="text-muted">No documents.</td></tr>}
                    {detail.documents.map((d) => (
                      <tr key={d.id}>
                        <td className="num"><Dt v={d.date} /></td>
                        <td>{typeLabel(d.type)} {d.number ?? ""}</td>
                        <td>{d.contact ?? "—"}</td>
                        <td className="num text-right"><DrillAmount value={d.amount} href={sourceHref({ type: d.type, id: d.id })} what="the transaction of" /></td>
                        <td className="num text-right">{formatAmount(d.tax)}</td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={3}>Total{detail.count > detail.documents.length ? ` of all ${detail.count} documents (the first ${detail.documents.length} shown)` : ""}</td>
                    <td className="num text-right">{formatAmount(detail.amount)}</td><td className="num text-right">{formatAmount(detail.tax)}</td></tr></tfoot>
                </table>
              </div>
            )}
          </Card>
        )}
      </div>
    </>
  );
}
