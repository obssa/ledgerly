import { notFound, redirect } from "next/navigation";
import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getBankAccounts, getCompanyDay, getCurrencies, getTransfer } from "@/lib/data";
import { withoutBalances } from "@/lib/accountBalance";
import { parseAcknowledged } from "@/lib/editWarnings";
import { TransferMoney } from "../../../BankingForms";

export const metadata = { title: "Edit transfer" };

/**
 * An edit of a posted transfer: it keeps its number and shows the new figures; the version before stays in its History.
 * One the bank statement agrees with, or dated in closed books, is edited after the pop-up on its page is confirmed:
 * what was confirmed arrives here as `?ack=` and is sent with the save.
 */
export default async function EditTransferPage({ params, searchParams }: PageProps<"/banking/transfers/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [transfer, { data }, currencies, day] = await Promise.all([getTransfer(id), getBankAccounts(), getCurrencies(), getCompanyDay()]);
  if (!transfer) notFound();
  if (!transfer.can.correct) redirect(`/banking/transfers/${encodeURIComponent(id)}`);
  // The accounts a transfer may use today, and the two it uses now, so the form opens as the transfer stands.
  const usable = data.filter((a) => a.kind !== "undeposited_funds" && (a.is_active || a.id === transfer.from_account.id || a.id === transfer.to_account.id));
  const money = day.canSeeBalances ? usable : withoutBalances(usable);   // 160: balances only for whoever may see them

  return (
    <>
      <PageTitle crumbs={[
        <Link key="l" href="/banking/transfers" className="hover:underline">Transfers</Link>,
        <Link key="t" href={`/banking/transfers/${encodeURIComponent(id)}`} className="hover:underline">Transfer {transfer.number}</Link>]}
        title={`Edit transfer ${transfer.number}`} />
      <Card className="max-w-[1000px]" label="Edit transfer">
        <p className="mb-3 text-[13px] text-muted">
          Change the date, the accounts, the amounts, the rate, the fee or the memo, say why, and save. The transfer keeps its number.
          {transfer.entries.length > 1 && " A transfer between two foreign currencies stays between two foreign currencies."}
        </p>
        <TransferMoney accounts={money} base={currencies.base_currency} editing={transfer} acknowledged={acknowledged} entry />
      </Card>
    </>
  );
}
