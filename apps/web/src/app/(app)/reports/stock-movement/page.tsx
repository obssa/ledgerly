import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { rangeLabel } from "@/lib/periods";
import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getReportPeriod, getStockMovement, getWarehouses } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { DrillAmount } from "@/components/DrillAmount";
import { binCardHref, oneWarehouse } from "@/lib/reportDrills";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Stock movement" };

/** Module 4/10: per stock item, on hand at the start, what came in and went out, and on hand at the end of a period; Filter: an item, a warehouse. */
export default async function StockMovementPage({ searchParams }: PageProps<"/reports/stock-movement">) {
  const q = await searchParams;
  const period = await getReportPeriod(q);
  const pf = await readFilter("stock-movement", q);
  const warehouseId = pf.filters.warehouse_id;
  const [r, warehouses] = await Promise.all([getStockMovement({ from: period.from, to: period.to, ...pf.api }), getWarehouses()]);

  // The value at the start opens the item's bin card for the period, which is brought forward from it: only when the
  // report is of one warehouse (the one chosen, or the only one).
  const drillWarehouse = oneWarehouse(warehouseId, warehouses);
  const back = `/reports/stock-movement?${new URLSearchParams({ ...periodQuery(period.picked), ...pf.query })}`;

  return (
    <>
      <PageTitle title="Stock movement" actions={<ExportLink nav="/reports/stock-movement" report="stock-movement" params={{ ...exportPeriod(period.picked), ...pf.query }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={filterFields("stock-movement")}>
          <FilterFields report="stock-movement" filters={pf.filters} choices={pf.choices} />
        </DateRangeFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/stock-movement", periodQuery(period.picked), f)} clear={withFilters("/reports/stock-movement", periodQuery(period.picked), {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, or for that period.</p> : (
          <Card className="!p-2 min-w-0 flex-[4_1_560px]" label="Stock movement">
            <div className="px-3 pt-3"><ReportHeader title="Stock movement" period={rangeLabel(period.picked, period.ctx)}
              filters={[r.warehouse ? null : "All warehouses (transfers between them left out)", "Values at cost", ...pf.labels]} /></div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr><th scope="col">Product</th><th scope="col" className="!text-right">Opening</th><th scope="col" className="!text-right">In</th>
                    <th scope="col" className="!text-right">Out</th><th scope="col" className="!text-right">Sold</th><th scope="col" className="!text-right">Closing</th>
                    <th scope="col" className="!text-right">Closing value</th></tr>
                </thead>
                <tbody>
                  {r.rows.length === 0 && <tr><td colSpan={7} className="text-muted">No stock moved or held in the period.</td></tr>}
                  {r.rows.map((x) => (
                    <tr key={x.item.id}>
                      <td><Link href={`/products/${encodeURIComponent(x.item.id)}`} className="font-semibold hover:underline">{x.item.name}</Link>
                        {x.item.sku && <span className="block text-[11px] text-muted">{x.item.sku}</span>}</td>
                      <td className="num text-right">{formatAmount(x.opening_qty)}<span className="block text-[11px] text-muted"><DrillAmount value={x.opening_value} href={binCardHref(x.item.id, drillWarehouse, { from: period.from, to: period.to }, back)} /></span></td>
                      <td className="num text-right">{formatAmount(x.in_qty)}<span className="block text-[11px] text-muted">{formatAmount(x.in_value)}</span></td>
                      <td className="num text-right">{formatAmount(x.out_qty)}<span className="block text-[11px] text-muted">{formatAmount(x.out_value)}</span></td>
                      <td className="num text-right">{formatAmount(x.sold_qty)}</td>
                      <td className="num text-right">{formatAmount(x.closing_qty)} {x.item.unit}</td>
                      <td className="num text-right font-semibold">{formatAmount(x.closing_value)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-ink font-bold">
                    <td>Total value</td><td className="num text-right">{formatAmount(r.totals.opening_value)}</td><td className="num text-right">{formatAmount(r.totals.in_value)}</td>
                    <td className="num text-right">{formatAmount(r.totals.out_value)}</td><td /><td /><td className="num text-right">{formatAmount(r.totals.closing_value)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            <ReportFooter basis={null} currency={r.currency} />
          </Card>
        )}
      </div>
    </>
  );
}
