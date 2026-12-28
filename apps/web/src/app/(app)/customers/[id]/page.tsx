import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { BalanceParts, NetBalance } from "@/components/BalanceFigures";
import { NothingInBase, OpenByCurrency, OpenQuotesAndOrders } from "@/components/OpenByCurrency";
import { balanceParts, netBalanceText } from "@/lib/balances";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getBaseCurrency, getCompanyCountry, getCompanyToday, getCustomer, getPaymentTerms, getPriceListChoices } from "@/lib/data";
import { paymentStatus } from "@/lib/docStatus";
import { formatAmount, formatMoney } from "@/lib/format";
import { ArchiveCustomer, CustomerForm } from "../CustomerForm";

export const metadata = { title: "Customer" };

/**
 * One customer: what they owe (in each currency, when there is more than one), their live quotes and open orders, their
 * recent posted invoices, and their details.
 */
export default async function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  const { id } = await params;
  const [customer, priceLists, terms, country, base, today] = await Promise.all([getCustomer(id), getPriceListChoices(), getPaymentTerms(true), getCompanyCountry(), getBaseCurrency(), getCompanyToday()]);
  if (!customer) notFound();
  const editable = Boolean(customer.can?.edit) && !customer.demo;
  const over = customer.credit_limit !== null && Number(customer.open_balance) > Number(customer.credit_limit);
  const balance = balanceParts(customer);
  // Receive payment in USD on a currency's row: for a role that may record payments, on an active customer.
  const canReceive = Boolean(customer.can?.receive) && customer.is_active && !customer.demo;
  const canInvoice = Boolean(customer.can?.invoice) && customer.is_active && !customer.demo;

  return (
    <>
      <PageTitle
       
        title={<>{customer.name} {!customer.is_active && <Pill>Archived</Pill>}</>}
        actions={<>
          {/* New transaction, on the customer: the forms open with this customer chosen, each for a role that may. */}
          {canInvoice && <Link href={`/invoices/new?customer=${encodeURIComponent(customer.id)}`} className="btn btn-primary">New invoice</Link>}
          {canReceive && <Link href={`/payments/new?customer=${encodeURIComponent(customer.id)}`} className="btn">Receive payment</Link>}
          <Link href={`/customers/${encodeURIComponent(customer.id)}/statement`} className="btn">Statement</Link>
          {editable && <ArchiveCustomer customer={customer} />}
        </>}
      />
      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
          <Card className="min-w-0" label="Balance">
            <NothingInBase rows={customer.open_by_currency} base={base} side="receivable" />
            <div className="text-[13px] text-muted">{netBalanceText(customer.open_balance, "receivable") ? "In credit: payments and credit notes not used yet" : balance.hasCredits ? "Owes, less what is not applied" : "Owes on open invoices"}</div>
            <div className="num mt-1 text-[28px] font-extrabold"><NetBalance value={customer.open_balance} side="receivable" id={customer.id} link={!customer.demo}
              unit={base && <span className="ml-1.5 text-[15px] font-semibold text-muted">{base}</span>} /></div>
            <BalanceParts party={customer} side="receivable" id={customer.id} link={!customer.demo} className="mt-1 text-[13px]" />
            {Number(balance.overdue) > 0 && <p className="mt-1 text-[13px] font-semibold text-warn">Overdue <span className="num">{formatAmount(balance.overdue)}</span></p>}
            {customer.credit_limit && (
              <p className={`mt-1 text-sm ${over ? "font-semibold text-warn" : "text-muted"}`}>
                Credit limit {formatAmount(customer.credit_limit)}{over ? ": over the limit" : ""}
              </p>
            )}
            <OpenByCurrency rows={customer.open_by_currency} base={base} side="receivable" id={customer.id} canPay={canReceive} />
            <h2 className="mb-2 mt-5 text-[15px] font-bold">Recent invoices</h2>
            {(customer.recent_invoices ?? []).length === 0 ? (
              <p className="text-sm text-muted">No posted invoices yet.</p>
            ) : (
              <ul className="text-sm">
                {customer.recent_invoices!.map((inv) => (
                  <li key={inv.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-1.5">
                    <span className="num"><Link href={`/invoices/${encodeURIComponent(inv.id)}`} className="font-semibold hover:underline">{inv.number ?? "Draft"}</Link> · <Dt v={inv.issue_date} /></span>
                    <span className="flex items-center gap-2">
                      <span className="num font-semibold">{formatMoney(inv.amount_due, inv.currency)}</span>
                      {(() => { const st = paymentStatus(inv, today); return <Pill tone={st.tone}>{st.label}</Pill>; })()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <OpenQuotesAndOrders rows={customer.open_by_currency} side="receivable" id={customer.id} />
        </div>
        <Card className="min-w-0 flex-[2_1_560px]" label="Customer details">
          <CustomerForm customer={customer} readOnly={!editable} priceLists={priceLists} terms={terms} companyCountry={country} />
          {!editable && !customer.demo && <p className="mt-4 text-sm text-muted">Only an accountant, bookkeeper, owner or admin can change a customer.</p>}
        </Card>
      </div>
    </>
  );
}
