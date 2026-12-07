import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getSalesReceipt, getSalesReceiptOptions } from "@/lib/data";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";

export const metadata = { title: "Edit cash sale" };

/**
 * E1: a draft cash sale is changed in the form it was made in, then saved again or posted. A posted one is not changed:
 * it is voided and recorded again, or corrected with a credit note, so this page sends it back to its own.
 */
export default async function EditSalesReceiptPage({ params }: PageProps<"/sales-receipts/[id]/edit">) {
  const { id } = await params;
  const [receipt, options] = await Promise.all([getSalesReceipt(id), getSalesReceiptOptions()]);
  if (!receipt) notFound();
  const back = `/sales-receipts/${encodeURIComponent(id)}`;
  if (receipt.status !== "draft" || !receipt.can?.edit) redirect(back);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Cash sale {receipt.number ?? "(draft)"}</Link>, "Edit"]}
        title={<>Edit cash sale <Pill>Draft</Pill></>}
      />
      <InvoiceForm options={options} kind="sales_receipt" draft={receipt as unknown as Parameters<typeof InvoiceForm>[0]["draft"]} />
    </>
  );
}
