import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import { PageTitle } from "@/components/ui";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";
import { getBankDeposit, getBankDepositOptions, getCompanyDay } from "@/lib/data";
import { trackedColumns } from "@/lib/trackedColumns";
import { parseAcknowledged } from "@/lib/editWarnings";
import { DepositForm } from "../../DepositForm";

export const metadata = { title: "Edit bank deposit" };

/**
 * An edit of a posted deposit: it keeps its number and shows the new figures; the version before stays in its History.
 * One the bank statement agrees with, or dated in closed books, is edited after the pop-up on its page is confirmed:
 * what was confirmed arrives here as `?ack=` and is sent with the save.
 */
export default async function EditBankDepositPage({ params, searchParams }: PageProps<"/banking/deposits/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [deposit, options, day] = await Promise.all([getBankDeposit(id), getBankDepositOptions(id), getCompanyDay()]);
  if (!deposit || !options) notFound();
  if (!deposit.can.edit) redirect(`/banking/deposits/${encodeURIComponent(id)}`);

  return (
    <>
      <PageTitle crumbs={[
        <Link key="d" href={`/banking/deposits/${encodeURIComponent(id)}`} className="hover:underline">Deposit {deposit.number}</Link>]}
        title={`Edit deposit ${deposit.number}`} actions={<CustomizeFormLink section="form-columns" />} />
      <DepositForm options={options} deposit={deposit} acknowledged={acknowledged} columns={trackedColumns(day.formContent, "bank_deposit")} />
    </>
  );
}
