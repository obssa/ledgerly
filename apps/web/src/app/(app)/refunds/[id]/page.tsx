import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getRefund } from "@/lib/data";
import { formatMoney } from "@/lib/format";
import { ReverseRefund } from "../ReverseRefund";
import { FixPayment } from "../../payments/EditingPayment";
import { RecordHistory, RecordStamp } from "@/components/RecordStamp";

export const metadata = { title: "Refund" };

export default async function RefundPage({ params }: PageProps<"/refunds/[id]">) {
  const { id } = await params;
  const refund = await getRefund(id);
  if (!refund) notFound();
  const out = refund.direction === "out";
  const credit = refund.allocations?.[0];

  return (
    <>
      <PageTitle
        crumbs={<>Refund</>}
        title={<>{formatMoney(refund.amount, refund.currency)} {out ? "to" : "from"} {refund.contact?.name} {refund.status === "reversed" ? <Pill tone="bad">Reversed</Pill> : <Pill tone="good">Recorded</Pill>}</>}
      />
      <RecordStamp kind="refund" id={id} />
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_520px]" label="Refund">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={refund.payment_date} /></dd></div>
            <div><dt className="text-muted">Way</dt><dd>{out ? "Paid to the customer" : "Received from the supplier"}</dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{refund.method.replace("_", " ")}</dd></div>
            <div><dt className="text-muted">Reference</dt><dd className="num">{refund.reference ?? "—"}</dd></div>
            <div>
              <dt className="text-muted">Gives back</dt>
              <dd>
                {credit?.document
                  ? <Link href={`/${out ? "invoices" : "bills"}/${encodeURIComponent(credit.document_id)}`} className="num hover:underline">{credit.document.number}</Link>
                  : refund.refunds_payment_id
                    ? <Link href={`/${out ? "payments" : "payments-made"}/${encodeURIComponent(refund.refunds_payment_id)}`} className="hover:underline">The unused part of a payment</Link>
                    : "—"}
              </dd>
            </div>
          </dl>
        </Card>
        {refund.status === "posted" && (
          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
            {/* 147: edited in place with a reason, or why it cannot be as it is. */}
            <FixPayment href={`/refunds/${encodeURIComponent(refund.id)}/edit`} noun="refund" canCorrect={Boolean(refund.can.correct)} blocked={refund.correct_blocked} warnings={refund.edit_warnings}
              changes="Change the date, the account, the method, the reference or the amount." />
            {refund.can.reverse && <ReverseRefund id={refund.id} warnings={refund.edit_warnings} />}
          </aside>
        )}
      </div>
      <RecordHistory kind="refund" id={id} />
    </>
  );
}
