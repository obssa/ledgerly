import { Dt } from "@/components/Dt";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { asOfLabel } from "@/lib/periods";
import { Card, PageTitle, Pill } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { getReportAsOf, getStockAgeing, getWarehouses } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { STOCK_BANDS } from "@/lib/reports";
import { DrillAmount } from "@/components/DrillAmount";
import { binCardHref, oneWarehouse } from "@/lib/reportDrills";
import { asOfQuery } from "@/lib/periodParams";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Stock ageing" };

/** Module 4/10: what is on hand at a date, by days since it last sold: slow-moving (91 to 180 days) and dead stock (over 180, or never sold). */
export default async function StockAgeingPage({ searchParams }: PageProps<"/reports/stock-ageing">) {
  const q = await searchParams;
  const at = await getReportAsOf(q);
  const asOf = at.asOf;
  // The Filter (step 12): one item, one warehouse.
  const pf = await readFilter("stock-ageing", q);
  const warehouseId = pf.filters.warehouse_id;
  const [r, warehouses] = await Promise.all([getStockAgeing({ as_of: asOf, ...pf.api }), getWarehouses()]);

  // A value opens the item's bin card when the report is of one warehouse (the one chosen, or the only one).
  const drillWarehouse = oneWarehouse(warehouseId, warehouses);
  const back = `/reports/stock-ageing?${new URLSearchParams({ ...asOfQuery(at.picked), ...pf.query })}`;

  return (
    <>
      <PageTitle title="Stock ageing" actions={<ExportLink nav="/reports/stock-ageing" report="stock-ageing" params={{ as_of: asOf, range: at.picked.preset, ...pf.query }} />} />
      <ReportBar>
        <AsOfFilter bar picked={at.picked} keep={q} fields={filterFields("stock-ageing")}>
          <FilterFields report="stock-ageing" filters={pf.filters} choices={pf.choices} />
        </AsOfFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/stock-ageing", asOfQuery(at.picked), f)} clear={withFilters("/reports/stock-ageing", asOfQuery(at.picked), {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, or for that date.</p> : (
          <div className="min-w-0 flex-[4_1_560px]">
            <div className="mb-4 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
              {r.bands.map((b) => (
                <Card key={b.band} label={STOCK_BANDS[b.band]?.label ?? b.band}>
                  <div className="text-[12px] font-semibold text-muted">{STOCK_BANDS[b.band]?.label ?? b.band}</div>
                  <div className="num mt-1 text-[18px] font-bold">{formatAmount(b.value)}</div>
                  <div className="text-[12px] text-muted">{b.items} {b.items === 1 ? "item" : "items"}{STOCK_BANDS[b.band]?.note ? ` · ${STOCK_BANDS[b.band].note}` : ""}</div>
                </Card>
              ))}
            </div>
            <Card className="!p-2" label="Stock on hand by days since it last sold">
              <div className="px-3 pt-3"><ReportHeader title="Stock ageing" period={asOfLabel(r.as_of, at.ctx)} filters={[r.warehouse ? null : "All warehouses", "Values at cost", ...pf.labels]} /></div>
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th scope="col">Product</th><th scope="col" className="!text-right">On hand</th><th scope="col" className="!text-right">Value</th>
                    <th scope="col">Last sold</th><th scope="col">Last received</th><th scope="col" className="!text-right">Days since sale</th><th scope="col">Band</th></tr></thead>
                  <tbody>
                    {r.rows.length === 0 && <tr><td colSpan={7} className="text-muted">Nothing on hand at this date.</td></tr>}
                    {r.rows.map((x) => {
                      const band = STOCK_BANDS[x.band];
                      return (
                        <tr key={x.item.id}>
                          <td><Link href={`/products/${encodeURIComponent(x.item.id)}`} className="font-semibold hover:underline">{x.item.name}</Link>
                            {x.item.sku && <span className="block text-[11px] text-muted">{x.item.sku}</span>}</td>
                          <td className="num text-right">{formatAmount(x.quantity)} {x.item.unit}</td>
                          <td className="num text-right font-semibold"><DrillAmount value={x.value} href={binCardHref(x.item.id, drillWarehouse, { to: asOf }, back)} /></td>
                          <td className="num"><Dt v={x.last_sold_on} /></td>
                          <td className="num"><Dt v={x.last_received_on} /></td>
                          <td className="num text-right">{x.days_since_sale ?? "—"}</td>
                          <td>{band?.note ? <Pill tone={band.note === "dead stock" ? "bad" : "warn"}>{band.note}</Pill> : <span className="text-[13px] text-muted">{band?.label ?? x.band}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={2}>Total</td><td className="num text-right">{formatAmount(r.total_value)}</td><td colSpan={4} /></tr></tfoot>
                </table>
              </div>
              <ReportFooter basis={null} currency={r.currency} />
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
