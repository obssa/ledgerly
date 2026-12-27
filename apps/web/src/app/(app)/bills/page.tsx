import { Dt } from "@/components/Dt";
import { ListFilterNote, ListPager, ListPeriod } from "@/components/ListPeriod";
import { contactFilter, filterText, listQuery } from "@/lib/lists";
import { periodQuery } from "@/lib/periodParams";
import Link from "@/components/Link";
import { connection } from "next/server";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getBills, getCompanyToday, getReportPeriod } from "@/lib/data";
import { paymentStatus } from "@/lib/docStatus";
import { formatMoney } from "@/lib/format";

export const metadata = { title: "Bills" };

/** Module 3: what suppliers have billed, newest first, and what is still to pay. */
export default async function BillsPage({ searchParams }: PageProps<"/bills">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  // A supplier's page leads here for their open bills in one currency (See them): ?supplier=, ?currency=, ?open=1.
  const filter = contactFilter(q, "supplier");
  const bills = await getBills({ ...listQuery(q, period.picked), ...filter.api });
  const search = typeof q.search === "string" ? q.search.trim().slice(0, 60) : "";
  const keep = { ...filter.keep, search: search || undefined };
  await connection();
  const today = await getCompanyToday();

  return (
    <>
      <PageTitle title="Bills and purchases"
        actions={<Link href="/bills/new" className="btn btn-primary">+ New bill</Link>} />
      <ListPeriod picked={period.picked} keep={keep} />
      {filter.active && <ListFilterNote text={filterText(filter, "bills", bills[0]?.contact.name ?? "this supplier")} path="/bills" picked={period.picked} />}
      {/* Find a bill by our number or the supplier's invoice number (the one on their statement). */}
      <form role="search" className="mb-4 flex flex-wrap items-end gap-2.5 print:hidden" aria-label="Find a bill">
        {Object.entries(periodQuery(period.picked)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
        {Object.entries(filter.keep).map(([k, v]) => v && <input key={k} type="hidden" name={k} value={v} />)}
        <div className="min-w-[260px]">
          <label className="field-label" htmlFor="search">Find by bill no. or ref</label>
          <input className="field" id="search" name="search" type="search" defaultValue={search} maxLength={60} />
        </div>
        <button type="submit" className="btn">Find</button>
        {search && <Link href={`/bills?${new URLSearchParams(periodQuery(period.picked))}`} className="btn">Show all</Link>}
      </form>
      <Card className="!p-2" label="Bills">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                {/* On a phone: the bill no. (with its date under it), supplier, and what is open (with the status under it). */}
                <th scope="col" className="max-sm:hidden">Date</th><th scope="col">Bill no.</th><th scope="col">Supplier</th><th scope="col" className="max-sm:hidden">Our no.</th><th scope="col" className="max-sm:hidden">Due date</th>
                <th scope="col" className="!text-right max-sm:hidden">Amount</th><th scope="col" className="!text-right">Open balance</th><th scope="col" className="max-sm:hidden">Status</th>
              </tr>
            </thead>
            <tbody>
              {bills.length === 0 && <tr><td colSpan={8} className="text-muted">{search ? `No bill numbered like "${search}" in this period.` : "No bills in this period."}</td></tr>}
              {bills.map((b) => {
                const s = paymentStatus(b, today);
                return (
                  <tr key={b.id}>
                    <td className="num max-sm:hidden"><Dt v={b.issue_date} /></td>
                    <td className="num font-semibold">
                      <Link href={`/bills/${encodeURIComponent(b.id)}`} className="hover:underline">{b.reference ?? (b.number ? <span className="font-normal text-muted">(none)</span> : <span className="text-muted">Draft</span>)}</Link>
                      <span className="block text-[12px] font-normal text-muted sm:hidden"><Dt v={b.issue_date} /></span>
                    </td>
                    <td>{b.contact.name}</td>
                    <td className="num text-[13px] text-muted max-sm:hidden">{b.number ?? "—"}</td>
                    <td className="num max-sm:hidden"><Dt v={b.due_date} /></td>
                    <td className="num text-right max-sm:hidden">{formatMoney(b.total, b.currency)}</td>
                    <td className="num text-right font-semibold">{formatMoney(b.status === "void" ? "0.00" : b.amount_due, b.currency)}
                      <span className="mt-1 block font-normal sm:hidden"><Pill tone={s.tone}>{s.label}</Pill></span>
                    </td>
                    <td className="max-sm:hidden"><Pill tone={s.tone}>{s.label}</Pill></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <ListPager path="/bills" picked={period.picked} next={bills.next} prev={bills.prev} keep={keep} />
    </>
  );
}
