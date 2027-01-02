import Link from "@/components/Link";
import { Card, PageTabs, PageTitle } from "@/components/ui";
import { pickTab, type PageTab } from "@/lib/tabs";
import { getIssueOptions, getItems, getReorder, getStock, getWarehouses } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { IssueToProject, NewWarehouse, TransferStock, WarehouseRow } from "../products/ItemForms";
import { RunningLow } from "./RunningLow";
import { Cur } from "@/components/CompanyCurrency";

export const metadata = { title: "Stock on hand" };

type Tab = "stock" | "move" | "issue" | "warehouses";

/**
 * Module 4: what is on hand in each warehouse, valued at weighted average cost (the total is the inventory account);
 * moving stock between warehouses, issuing materials to a project, and the warehouses, each in its own tab.
 */
export default async function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  const q = await searchParams;
  const [stock, warehouses, low, issue, items] = await Promise.all([getStock(), getWarehouses(), getReorder(), getIssueOptions(), getItems({})]);
  const active = warehouses.filter((w) => w.is_active);
  // The active products with stock somewhere (an archived one is not moved or issued), and how each is tracked.
  const live = new Map(items.data.map((i) => [i.id, i]));
  const stockItems = stock ? [...new Map(stock.data.filter((r) => live.has(r.item.id))
    .map((r) => [r.item.id, { id: r.item.id, name: r.item.name, tracking: live.get(r.item.id)?.tracking }])).values()] : [];
  // Stock still in an archived warehouse can be moved out of it, to an active one.
  const holding = new Set((stock?.data ?? []).map((r) => r.warehouse.id));
  const from = warehouses.filter((w) => w.is_active || holding.has(w.id)).map((w) => ({ id: w.id, name: w.is_active ? w.name : `${w.name} (archived)` }));
  const canMove = stockItems.length > 0 && active.length > 0 && from.length > 1;
  const canIssue = stockItems.length > 0 && active.length > 0 && Boolean(issue && issue.projects.length > 0 && issue.costAccounts.length > 0);
  const tabs: PageTab<Tab>[] = stock === null ? [] : [
    { key: "stock", label: "Stock on hand" },
    ...(canMove ? [{ key: "move" as const, label: "Move stock" }] : []),
    ...(canIssue ? [{ key: "issue" as const, label: "Issue to a project" }] : []),
    { key: "warehouses", label: "Warehouses", count: warehouses.length },
  ];
  const tab = tabs.length ? pickTab(tabs, q.tab) : "stock";

  return (
    <>
      <PageTitle title="Stock on hand"
        actions={<Link href="/reports/inventory-valuation" className="btn">Valuation</Link>} />
      <PageTabs label="Stock" path="/inventory" query={q} tabs={tabs} open={tab} />
      {tab === "stock" && low.length > 0 && (
        <Card className="mb-4" label="Running low">
          <RunningLow rows={low} warehouses={active.map((w) => ({ id: w.id, name: w.name }))} />
        </Card>
      )}
      {stock === null ? <Card><p className="text-sm text-muted">Not available in the demo.</p></Card> : (
        <>
          {tab === "stock" && (<>
          <Card className="!p-2" label="Stock on hand">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Product</th><th scope="col">Warehouse</th><th scope="col" className="!text-right">On hand</th><th scope="col" className="!text-right">Average cost</th><th scope="col" className="!text-right">Value<Cur /></th><th scope="col"><span className="sr-only">Bin card</span></th></tr></thead>
                <tbody>
                  {stock.data.length === 0 && <tr><td colSpan={6} className="text-muted">Nothing on hand.</td></tr>}
                  {stock.data.map((r) => (
                    <tr key={`${r.item.id}-${r.warehouse.id}`}>
                      <td className="font-semibold"><Link href={`/products/${encodeURIComponent(r.item.id)}`} className="hover:underline">{r.item.name}</Link></td>
                      <td>{r.warehouse.name}</td>
                      <td className="num text-right">{formatAmount(r.quantity)} {r.item.unit}</td>
                      <td className="num text-right">{formatAmount(r.average_cost)}</td>
                      <td className="num text-right font-semibold">{formatAmount(r.value)}</td>
                      <td><Link href={`/inventory/bin-card?item=${encodeURIComponent(r.item.id)}&warehouse=${encodeURIComponent(r.warehouse.id)}`} className="text-[13px] font-semibold text-brand hover:underline">Bin card</Link></td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={4}>Total</td><td className="num text-right">{formatAmount(stock.total_value)}</td><td /></tr></tfoot>
              </table>
            </div>
          </Card>
          {active.length > 0 && (
            <p className="mt-3 text-[13px]"><Link href="/inventory/count" className="font-semibold text-brand hover:underline">Count stock</Link> <span className="text-muted">: enter what was counted in a warehouse; differences are adjusted at cost.</span></p>
          )}
          </>)}
          {tab === "move" && (
            <Card className="max-w-[1000px]" label="Move stock">
              <h2 className="mb-2 text-[15px] font-bold">Move stock between warehouses</h2>
              <TransferStock items={stockItems} warehouses={active} from={from} />
            </Card>
          )}
          {tab === "issue" && issue && (
            <Card className="max-w-[1000px]" label="Issue to a project">
              <h2 className="mb-1 text-[15px] font-bold">Issue materials to a project</h2>
              <p className="mb-3 text-[13px] text-muted">They leave the warehouse at its average cost and post to the cost account, tagged with the project, so they count in its profit.</p>
              <IssueToProject items={stockItems} warehouses={active} projects={issue.projects} costAccounts={issue.costAccounts} above={issue.above} />
            </Card>
          )}
          {tab === "warehouses" && (
          <Card className="max-w-[620px]" label="Warehouses">
            <h2 className="mb-2 text-[15px] font-bold">Warehouses</h2>
            <ul className="mb-3 text-sm">{warehouses.map((w) => <WarehouseRow key={w.id} warehouse={w} holdsStock={holding.has(w.id)} manage={items.can.edit} />)}</ul>
            {items.can.edit && <NewWarehouse />}
          </Card>
          )}
        </>
      )}
    </>
  );
}
