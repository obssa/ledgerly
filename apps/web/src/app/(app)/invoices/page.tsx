import { Dt } from "@/components/Dt";
import { ListFilterNote, ListPager, ListPeriod } from "@/components/ListPeriod";
import { ListSearch } from "@/components/ListSearch";
import { contactFilter, filterText, listQuery, listSearch } from "@/lib/lists";
import Link from "@/components/Link";
import { connection } from "next/server";
import { Card, PageTitle, Pill } from "@/components/ui";
import type { Invoice } from "@/lib/api";
import { getCompanyToday, getInvoices, getReportPeriod } from "@/lib/data";
import { paymentStatus } from "@/lib/docStatus";
import { formatMoney } from "@/lib/format";

export const metadata = { title: "Invoices" };

/** Tax-authority status. Only countries with an e-invoicing connector have submissions. */
function einvoiceBadge(inv: Invoice) {
  const s = inv.einvoice_submissions?.[0];
  if (!s) return <span className="text-muted">—</span>;
  if (s.status === "rejected") return <Pill tone="bad">Rejected · {s.last_error}</Pill>;
  if (s.status === "cleared") return <Pill tone="good">Cleared</Pill>;
  return <Pill tone="warn">Queued</Pill>;
}

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const q = await searchParams;
  // All dates unless a period is chosen: nothing disappears from the list.
  const period = await getReportPeriod(q, "all");
  // A customer's page leads here for their open invoices in one currency (See them): ?customer=, ?currency=, ?open=1.
  const filter = contactFilter(q, "customer");
  const invoices = await getInvoices({ ...listQuery(q, period.picked), ...filter.api });
  // Find by number (step 13): ours, the customer's PO number, or the customer's name; kept in the address.
  const search = listSearch(q);
  const keep = { ...filter.keep, search: search || undefined };
  await connection();
  const today = await getCompanyToday();
  // The e-invoice column only where the country clears invoices with the tax authority.
  const einvoicing = invoices.some((inv) => (inv.einvoice_submissions?.length ?? 0) > 0);

  return (
    <>
      <PageTitle
       
        title="Invoices"
        actions={<Link href="/invoices/new" className="btn btn-primary">+ New invoice</Link>}
      />
      <ListPeriod picked={period.picked} keep={keep} />
      {filter.active && <ListFilterNote text={filterText(filter, "invoices", invoices[0]?.contact.name ?? "this customer")} path="/invoices" picked={period.picked} />}
      <ListSearch path="/invoices" picked={period.picked} keep={keep} search={search} label="Number, PO no. or customer" name="Find an invoice" />
      <Card className="!p-2" label="Invoices">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead>
              <tr>
                {/* On a phone: the number (with its date under it), customer, and what is open (with the status under it). */}
                <th scope="col" className="max-sm:hidden">Date</th><th scope="col">No.</th><th scope="col">Customer</th><th scope="col" className="max-sm:hidden">Due date</th>
                <th scope="col" className="!text-right max-sm:hidden">Amount</th><th scope="col" className="!text-right">Open balance</th><th scope="col" className="max-sm:hidden">Status</th>
                {einvoicing && <th scope="col" className="max-sm:hidden">E-invoice</th>}
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 && <tr><td colSpan={einvoicing ? 8 : 7} className="text-muted">{search ? `No invoice found for "${search}" in this period.` : "No invoices in this period."}</td></tr>}
              {invoices.map((inv) => {
                const s = paymentStatus(inv, today);
                return (
                  <tr key={inv.id}>
                    <td className="num max-sm:hidden"><Dt v={inv.issue_date} /></td>
                    <td className="num font-semibold">
                      <Link href={`/invoices/${encodeURIComponent(inv.id)}`} className="hover:underline">{inv.number ?? <span className="text-muted">Draft</span>}</Link>
                      <span className="block text-[12px] font-normal text-muted sm:hidden"><Dt v={inv.issue_date} /></span>
                    </td>
                    <td>{inv.contact.name}</td>
                    <td className="num max-sm:hidden"><Dt v={inv.due_date} /></td>
                    <td className="num text-right max-sm:hidden">{formatMoney(inv.total, inv.currency)}</td>
                    <td className="num text-right font-semibold">{formatMoney(inv.status === "void" ? "0.00" : inv.amount_due, inv.currency)}
                      <span className="mt-1 block font-normal sm:hidden"><Pill tone={s.tone}>{s.label}</Pill></span>
                    </td>
                    <td className="max-sm:hidden"><Pill tone={s.tone}>{s.label}</Pill></td>
                    {einvoicing && <td className="max-sm:hidden">{einvoiceBadge(inv)}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
      <ListPager path="/invoices" picked={period.picked} next={invoices.next} prev={invoices.prev} keep={keep} />
    </>
  );
}
