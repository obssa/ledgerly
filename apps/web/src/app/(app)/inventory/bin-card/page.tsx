import { isDateKey, isMomentKey } from "@/lib/columns";
import { Dt } from "@/components/Dt";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { ReportBar } from "@/components/report/ReportBar";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { SourceLink } from "@/components/SourceLink";
import { BackToReport } from "@/components/DrillAmount";
import { safeBack } from "@/lib/drill";
import { OPEN_FROM } from "@/lib/periodParams";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Card, PageTitle } from "@/components/ui";
import { chooseColumns, rightAligned } from "@/lib/columns";
import { getBinCard, getItem, getItems, getWarehouses, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { BIN_COLUMNS, BIN_DEFAULTS, binRow, type BinColumn, type BinRow } from "@/lib/ledgerColumns";
import { periodQuery } from "@/lib/periodParams";
import { rangeLabel } from "@/lib/periods";

export const metadata = { title: "Bin card" };

const KIND: Record<string, string> = { opening: "Opening", purchase: "Received", sale: "Sold", sale_return: "Returned in", purchase_return: "Returned out",
  transfer_in: "Transfer in", transfer_out: "Transfer out", adjustment: "Adjustment", production: "Production", project_issue: "Issued to a project",
  landed_cost: "Landed cost", price_adjustment: "Price adjustment",
  // An edited invoice or bill is listed once, as edited; this line is the value its edit left on the stock (143).
  edit: "Cost changed by an edit" };
const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : undefined);
const def = (c: BinColumn) => BIN_COLUMNS.find((d) => d.key === c)!;

function cell(c: BinColumn, r: BinRow) {
  const v = r[c];
  if (v === null || v === "") return "";
  if (isDateKey(c) || isMomentKey(c)) return <Dt v={String(v)} seconds={isMomentKey(c)} />;
  if (c === "kind") return KIND[v] ?? v;
  if ((c === "qty_in" || c === "qty_out") && v === "0.00") return "";
  if (def(c).kind === "money" || def(c).kind === "count") return formatAmount(v);
  if (c === "document") return <SourceLink source={r.source}>{v}</SourceLink>;
  return v;
}

/**
 * The stock card of one item in one warehouse: every move in and out, with the running quantity and value. Customize
 * adds each move's document, its customer or supplier, the value moved and who made it. An edited invoice or bill is
 * one line, as it stands now: the version before is in the document's History, not here.
 */
export default async function BinCardPage({ searchParams }: PageProps<"/inventory/bin-card">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "this_fiscal_year_to_date");
  const itemId = uuid(q.item);
  const warehouseId = uuid(q.warehouse);
  // Opened from the menu, with no item chosen: choose one (and its warehouse).
  if (!itemId || !warehouseId) return <ChooseItem />;
  await connection();
  const { from, to } = period;
  const [item, warehouses, card] = await Promise.all([getItem(itemId), getWarehouses(), getBinCard({ item_id: itemId, warehouse_id: warehouseId, from, to })]);
  if (!item || !card) notFound();
  const warehouse = warehouses.find((w) => w.id === warehouseId);
  const cols = chooseColumns(q, BIN_COLUMNS, BIN_DEFAULTS);
  const custom = Boolean(q.cols) || q.customize === "1";
  const back = safeBack(q.back) ?? undefined;
  const keep = { ...periodQuery(period.picked), item: itemId, warehouse: warehouseId, back };
  // What the card ends on: the quantity and value after its last move (a report's value for this item opens here).
  const closing = card.moves.length ? { quantity: card.moves[card.moves.length - 1].balance_qty, value: card.moves[card.moves.length - 1].balance_value } : card.opening;
  const href = (extra: Record<string, string | undefined>) =>
    `/inventory/bin-card?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const align = (c: BinColumn) => (rightAligned(def(c).kind) ? "num text-right" : c === "date" ? "num" : "");
  const rows = card.moves.map(binRow);

  return (
    <>
      <PageTitle crumbs={[<Link key="item" href={`/products/${encodeURIComponent(item.id)}`} className="hover:underline">{item.name}</Link>, "Bin card"]}
        title={<>Bin card · {warehouse?.name ?? "Warehouse"}</>} />
      <BackToReport back={back} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={{ cols: custom ? cols.join(",") : undefined, back }} fields={["item", "warehouse"]}>
          <input type="hidden" name="item" value={itemId} /><input type="hidden" name="warehouse" value={warehouseId} />
        </DateRangeFilter>
        <ColumnCustomizer defs={BIN_COLUMNS} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })} resetHref={href({})} />
      </ReportBar>
      <Card className="!p-2" label="Bin card">
        <div className="px-3 pt-3">
          <ReportHeader title="Bin card" period={rangeLabel(period.picked, period.ctx)} filters={[`Product: ${item.name}`, warehouse ? `Warehouse: ${warehouse.name}` : null]} />
        </div>
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Bin card">
          <table className="tbl">
            <thead><tr>{cols.map((c) => <th key={c} scope="col" className={align(c).includes("text-right") ? "!text-right" : ""}>{def(c).label}</th>)}</tr></thead>
            <tbody>
              <tr className="font-semibold">{cols.map((c, i) => (
                <td key={c} className={align(c)}>{c === "balance_qty" ? formatAmount(card.opening.quantity) : c === "balance_value" ? formatAmount(card.opening.value) : i === 0 ? (from > OPEN_FROM ? <>Brought forward at <Dt v={from} /></> : "Brought forward") : ""}</td>
              ))}</tr>
              {rows.length === 0 && <tr><td colSpan={cols.length} className="py-6 text-center text-muted">No moves in this period.</td></tr>}
              {rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c} className={align(c)}>{cell(c, r)}</td>)}</tr>)}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ink font-bold">{cols.map((c, i) => (
                <td key={c} className={align(c)}>{c === "balance_qty" ? formatAmount(closing.quantity) : c === "balance_value" ? formatAmount(closing.value) : i === 0 ? "At the end of the period" : ""}</td>
              ))}</tr>
            </tfoot>
          </table>
        </div>
        <ReportFooter basis={null} />
      </Card>
    </>
  );
}

/** The bin card's first step from the menu: which stocked item, in which warehouse. */
async function ChooseItem() {
  const [items, warehouses] = await Promise.all([getItems({}), getWarehouses()]);
  const stocked = items.data.filter((i) => i.type === "inventory");
  return (
    <>
      <PageTitle title="Bin card" description="Every move of one item in one warehouse, with the quantity and value after each." />
      <Card className="max-w-[760px]" label="Choose an item">
        {stocked.length === 0 || warehouses.length === 0 ? (
          <p className="text-sm text-muted">No stock products yet. <Link href="/products/new" className="font-semibold text-primary hover:underline">Add a product</Link> with the type Stock product, then receive it into a warehouse.</p>
        ) : (
          <form method="get" className="flex flex-wrap items-end gap-3">
            <div className="min-w-[220px] flex-1"><label className="field-label" htmlFor="item">Product</label>
              <select className="field" id="item" name="item" required>{stocked.map((i) => <option key={i.id} value={i.id}>{i.sku ? `${i.sku} · ` : ""}{i.name}</option>)}</select></div>
            <div className="min-w-[180px]"><label className="field-label" htmlFor="warehouse">Warehouse</label>
              <select className="field" id="warehouse" name="warehouse" required>{warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</select></div>
            <button type="submit" className="btn btn-primary">Show bin card</button>
          </form>
        )}
      </Card>
    </>
  );
}
