import Link from "@/components/Link";
import { PageTitle } from "@/components/ui";
import { getBankDepositOptions } from "@/lib/data";
import { DepositForm } from "../DepositForm";

export const metadata = { title: "Bank deposit" };

/** A bank deposit: payments waiting in undeposited funds and other money, banked together (131). */
export default async function NewBankDepositPage({ searchParams }: PageProps<"/banking/deposits/new">) {
  const q = await searchParams;
  const options = await getBankDepositOptions();
  const saved = typeof q.saved === "string" && /^\d{1,9}$/.test(q.saved) ? q.saved : null;

  return (
    <>
      <PageTitle crumbs={[<Link key="b" href="/banking" className="hover:underline">Banking and cash</Link>, <Link key="d" href="/banking/deposits" className="hover:underline">Bank deposits</Link>]}
        title="Bank deposit" />
      {!options ? <p className="text-[14px] text-muted">Not available in the demo.</p>
        : !options.can.create ? <p className="text-[14px] text-muted">Your role cannot make deposits.</p>
          : <DepositForm key={saved ?? "new"} options={options} saved={saved} />}
    </>
  );
}
