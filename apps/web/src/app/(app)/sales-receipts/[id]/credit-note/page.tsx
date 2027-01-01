import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { PageTitle } from "@/components/ui";
import { getInvoiceOptions, getSalesReceipt } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { CreditNoteForm } from "../../../invoices/[id]/credit-note/CreditNoteForm";

export const metadata = { title: "New credit note" };

/** 082: a credit note for a cash sale, the way a registered one is corrected; the credit stays as the customer's. */
export default async function CashSaleCreditNotePage({ params }: PageProps<"/sales-receipts/[id]/credit-note">) {
  const { id } = await params;
  const [receipt, options] = await Promise.all([getSalesReceipt(id), getInvoiceOptions()]);
  if (!receipt) notFound();
  // 172: what the customer withheld stays a credit against profit tax; the whole value credited is theirs.
  const withheld = receipt.withholding && !/^0+(\.0+)?$/.test(receipt.withholding) ? receipt.withholding : null;

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={`/sales-receipts/${encodeURIComponent(receipt.id)}`} className="hover:underline">Cash sale <span className="num">{receipt.number}</span></Link>, "Credit note"]}
        title={<>Credit note for <span className="num">{receipt.number}</span></>}
      />
      {receipt.status !== "void" ? (
        <>
          <p className="mb-4 max-w-[760px] text-sm text-muted">The sale was paid on the spot, so the credit note leaves the amount as the customer&apos;s credit: refund it from the credit note, or apply it to one of their invoices.</p>
          {withheld && (
            <p role="note" className="mb-4 max-w-[760px] rounded-lg bg-warn-tint px-3 py-2 text-sm">
              The customer withheld <b className="num">{formatAmount(withheld)}</b> of this sale{receipt.withholding_certificate ? <> (certificate <span className="num">{receipt.withholding_certificate}</span>)</> : null}.
              Their certificate still stands, so the {formatAmount(withheld)} stays in Withholding tax receivable, a credit against your profit tax, and the
              credit note credits the sale&apos;s value as usual: refund the customer the whole amount credited. Should their certificate be cancelled instead,
              refund only what they paid you and ask your accountant to clear the rest of their credit against Withholding tax receivable with a journal.
            </p>
          )}
          <CreditNoteForm invoice={{ ...receipt, lines: receipt.lines ?? [] }} taxRates={options.taxRates} projects={options.projects ?? []} tracking={{ classes: options.formContent?.track_classes ?? "off", locations: options.formContent?.track_locations ?? "off" }}
          classes={options.classes ?? []} locations={options.locations ?? []} canAdd={!options.demo} numbers={options.numbers} canApprove={options.canApprove} />
        </>
      ) : (
        <p className="text-sm text-muted">A void cash sale is not credited.</p>
      )}
    </>
  );
}
