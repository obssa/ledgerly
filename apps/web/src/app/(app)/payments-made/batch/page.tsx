import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getBills, getCompanySettings, getPayingAccounts, getPaymentMethods, getSuppliers, getWithholdingAdvices } from "@/lib/data";
import { paidElsewhere } from "@/lib/batchPayments";
import { BatchPayForm } from "./BatchPayForm";

export const metadata = { title: "Pay bills in a batch" };

/**
 * Module 3: batch payments. Open bills in the company's currency, paid in one run from one account; bills open in
 * another currency are named, with a link to pay each supplier in Pay bills.
 */
export default async function BatchPaymentsPage() {
  const settings = await getCompanySettings();
  const currency = settings.base_currency;
  const [bills, { accounts, above }, paymentMethods] = await Promise.all([getBills(), getPayingAccounts(), getPaymentMethods()]);
  const open = bills.filter((b) => ["posted", "part_paid"].includes(b.status) && b.currency === currency && Number(b.amount_due) > 0)
    .sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999"));
  // The withholding suggested for each supplier, as on a single payment (lib/payments.ts).
  const advice = await getWithholdingAdvices(open.map((b) => b.contact.id));
  // What each supplier has that is not applied yet (an advance, a credit, a journal entry): the run does not use it, so the row says so.
  const listed = new Set(open.map((b) => b.contact.id));
  const suppliers = open.length ? (await getSuppliers({}).catch(() => ({ data: [] }))).data : [];
  const elsewhere = paidElsewhere(bills, currency);
  const notApplied = Object.fromEntries(suppliers.filter((s) => listed.has(s.id) && Number(s.not_applied ?? 0) > 0).map((s) => [s.id, s.not_applied as string]));
  return (
    <>
      <PageTitle title="Pay bills in a batch" actions={<Link href="/payments-made/new" className="btn">Pay one supplier</Link>} />
      <Card label="Pay run">
        <p className="mb-4 text-sm text-muted">
          Tick the bills to pay now, all or part of each. Each supplier gets one payment from the account chosen, with the tax withheld from them:
          the country&apos;s rule is suggested from the bills ticked, and you can change it. Cheques are written one supplier at a time.
        </p>
        <BatchPayForm bills={open} accounts={accounts} above={above} currency={currency} advice={advice} notApplied={notApplied} elsewhere={elsewhere} paymentMethods={paymentMethods} />
      </Card>
    </>
  );
}
