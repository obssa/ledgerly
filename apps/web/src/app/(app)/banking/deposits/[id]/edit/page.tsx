import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import { PageTitle } from "@/components/ui";
import { getBankDeposit, getBankDepositOptions } from "@/lib/data";
import { DepositForm } from "../../DepositForm";

export const metadata = { title: "Edit bank deposit" };

/** An edit of a posted deposit: it keeps its number and shows the new figures; the version before stays in its History. */
export default async function EditBankDepositPage({ params }: PageProps<"/banking/deposits/[id]/edit">) {
  const { id } = await params;
  const [deposit, options] = await Promise.all([getBankDeposit(id), getBankDepositOptions(id)]);
  if (!deposit || !options) notFound();
  if (!deposit.can.edit) redirect(`/banking/deposits/${encodeURIComponent(id)}`);

  return (
    <>
      <PageTitle crumbs={[
        <Link key="d" href={`/banking/deposits/${encodeURIComponent(id)}`} className="hover:underline">Deposit {deposit.number}</Link>]}
        title={`Edit deposit ${deposit.number}`} />
      <DepositForm options={options} deposit={deposit} />
    </>
  );
}
