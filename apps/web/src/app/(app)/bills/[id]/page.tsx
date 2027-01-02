import { Dt } from "@/components/Dt";
import { LineTracking } from "@/components/LineTracking";
import { DocumentFields } from "@/components/DocumentFields";
import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { TransactionJournal } from "@/components/TransactionJournal";
import { Card, Pill } from "@/components/ui";
import { getAttachments, getBill, getCompanySettings, getDocumentBooks, getCompanyToday, getDocumentHistory, getLandedCosts, getLineDimensions, getMoneyAccounts, getOpenBills, getPaymentMethods, getRefundDraft, getTaxRateNames, getTransactionTags } from "@/lib/data";
import { DocumentTotals, savedTotals } from "@/components/DocumentTotals";
import { CERTIFICATE_WORDS, savedWithheld } from "@/lib/documentWithholding";
import { creditStatus, paymentStatus } from "@/lib/docStatus";
import { menu, menus, summaryOf, workflowOf } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { parse } from "@/lib/decimal";
import { ApiError } from "@/lib/api";
import { ApplyCredit } from "../../invoices/[id]/ApplyCredit";
import { AppliedList } from "@/components/AppliedList";
import { RefundPanel } from "../../refunds/RefundPanel";
import { InvoiceWorkflow, WorkflowButton } from "../../invoices/[id]/InvoiceActions";
import { notPostedLine, SENT_FOR_APPROVAL } from "@/lib/refusedPosting";
import { refusalFor } from "@/lib/session";
import { LandedCostPanel } from "./LandedCostPanel";
import { TagsBody, hasTags } from "../../tags/TagsPanel";
import { FixMistake, hasFixes } from "@/components/FixMistake";
import { ChangeNumber } from "@/components/ChangeNumber";
import { CertificateNumber } from "@/components/CertificateNumber";
import { DocumentHistoryPanel } from "@/components/DocumentHistoryPanel";
import { StampLine } from "@/components/RecordStamp";
import { NumberSavedNote } from "@/components/entry/NumberField";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { AttachFiles } from "@/components/document/AttachFiles";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { PostingPreview } from "@/components/assist/PostingPreview";
import type { RailTab } from "@/components/document/RailTabs";

export const metadata = { title: "Bill" };

/**
 * One bill or supplier credit: the document itself (the supplier, the lines and totals, possible duplicates, the check
 * against its order), and beside it what is owed, where the supplier is paid, and what belongs to it (history, files,
 * tags, what settles it). Everything that can be done with it is in the header: one main button, Edit, and the More menu.
 */
