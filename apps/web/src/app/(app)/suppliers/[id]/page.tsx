import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { BalanceParts, NetBalance } from "@/components/BalanceFigures";
import { NothingInBase, OpenByCurrency, OpenQuotesAndOrders } from "@/components/OpenByCurrency";
import { balanceParts, netBalanceText } from "@/lib/balances";
import { Card, PageTitle, Pill } from "@/components/ui";
import { isDemoMode } from "@/lib/api";
import { getBaseCurrency, getCompanyCountry, getCostAccounts, getPaymentTerms, getSupplier } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { ArchiveSupplier, SupplierForm } from "../SupplierForm";

export const metadata = { title: "Supplier" };

/**
 * One supplier: what the company owes them (in each currency, when there is more than one), their issued purchase
 * orders, their recent posted bills, and their details.
 */
export default async function SupplierPage({ params }: PageProps<"/suppliers/[id]">) {
  const { id } = await params;
  const [supplier, terms, country, base] = await Promise.all([getSupplier(id), getPaymentTerms(true), getCompanyCountry(), getBaseCurrency()]);
  if (!supplier) notFound();
  const accounts = await getCostAccounts(supplier.default_expense_account_id);   // the one it has now stays listed
  const editable = Boolean(supplier.can?.edit) && !supplier.demo;
  const balance = balanceParts(supplier);
  // Pay in USD on a currency's row: for a role that may pay suppliers.
  const canPay = Boolean(supplier.can?.pay) && !supplier.demo;

  return (
    <>
      <PageTitle
        crumbs={<>Supplier</>}
        title={<>{supplier.name} {!supplier.is_active && <Pill>Archived</Pill>}</>}
        actions={editable ? <ArchiveSupplier supplier={supplier} /> : undefined}
      />
      <div className="flex max-w-[1100px] flex-wrap items-start gap-4">
        <div className="flex min-w-0 flex-[1_1_280px] flex-col gap-4">
          <Card className="min-w-0" label="Balance">
            <NothingInBase rows={supplier.open_by_currency} base={base} side="payable" />
            <div className="text-[13px] text-muted">{netBalanceText(supplier.open_balance, "payable") ? "Paid in advance: not used on a bill yet" : balance.hasCredits ? "We owe, less what is not applied" : "We owe on open bills"}</div>
            <div className="num mt-1 text-[28px] font-extrabold"><NetBalance value={supplier.open_balance} side="payable" id={supplier.id} link={!supplier.demo}
              unit={base && <span className="ml-1.5 text-[15px] font-semibold text-muted">{base}</span>} /></div>
            <BalanceParts party={supplier} side="payable" id={supplier.id} link={!supplier.demo} className="mt-1 text-[13px]" />
            {Number(balance.overdue) > 0 && <p className="mt-1 text-[13px] font-semibold text-warn">Overdue <span className="num">{formatAmount(balance.overdue)}</span></p>}
            {supplier.withholding_exempt && <p className="mt-1 text-sm text-muted">Exempt from withholding · {supplier.withholding_exempt_reason}</p>}
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={`/suppliers/${encodeURIComponent(supplier.id)}/statement`} className="btn">Statement</Link>
              {supplier.can?.bill && supplier.is_active && !supplier.demo && <Link href={`/bills/new?supplier=${encodeURIComponent(supplier.id)}`} className="btn">New bill</Link>}
              {Number(balance.owes) > 0 && canPay && <Link href={`/payments-made/new?supplier=${encodeURIComponent(supplier.id)}`} className="btn">Pay</Link>}
            </div>
            <OpenByCurrency rows={supplier.open_by_currency} base={base} side="payable" id={supplier.id} canPay={canPay} />
            <h2 className="mb-2 mt-5 text-[15px] font-bold">Recent bills</h2>
            {(supplier.recent_bills ?? []).length === 0 ? (
              <p className="text-sm text-muted">No posted bills yet.</p>
            ) : (
              <ul className="text-sm">
                {supplier.recent_bills!.map((b) => (
                  <li key={b.id} className="flex justify-between gap-2 border-t border-line py-1.5">
                    <Link href={`/bills/${encodeURIComponent(b.id)}`} className="num hover:underline">{b.number ?? "Draft"} · {b.reference ?? b.issue_date}</Link>
                    <span className="num font-semibold">{formatMoney(b.amount_due, b.currency)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <OpenQuotesAndOrders rows={supplier.open_by_currency} side="payable" id={supplier.id} />
        </div>
        <Card className="min-w-0 flex-[2_1_560px]" label="Supplier details">
          <SupplierForm supplier={supplier} accounts={accounts.accounts} above={accounts.above} readOnly={!editable} terms={terms} canAddAccount={!isDemoMode()} companyCountry={country} />
          {!editable && !supplier.demo && <p className="mt-4 text-sm text-muted">Only an accountant, bookkeeper, owner or admin can change a supplier.</p>}
        </Card>
      </div>
    </>
  );
}
