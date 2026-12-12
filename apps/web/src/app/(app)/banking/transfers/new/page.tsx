import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getBankAccounts, getCurrencies } from "@/lib/data";
import { TransferMoney } from "../../BankingForms";

export const metadata = { title: "New transfer" };

/** A new transfer between two of the company's bank, wallet or cash accounts; once posted, its own page opens. */
export default async function NewTransferPage() {
  const [{ data, can, demo }, currencies] = await Promise.all([getBankAccounts(), getCurrencies()]);
  const money = data.filter((a) => a.kind !== "undeposited_funds" && a.is_active);

  return (
    <>
      <PageTitle crumbs={[<Link key="t" href="/banking/transfers" className="hover:underline">Transfers</Link>]} title="New transfer" />
      {demo ? <p className="text-[14px] text-muted">Not available in the demo.</p>
        : !can.transfer ? <p className="text-[14px] text-muted">Your role cannot make transfers.</p>
          : money.length < 2 ? <p className="text-[14px] text-muted">A transfer needs two bank, wallet or cash accounts. <Link href="/banking?tab=new" className="font-semibold text-brand hover:underline">Add account</Link></p>
            : (
              <Card className="max-w-[1000px]" label="Transfer">
                <h2 className="mb-2 text-[15px] font-bold">Move money between accounts</h2>
                <TransferMoney accounts={money} base={currencies.base_currency} />
              </Card>
            )}
    </>
  );
}