export default async function BillPage({ params, searchParams }: PageProps<"/bills/[id]">) {
  const { id } = await params;
  const { posted, attachment, corrected, draft, was } = await searchParams;
  // The company's settings give the base currency for landed costs; a role without company.view still sees the bill.
  const [bill, history, settings, files, tags, dims, rateNames] = await Promise.all([getBill(id), getDocumentHistory("bill", id),
    getCompanySettings().catch((error: unknown) => { if (error instanceof ApiError) return null; throw error; }),
    getAttachments("bill", id), getTransactionTags("bill", id), getLineDimensions(), getTaxRateNames()]);
  if (!bill) notFound();
  const live = !bill.demo;
  const credit = bill.type === "vendor_credit";
  const booked = ["posted", "part_paid", "paid"].includes(bill.status);
  const owed = ["posted", "part_paid"].includes(bill.status);
  const canApply = credit && Boolean(bill.can.apply) && owed && bill.amount_due !== "0.00" && live;
  const canRefund = credit && Boolean(bill.can.refund) && owed && bill.amount_due !== "0.00" && live;
  const postedBill = !credit && live && booked;
  // Everything else the page needs, asked for at once once the bill is known: one round, not six (speed, 21 Dec 2026).
  const [books, today, openBills, moneyAccounts, refundDraft, landed, paymentMethods] = await Promise.all([
    getDocumentBooks(bill),
    credit ? null : getCompanyToday(),
    canApply ? getOpenBills(bill.contact.id, bill.currency) : { open: [], elsewhere: [] },
    canRefund ? getMoneyAccounts(bill.currency) : [],
    // A refund saved as a draft (E2) opens again in the refund form, as it was saved.
    canRefund ? getRefundDraft(draft, "supplier", { credit_id: bill.id }) : null,
    postedBill ? getLandedCosts(bill.id) : null,
    canRefund ? getPaymentMethods() : undefined,
  ]);
  // In the usual words: "Overdue 12 days", "Due in 30 days", "Partially paid"; a supplier credit "Unapplied" or "Applied".
  const status = credit || today === null ? creditStatus(bill) : paymentStatus(bill, today);
  const payout = bill.contact.payout ?? {};
  const kind = credit ? "Supplier credit" : "Bill";
  const noun = kind.toLowerCase();
  const company = postedBill && settings ? settings : null;

  // ---------- what can be done with it now ----------
  const base = `/bills/${encodeURIComponent(bill.id)}`;
  const worked = workflowOf(bill);
  // The shared demo accounts read; they approve, reject and void nothing.
  const flow = live ? worked : { ...worked, approve: false, submit: false, reject: false, void: false };
  const payable = !credit && live && owed;
  // On the bill's own currency: a dollar bill opens Pay bills on the dollar bills, not on the birr ones.
  const payHref = `/payments-made/new?supplier=${encodeURIComponent(bill.contact.id)}&currency=${encodeURIComponent(bill.currency)}`;
  const canRenumber = live && Boolean(bill.can.renumber);
  // 181: the number of the receipt given to the supplier, entered once it is written: on a paid bill too.
  const canCertificate = live && !credit && Boolean(bill.can.certificate);
  const fixes = live && hasFixes(credit ? "supplier_credit" : "bill", bill);
  const hasLanded = landed !== null && company !== null && (landed.spread.length > 0 || landed.received.length > 0 || (landed.can.apply && Number(landed.left) > 0));
  // The Apply credit pop-up stays on the page once the credit is used up: it is there to say so, and that it was applied.
  const applies = credit && Boolean(bill.can.apply) && booked && live;

  const waiting = bill.status === "awaiting_approval";
  // A posting refused as the form was saved: the draft's page says why (kept five minutes for this document only).
  const notPosted = posted === "0" && bill.status === "draft" ? notPostedLine(await refusalFor(bill.id)) : null;
  const primary = flow.approve
    ? <>{flow.reject && <OpenAction name="reject">Reject</OpenAction>}<WorkflowButton id={bill.id} step="approve" waiting={waiting} /></>
    : flow.submit ? <WorkflowButton id={bill.id} step="submit" />
    // A payment already scheduled: paying now is the exception (pay, then cancel the schedule; the scheduled page says so).
    : payable ? (bill.scheduled_payment ? <Link href={payHref} className="btn">Pay now instead</Link> : <Link href={payHref} className="btn btn-primary">Pay this bill</Link>)
    : canApply ? <OpenAction name="apply" className="btn btn-primary">Apply credit</OpenAction>
    : undefined;
  const edit = !live ? null
    : ["draft", "awaiting_approval"].includes(bill.status) && bill.can.edit ? { href: `${base}/edit`, label: "Edit draft" }
    : !credit && bill.can.correct ? { href: `${base}/edit`, label: "Edit", warnings: bill.edit_warnings } : null;
  // The certificate of the tax withheld on the bill itself (180): printed once the bill is in the books.
  const certificate = !credit && booked && parse(bill.withholding ?? "0") > 0n ? `${base}/withholding-certificate` : null;
  const groups = menus(
    menu("More",
      certificate !== null && { kind: "link", label: "Withholding receipt", href: certificate },
      payable && !bill.scheduled_payment && { kind: "link", label: "Schedule payment", href: `/payments-made/scheduled/new?supplier=${encodeURIComponent(bill.contact.id)}` },
      canRenumber && { kind: "action", label: "Change number", name: "number" },
      canCertificate && { kind: "action", label: bill.withholding_certificate ? CERTIFICATE_WORDS.ours.change : CERTIFICATE_WORDS.ours.enter, name: "certificate" },
      fixes && { kind: "action", label: "Fix a mistake", name: "fix" },
      live && booked && !credit && Boolean(bill.can.credit) && { kind: "link", label: "Record a supplier credit", href: `${base}/credit` },
      canApply && { kind: "action", label: "Apply credit", name: "apply" },
      canRefund && { kind: "action", label: "Record a refund", name: "refund" },
      hasLanded && { kind: "action", label: "Landed cost", name: "landed-cost" },
      flow.void && { kind: "action", label: "Void", name: "void", danger: true }),
  );

  // ---------- beside the document ----------
  const applications = bill.applications ?? [];
  const tabs: RailTab[] = [];
  if (history) tabs.push({ key: "activity", label: "Activity", content: <DocumentHistoryPanel bare history={history} auditHref={`/audit?subject_id=${encodeURIComponent(bill.id)}`} /> });
  if (files) tabs.push({
    key: "files", label: "Files", count: files.data.length,
    content: <AttachFiles kind="bill" documentId={bill.id} files={files.data} canAdd={files.can.add && live} flag={typeof attachment === "string" ? attachment : undefined} />,
  });
  if (hasTags(tags)) tabs.push({
    key: "tags", label: "Tags", count: tags.data.length,
    content: <>
      <TagsBody kind="bill" id={bill.id} tags={tags} demo={bill.demo} />
      <p className="mt-3 text-[13px] text-muted">Tags are made and renamed in <Link href="/tags" className="font-semibold text-brand hover:underline">Manage tags</Link>.</p>
    </>,
  });
  // 141: what settles it (or what this credit settles), each un-applied on its own.
  if (booked || applications.length > 0) tabs.push({
    key: "applied", label: "Applied", count: applications.length,
    content: <AppliedList tab applications={applications} canUnapply={Boolean(bill.can.apply) && live}
      empty={credit ? "This credit has not been applied to a bill or paid back yet." : "No payment or credit has been applied to this bill yet."} />,
  });

  return (
    <InvoiceWorkflow id={bill.id} flow={flow} warnings={bill.edit_warnings}>
      <DocumentHeader
        crumbs={<>{kind}</>}
        title={<>{kind} {credit
          ? (bill.number ? <span className="num">{bill.number}</span> : "(draft)")
          // The Bill no.: the supplier's own number; ours (BILL-…) stays beside it as the reference.
          : bill.reference ? <span className="num">{bill.reference}</span> : bill.number ? null : "(draft)"}</>}
        status={<Pill tone={status.tone}>{status.label}</Pill>}
        note={!credit && bill.number ? <>Ref <span className="num">{bill.number}</span></> : undefined}
        primary={primary} edit={edit} menus={groups}
      />
      <StampLine history={history} />
      <NumberSavedNote was={was} number={bill.number} />
      {corrected === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">
          Changes saved. Activity shows what changed, and the version before.
        </p>
      )}
      {notPosted && <p role="status" data-not-posted="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{notPosted}</p>}
      {posted === "sent" && waiting && <p role="status" data-sent-for-approval="" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn print:hidden">{SENT_FOR_APPROVAL}</p>}
      {bill.warnings.map((w) => (
        <p key={`${w.type}-${w.bill_id ?? ""}`} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          Possible duplicate: {w.message}{" "}
          {w.bill_id && <Link href={`/bills/${encodeURIComponent(w.bill_id)}`} className="underline">Open it</Link>}
        </p>
      ))}

      {bill.match && bill.match.warnings.map((w) => (
        <p key={w} role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Check against the order: {w}</p>
      ))}
      {live && bill.can.approve && ["draft", "awaiting_approval"].includes(bill.status) && <PostingPreview kind="bills" id={bill.id} action="approve" waiting={waiting} />}

      <DocumentColumns rail={
        <DocumentRail tabs={tabs} open={typeof attachment === "string" ? "files" : undefined} label={`More about this ${noun}`}
          summary={
            <DocumentSummary summary={summaryOf(bill)} currency={bill.currency}
              facts={!credit && bill.due_date ? <>Due <span className="num"><Dt v={bill.due_date} /></span></> : undefined}>
              {payable && bill.scheduled_payment && (
                <Link href={`/payments-made/scheduled/${encodeURIComponent(bill.scheduled_payment.id)}`} className="mt-3 block rounded-lg bg-brand-tint px-3 py-2 text-[13px] font-semibold text-brand hover:underline">
                  Payment of {bill.currency} {formatAmount(bill.scheduled_payment.amount)} scheduled for <Dt v={bill.scheduled_payment.pay_on} />
                </Link>
              )}
              {/* Where the supplier is paid: read while paying, so it stays in sight beside the bill. */}
              {!credit && (
                <div className="mt-3 border-t border-line-soft pt-2.5 text-[13px]">
                  <h2 className="font-semibold">Pay to</h2>
                  {payout.bank_name || payout.mobile_money_number ? (
                    <dl className="mt-0.5">
                      {payout.bank_name && <div><dt className="inline text-muted">Bank </dt><dd className="inline">{payout.bank_name}</dd></div>}
                      {payout.account_name && <div><dt className="inline text-muted">Account name </dt><dd className="inline">{payout.account_name}</dd></div>}
                      {payout.account_number && <div><dt className="inline text-muted">Account </dt><dd className="num inline">{payout.account_number}</dd></div>}
                      {payout.mobile_money_number && <div><dt className="inline text-muted">{payout.mobile_money_provider ?? "Mobile money"} </dt><dd className="num inline">{payout.mobile_money_number}</dd></div>}
                    </dl>
                  ) : (
                    <p className="mt-0.5 text-muted">No payout details on the supplier yet.</p>
                  )}
                </div>
              )}
            </DocumentSummary>
          } />
      }>
        <Card className="min-w-0" label="Bill">
          <div className="flex flex-wrap justify-between gap-4 text-sm">
            <div>
              <div className="text-[13px] text-muted">Supplier</div>
              <Link href={`/suppliers/${encodeURIComponent(bill.contact.id)}`} className="font-bold hover:underline">{bill.contact.name}</Link>
              {bill.contact.tax_id && <div className="num text-[13px] text-muted">TIN {bill.contact.tax_id}</div>}
              <div className="mt-1 text-[13px]">{credit ? "Supplier credit no." : "Bill no."} <span className="num font-semibold">{bill.reference ?? "—"}</span></div>
              {credit && bill.original && (
                <div className="mt-1 text-[13px]">Original bill <Link href={`/bills/${encodeURIComponent(bill.original.id)}`} className="num font-semibold hover:underline">{bill.original.number}</Link></div>
              )}
            </div>
            <div className="text-right">
              <div><span className="text-muted">{credit ? "Supplier credit date" : "Bill date"}</span> <span className="num"><Dt v={bill.issue_date} /></span></div>
              {!credit && bill.payment_terms && <div><span className="text-muted">Terms</span> {bill.payment_terms.name}</div>}
              {bill.tax_mode && bill.tax_mode !== "exclusive" && <div><span className="text-muted">Amounts are</span> {bill.tax_mode === "inclusive" ? "Inclusive of tax" : "Out of scope of tax"}</div>}
              <DocumentFields doc={bill} />
              {!credit && <div><span className="text-muted">Due date</span> <span className="num"><Dt v={bill.due_date} /></span></div>}
              {books.foreign && <div className="text-muted">Exchange rate <span className="num">1 {bill.currency} = {bill.fx_rate} {books.baseCurrency}</span></div>}
            </div>
          </div>
          <div className="mt-5 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr><th scope="col">Description</th><th scope="col" className="!text-right">Qty</th><th scope="col" className="!text-right">Unit price ({bill.currency})</th><th scope="col" className="!text-right">Tax</th><th scope="col" className="!text-right">Amount ({bill.currency})</th></tr>
              </thead>
              <tbody>
                {bill.lines.map((l) => (
                  <tr key={l.line_no}>
                    <td>{l.description}<LineTracking dimensions={dims} line={l} doc={bill} /></td>
                    <td className="num text-right">{l.quantity}</td>
                    <td className="num text-right">{formatAmount(l.unit_price)}</td>
                    <td className="num text-right">{formatAmount(l.line_tax)}</td>
                    <td className="num text-right font-semibold">{formatAmount(l.line_subtotal)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {/* The same rows as the form (components/DocumentTotals), tax by code. */}
          <DocumentTotals className="ml-auto mt-4 max-w-[320px] text-sm" figures={savedTotals(bill, rateNames, {
            inBase: books.baseTotal ? { currency: books.baseCurrency, total: parse(books.baseTotal) } : undefined,
            balance: { label: credit ? "Remaining credit" : "Balance due", amount: parse(bill.amount_due) },
            // 180: the tax withheld from the supplier (a supplier credit: its part given back), under the Subtotal and off the balance.
            withheld: savedWithheld(credit ? "vendor_credit" : "bill", bill),
          })} />
          {!credit && (certificate || bill.withholding_certificate) && parse(bill.withholding ?? "0") > 0n && (
            <p className="ml-auto max-w-[320px] text-right text-[12px] text-muted">Withholding receipt{" "}
              {bill.withholding_certificate ? <span className="num">{bill.withholding_certificate}</span> : canCertificate ? "no number yet" : null}
              {canCertificate && <> <OpenAction name="certificate" className="text-[13px] font-semibold text-brand hover:underline print:hidden">{bill.withholding_certificate ? "Change" : "Enter it"}</OpenAction></>}
              {certificate && <> <Link href={certificate} className="text-[13px] font-semibold text-brand hover:underline print:hidden" data-withholding-certificate="">Print it</Link></>}</p>
          )}
          {bill.notes && <p className="mt-4 whitespace-pre-line text-sm text-muted">{bill.notes}</p>}
          {bill.match && bill.match.lines.length > 0 && (
            <section className="mt-6 border-t border-line pt-4" aria-label="Three-way match">
              <h2 className="text-[17px] font-bold">Against purchase order{" "}
                <Link href={`/purchase-orders/${encodeURIComponent(bill.match.order_id)}`} className="num hover:underline">{bill.match.order_number ?? "draft"}</Link></h2>
              <p className="mt-1 text-[13px] text-muted">What was ordered, what arrived on goods received notes, and what this bill charges. A difference is a warning, not a block.</p>
              <div className="mt-3 overflow-x-auto">
                <table className="tbl">
                  <thead>
                    <tr><th scope="col">Line</th><th scope="col" className="!text-right">Ordered</th><th scope="col" className="!text-right">Received</th>
                      <th scope="col" className="!text-right">Billed before</th><th scope="col" className="!text-right">This bill</th>
                      <th scope="col" className="!text-right">Order price</th><th scope="col" className="!text-right">Bill price</th></tr>
                  </thead>
                  <tbody>
                    {bill.match.lines.map((m) => (
                      <tr key={m.line_id}>
                        <td>{m.description}</td>
                        <td className="num text-right">{m.ordered}</td>
                        <td className="num text-right">{m.received ?? "—"}</td>
                        <td className="num text-right">{m.billed_elsewhere}</td>
                        <td className={`num text-right ${m.over ? "font-semibold text-bad" : ""}`}>{m.quantity}</td>
                        <td className="num text-right">{formatAmount(m.order_price)}</td>
                        <td className={`num text-right ${m.price_differs ? "font-semibold text-warn" : ""}`}>{formatAmount(m.bill_price)}{m.price_change && m.price_differs ? ` (${m.price_change}%)` : ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </Card>
        {books.journal && <TransactionJournal found={books.journal} />}
      </DocumentColumns>

      {/* The pop-ups behind the menu. Each is on the page while its menu item can be: what it did is then said after it closes. */}
      {canCertificate && (
        <ActionDialog name="certificate" title={CERTIFICATE_WORDS.ours.title}>
          <CertificateNumber id={bill.id} current={bill.withholding_certificate ?? null} side="ours" />
        </ActionDialog>
      )}
      {canRenumber && (
        <ActionDialog name="number" title="Change number">
          <ChangeNumber id={bill.id} current={bill.reference ?? ""} field="reference" noun={noun} />
        </ActionDialog>
      )}
      {fixes && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right, for the state it is in. Each of them keeps the history.">
          <FixMistake kind={credit ? "supplier_credit" : "bill"} doc={bill} canVoid={flow.void} />
        </ActionDialog>
      )}
      {hasLanded && landed && company && (
        <ActionDialog name="landed-cost" title="Landed cost" wide>
          <LandedCostPanel billId={bill.id} landed={landed} base={company.base_currency} />
        </ActionDialog>
      )}
      {applies && (
        <ActionDialog name="apply" title="Apply credit" intro={<>Credit left: <span className="num">{formatAmount(bill.amount_due)}</span></>}>
          <ApplyCredit creditNoteId={bill.id} left={bill.amount_due} invoices={openBills.open} bills available={canApply} currency={bill.currency} elsewhere={openBills.elsewhere} />
        </ActionDialog>
      )}
      {canRefund && (
        <ActionDialog name="refund" title={refundDraft ? "Record the supplier's refund (draft)" : "Record the supplier's refund"} startOpen={Boolean(refundDraft)}>
          <RefundPanel key={refundDraft?.id ?? "new"} side="supplier" contactId={bill.contact.id} currency={bill.currency} left={bill.amount_due} creditId={bill.id} accounts={moneyAccounts} draft={refundDraft} paymentMethods={paymentMethods} />
        </ActionDialog>
      )}
      <BarSpace />
    </InvoiceWorkflow>
  );
}
