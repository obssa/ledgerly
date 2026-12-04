import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { pickTab, type PageTab } from "@/lib/tabs";
import { getBins, getItem, getItemAccounts, getItemAssembly, getItems, getSupplierChoices, getWarehouses, getDateFormatter } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { AdjustStock, ArchiveItem, ItemForm } from "../ItemForms";
import { ItemUnits } from "./ItemUnits";
import { BundleParts } from "./BundleParts";
import { AssemblyPanel } from "./AssemblyPanel";
import { VariantsPanel } from "./VariantsPanel";
import { BinLocations } from "./BinLocations";

export const metadata = { title: "Product or service" };

type Tab = "details" | "stock" | "parts" | "assembly" | "variants" | "units";

/**
 * One item, in tabs: its details; what is on hand in each warehouse (with its bin card, bins, adjustments, batches
 * or serial numbers); a bundle's parts or what it is assembled from; its variants; its units. Each tab only for the
 * items it applies to.
 */
export default async function ItemPage({ params, searchParams }: PageProps<"/products/[id]">) {
  const q = await searchParams;
  const { date: fmtDate } = await getDateFormatter();
  const { id } = await params;
  const [item, warehouses, suppliers] = await Promise.all([getItem(id), getWarehouses(), getSupplierChoices()]);
  if (!item) notFound();
  const accounts = await getItemAccounts([item.income_account_id, item.expense_account_id]);
  const stock = item.type === "inventory";
  // 098: the bins (Bins page) it is kept in, by warehouse: what a count by bin uses.
  const bins = stock ? await getBins() : null;
  const binIn = new Map((bins?.data ?? []).filter((b) => b.is_active && b.items.some((i) => i.id === item.id)).map((b) => [b.warehouse_id, b.code]));
  const onHand = (item.balances ?? []).some((b) => parse(b.quantity) !== 0n);
  const choices = item.type === "bundle" ? (await getItems({})).data.filter((i) => i.type !== "bundle" && i.id !== item.id) : [];
  // 087: a stock item counted without batches may be assembled from other stock items.
  const assembled = stock && (item.tracking ?? "none") === "none";
  const [assembly, stockItems] = assembled ? await Promise.all([getItemAssembly(item.id), getItems({ })]) : [null, null];
  const tracked = item.tracking === "batch" || item.tracking === "serial";
  const showAssembly = Boolean(assembly && (assembly.parts.length > 0 || assembly.can.set_parts));
  const showVariants = item.type !== "bundle" && Boolean(item.parent || (item.variants ?? []).length > 0 || item.can?.variants);
  const tabs: PageTab<Tab>[] = [
    { key: "details", label: "Details" },
    ...(stock || tracked ? [{ key: "stock" as const, label: "Stock" }] : []),
    ...(item.type === "bundle" ? [{ key: "parts" as const, label: "Parts" }] : []),
    ...(showAssembly ? [{ key: "assembly" as const, label: "Assembly" }] : []),
    ...(showVariants ? [{ key: "variants" as const, label: "Variants", count: (item.variants ?? []).length || undefined }] : []),
    ...(item.type !== "service" ? [{ key: "units" as const, label: "Units" }] : []),
  ];
  const tab = pickTab(tabs, q.tab);

  return (
    <>
      <PageTitle crumbs={<>Product or service</>}
        title={<>{item.name} {!item.is_active && <Pill>Archived</Pill>}</>}
        actions={item.can?.edit ? <ArchiveItem item={item} onHand={onHand} /> : undefined} />
      <PageTabs label="This item" path={`/products/${encodeURIComponent(item.id)}`} query={q} tabs={tabs} open={tab} />
      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        {tab === "details" && (
          <Card className="min-w-0 flex-[1_1_560px]" label="Details">
            <ItemForm item={item} readOnly={!item.can?.edit} suppliers={suppliers} accounts={accounts} />
          </Card>
        )}
        {tab === "stock" && stock && (
          <Card className="min-w-0 flex-[1_1_300px]" label="On hand">
            <h2 className="text-[15px] font-bold">On hand</h2>
            {(item.balances ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">
              {warehouses.some((w) => w.is_active)
                ? "None yet. Record opening stock below."
                : <>None yet. Add a warehouse first, under <Link href="/inventory?tab=warehouses" className="font-semibold text-brand hover:underline">Stock on hand, Warehouses</Link>; then record opening stock here.</>}
            </p> : (
              <ul className="mt-2 text-sm">
                {item.balances!.map((b) => (
                  <li key={b.warehouse.id} className="flex justify-between gap-2 border-t border-line py-1.5">
                    <Link href={`/inventory/bin-card?item=${encodeURIComponent(item.id)}&warehouse=${encodeURIComponent(b.warehouse.id)}`} className="hover:underline">{b.warehouse.name}</Link>
                    <span className="num">{binIn.has(b.warehouse.id) && <span className="mr-2 text-[12px] text-muted">Bin {binIn.get(b.warehouse.id)}</span>}{formatAmount(b.quantity)} {item.unit} · {formatAmount(b.value)}</span>
                  </li>
                ))}
              </ul>
            )}
            {bins && (
              <p className="mt-3 border-t border-line pt-3 text-[13px]">
                <span className="font-bold">Bins: </span>
                {binIn.size === 0 ? <span className="text-muted">none yet. </span>
                  : <span>{[...binIn].map(([w, code]) => `${code} (${warehouses.find((x) => x.id === w)?.name ?? ""})`).join(", ")}. </span>}
                <Link href="/inventory/bins" className="font-semibold text-brand hover:underline">{binIn.size === 0 ? "Give it a bin" : "Change"}</Link>
                <span className="text-muted"> on the Bins page, where stock is counted one bin at a time.</span>
              </p>
            )}
            {item.can?.edit && warehouses.length > 0 && (
              <BinLocations itemId={item.id} warehouses={warehouses.filter((w) => w.is_active).map((w) => ({ id: w.id, name: w.name }))} locations={item.locations ?? []} />
            )}
            {item.can?.adjust && !item.is_active && (item.balances ?? []).length > 0 && (
              <p className="mt-5 border-t border-line pt-4 text-[13px] text-muted">Archived: restore it to adjust its stock.</p>
            )}
            {item.can?.adjust && item.is_active && warehouses.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <h3 className="mb-2 text-[14px] font-bold">Adjust stock</h3>
                <AdjustStock item={item} warehouses={warehouses.filter((w) => w.is_active)} />
              </div>
            )}
          </Card>
        )}
        {tab === "stock" && tracked && (
          <Card className="min-w-0 flex-[1_1_300px]" label={item.tracking === "serial" ? "Serial numbers" : "Batches"}>
            <h2 className="text-[15px] font-bold">{item.tracking === "serial" ? "Serial numbers in stock" : "Batches"}</h2>
            {(item.batches ?? []).length === 0 ? <p className="mt-2 text-sm text-muted">None yet. Each delivery names its batch as it comes in.</p> : (
              <ul className="mt-2 text-sm">
                {item.batches!.map((b) => (
                  <li key={`${b.id}-${b.warehouse ?? ""}`} className="flex justify-between gap-2 border-t border-line py-1.5">
                    <span><span className="num font-semibold">{b.number}</span> <span className="text-muted">{b.expires_on ? `expires ${fmtDate(b.expires_on)}` : "no expiry"}</span></span>
                    <span className="num">{b.quantity ?? "0.00"} {item.unit}{b.warehouse ? ` · ${b.warehouse}` : ""}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
        {tab === "parts" && (
          <Card className="min-w-0 flex-[1_1_360px]" label="Parts">
            <BundleParts item={item} choices={choices.map((i) => ({ id: i.id, name: i.name, unit: i.unit, type: i.type }))} />
          </Card>
        )}
        {tab === "variants" && (
          <Card className="min-w-0 flex-[1_1_320px]" label="Variants">
            <VariantsPanel item={item} />
          </Card>
        )}
        {tab === "assembly" && assembly && (
          <Card className="min-w-0 flex-[1_1_360px]" label="Assembly">
            <AssemblyPanel itemId={item.id} itemName={item.name} assembly={assembly}
              choices={(stockItems?.data ?? []).filter((i) => i.type === "inventory" && i.id !== item.id).map((i) => ({ id: i.id, name: i.name, unit: i.unit }))}
              warehouses={warehouses.filter((w) => w.is_active).map((w) => ({ id: w.id, name: w.name }))} />
          </Card>
        )}
        {tab === "units" && (
          <Card className="min-w-0 flex-[1_1_300px] max-w-[760px]" label="Units">
            <ItemUnits item={item} />
          </Card>
        )}
      </div>
    </>
  );
}
