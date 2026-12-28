import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, Pill } from "@/components/ui";
import { getPaymentMethods, getRecordHistory, getRefund } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { StampLine } from "@/components/RecordStamp";
import { menu, menus } from "@/lib/documentActions";
import { formatMoney } from "@/lib/format";
import { ActionDialog } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { FixOptions } from "@/components/document/FixOptions";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, railTabs } from "@/components/document/tabs";
import { InBaseRows, paymentFixes, paymentRows } from "../../payments/paymentPage";
import { reverseRefund } from "../actions";

export const metadata = { title: "Refund" };

/**
 * One refund: money paid back to a customer, or received back from a supplier, and what it gives back (a credit note,
 * a supplier credit, the unused part of a payment). A posted one is edited in place with a reason (147), or reversed
 * when it did not go through, from More.
 */
export default async function RefundPage({ params }: PageProps<"/refunds/[id]">) {
  const { id } = await params;
  const [refund, history, methods] = await Promise.all([getRefund(id), getRecordHistory("refund", id), getPaymentMethods()]);
  if (!refund) notFound();
  const out = refund.direction === "out";
  const credit = refund.allocations?.[0];
  const posted = refund.status === "posted";
  const canReverse = posted && Boolean(refund.can.reverse);
  const canCorrect = posted && Boolean(refund.can.correct);
  const edit = `/refunds/${encodeURIComponent(refund.id)}/edit`;
  const who = refund.contact?.name ?? "";

  const groups = menus(
    menu("More",
      { kind: "print", label: "Print", title: `Refund ${out ? "to" : "from"} ${who}` },
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canReverse && { kind: "action", label: "Reverse", name: "reverse", danger: true }),
  );

  return (
    <PageActions actions={{ reverse: reverseRefund }}>
      <DocumentHeader
        crumbs={<>Refund</>}
        title={<>{formatMoney(refund.amount, refund.currency)} {out ? "to" : "from"} {who}</>}
        status={refund.status === "reversed" ? <Pill tone="bad">Reversed</Pill> : <Pill tone="good">Recorded</Pill>}
        edit={canCorrect ? { href: edit, label: "Edit", warnings: refund.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />

      <DocumentColumns rail={
        <DocumentRail tabs={railTabs(activityTab(refund.id, history))} label="More about this refund"
          summary={
            <DocumentSummary currency={refund.currency} summary={paymentRows(refund, out ? "Paid to the customer" : "Received from the supplier")}
              facts={<><span className="num"><Dt v={refund.payment_date} /></span></>} />
          } />
      }>
        <Card className="min-w-0" label="Refund">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3 text-sm">
            <div>
              <dt className="text-muted">{out ? "Customer" : "Supplier"}</dt>
              <dd>{refund.contact ? <Link href={`/${out ? "customers" : "suppliers"}/${encodeURIComponent(refund.contact.id)}`} className="font-bold hover:underline">{who}</Link> : "—"}</dd>
            </div>
            <div><dt className="text-muted">Date</dt><dd className="num"><Dt v={refund.payment_date} /></dd></div>
            <div><dt className="text-muted">Way</dt><dd>{out ? "Paid to the customer" : "Received from the supplier"}</dd></div>
            <div><dt className="text-muted">Payment method</dt><dd>{methodLabel(refund.method, refund.payment_method_id, methods.data)}</dd></div>
            <div><dt className="text-muted">Reference</dt><dd className="num">{refund.reference ?? "—"}</dd></div>
            <InBaseRows payment={refund} verb={out ? "paid" : "received"} />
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
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={paymentFixes({
            noun: "refund", canCorrect, blocked: refund.correct_blocked, canReverse,
            editButton: <ConfirmLink href={edit} warnings={refund.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
            changes: "Change the date, the account, the method, the reference or the amount.",
            reverse: "For a refund that did not go through: the entry is reversed and the credit is there to use again.",
          })} />
        </ActionDialog>
      )}
      <ActionDialog name="reverse" title="Reverse this refund">
        {canReverse ? (
          <ReasonForm name="reverse" id={refund.id} verb="reverse" warnings={refund.edit_warnings} button="Reverse refund" busy="Reversing…" date={{ label: "Date" }}
            intro="For a refund that did not go through. The entry is reversed and the credit is there to use again." />
        ) : <p className="text-sm text-muted">This refund cannot be reversed as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
