import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getBankAccounts, getCompanyDay, getCurrencies } from "@/lib/data";
import { withoutBalances } from "@/lib/accountBalance";
import { TransferMoney } from "../../BankingForms";
import { SavedNote } from "@/components/entry/SavedNote";
import { againKey } from "@/lib/savedNote";

export const metadata = { title: "New transfer" };

/**
 * A new transfer between two of the company's bank, wallet or cash accounts; once posted, its own page opens. With
 * ?from= and ?to= (a payment's "Transfer the money first"), it opens with those accounts when they are the company's.
 */
export default async function NewTransferPage({ searchParams }: PageProps<"/banking/transfers/new">) {
  const q = await searchParams;
  const { from, to } = q;
  const asked = { from: typeof from === "string" ? from : null, to: typeof to === "string" ? to : null };
  const [{ data, can, demo }, currencies, day] = await Promise.all([getBankAccounts(), getCurrencies(), getCompanyDay()]);
  const active = data.filter((a) => a.kind !== "undeposited_funds" && a.is_active);
  const money = day.canSeeBalances ? active : withoutBalances(active);   // 160: balances only for whoever may see them

  return (
    <>
      <PageTitle crumbs="New" title="New transfer" />
      {/* After Save and new: the transfer just posted, with a link to it. */}
      <SavedNote kind="transfer" query={q} />
      {demo ? <p className="text-[14px] text-muted">Not available in the demo.</p>
        : !can.transfer ? <p className="text-[14px] text-muted">Your role cannot make transfers.</p>
          : money.length < 2 ? <p className="text-[14px] text-muted">A transfer needs two bank, wallet or cash accounts. <Link href="/banking?tab=new" className="font-semibold text-brand hover:underline">Add account</Link></p>
            : (
              <Card label="Transfer">
                <h2 className="mb-2 text-[15px] font-bold">Move money between accounts</h2>
                <TransferMoney key={`${asked.from ?? ""}-${asked.to ?? ""}-${againKey(q)}`} accounts={money} base={currencies.base_currency} asked={asked} entry />
              </Card>
            )}
    </>
  );
}
