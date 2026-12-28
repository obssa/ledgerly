import Link from "@/components/Link";
import { notFound, redirect } from "next/navigation";
import { PageTitle, Pill } from "@/components/ui";
import { getSalesReceipt, getSalesReceiptOptions } from "@/lib/data";
import { parseAcknowledged } from "@/lib/editWarnings";
import { InvoiceForm } from "../../../invoices/new/InvoiceForm";
import { CustomizeFormLink } from "@/components/entry/CustomizeFormLink";

export const metadata = { title: "Edit cash sale" };

/**
 * E1: a draft cash sale is changed in the form it was made in, then saved again or posted. A posted one is edited there
 * too, with a reason, when the API says it can be (155): it keeps its number and shows the new figures, its goods leave
 * again at the new quantities, and the version before stays in its History. One the bank statement agrees with, or
 * dated in closed books, is edited after the pop-up on its page is confirmed; what was confirmed arrives here as `?ack=`
 * and is sent with the save. A cash sale registered with the tax authority, or credited, is corrected with a credit note.
 */
export default async function EditSalesReceiptPage({ params, searchParams }: PageProps<"/sales-receipts/[id]/edit">) {
  const { id } = await params;
  const { ack } = await searchParams;
  const acknowledged = parseAcknowledged(typeof ack === "string" ? ack : undefined);   // confirmed in the pop-up on the page before; only the fixed kinds
  const [receipt, options] = await Promise.all([getSalesReceipt(id), getSalesReceiptOptions()]);
  if (!receipt) notFound();
  const back = `/sales-receipts/${encodeURIComponent(id)}`;
  const draft = receipt.status === "draft";
  if (draft ? !receipt.can?.edit : !receipt.can?.correct) redirect(back);

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={back} className="hover:underline">Cash sale {receipt.number ?? "(draft)"}</Link>, "Edit"]}
        title={draft ? <>Edit cash sale <Pill>Draft</Pill></> : <>Edit cash sale <span className="num">{receipt.number}</span> <Pill tone="brand">Posted</Pill></>}
        actions={<CustomizeFormLink />}
      />
      <InvoiceForm options={options} kind="sales_receipt" draft={receipt as unknown as Parameters<typeof InvoiceForm>[0]["draft"]} acknowledged={draft ? [] : acknowledged} />
    </>
  );
}
