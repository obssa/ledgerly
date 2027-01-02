import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/components/ui";
import { getBill, getBillOptions } from "@/lib/data";
import { creditWithheldOf } from "@/lib/documentWithholding";
import { CreditNoteForm } from "../../../invoices/[id]/credit-note/CreditNoteForm";

export const metadata = { title: "New supplier credit" };

/** What a supplier gives back on one posted bill: starts as a copy of the bill's lines. */
export default async function NewSupplierCreditPage({ params }: PageProps<"/bills/[id]/credit">) {
  const { id } = await params;
  const [bill, options] = await Promise.all([getBill(id), getBillOptions("credit")]);
  if (!bill || bill.type !== "bill") notFound();

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={`/bills/${encodeURIComponent(bill.id)}`} className="hover:underline">Bill <span className="num">{bill.reference ?? bill.number}</span></Link>, "Supplier credit"]}
        title={<>Supplier credit for <span className="num">{bill.reference ?? bill.number}</span></>}
      />
      {["posted", "part_paid", "paid"].includes(bill.status) ? (
        <CreditNoteForm invoice={bill} taxRates={options.taxRates} tracking={{ classes: options.formContent?.track_classes ?? "off", locations: options.formContent?.track_locations ?? "off" }}
          classes={options.classes ?? []} locations={options.locations ?? []} canAdd={!options.demo} numbers={options.numbers} canApprove={options.canApprove} withheld={creditWithheldOf(bill)} />
      ) : (
        <p className="text-sm text-muted">Only a posted bill is credited. Change the draft instead.</p>
      )}
    </>
  );
}
