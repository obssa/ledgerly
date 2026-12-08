import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { getMoveOffer } from "@/lib/data";
import { MoveToControlForm } from "./MoveToControlForm";

export const metadata = { title: "Move to a customer's or supplier's account" };

/**
 * An old balance on a sub-account under accounts receivable or payable, moved onto the control account for one customer
 * or supplier. Reached from the chart's Needs attention, the account's page and the payables and receivables check.
 * Nothing is moved until the form is sent.
 */
export default async function MoveToControlPage({ params }: PageProps<"/accounts/[id]/move">) {
  const { id } = await params;
  const found = await getMoveOffer(id);
  if (found === null) notFound();
  const back = `/accounts/${encodeURIComponent(id)}`;
  if (found === "forbidden") {
    return (
      <>
        <PageTitle title="Move a balance" />
        <Card className="max-w-[720px]">
          <p className="text-sm">Moving a balance posts a journal entry, which your role does not write. Ask an owner or accountant.</p>
          <p className="mt-3 text-[13px]"><Link href={back} className="font-semibold text-brand hover:underline">Back to the account</Link></p>
        </Card>
      </>
    );
  }
  const { offer, people, today } = found;

  return (
    <>
      <PageTitle crumbs={<Link href={back} className="hover:underline"><span className="num">{offer.account.code}</span> {offer.account.name}</Link>}
        title={`Move to ${offer.label}`} />
      <Card className="max-w-[820px]" label={`Move to ${offer.label}`}>
        <p className="max-w-[680px] text-sm text-muted">
          <span className="num">{offer.account.code}</span> {offer.account.name} sits under <span className="num">{offer.control.code}</span> {offer.control.name},
          where the {offer.side === "payable" ? "suppliers'" : "customers'"} accounts, the ageing report and {offer.side === "payable" ? "Pay bills" : "Receive a payment"} do
          not read it. Its balance belongs on one {offer.side === "payable" ? "supplier's" : "customer's"} account: choose whose.
        </p>
        {/* Always drawn: after a move the page is read again, and the form goes on to say what was done. */}
        <MoveToControlForm offer={offer} people={people} today={today} back={back} />
      </Card>
    </>
  );
}
