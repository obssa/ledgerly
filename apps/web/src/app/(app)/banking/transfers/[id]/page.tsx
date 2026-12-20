import { notFound } from "next/navigation";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { StampLine } from "@/components/RecordStamp";
import { TransactionJournal } from "@/components/TransactionJournal";
import { ConfirmLink } from "@/components/ConfirmEdit";
import { Card, Pill } from "@/components/ui";
import { getDocumentJournal, getRecordHistory, getTransfer } from "@/lib/data";
import { menu, menus } from "@/lib/documentActions";
import { formatAmount } from "@/lib/format";
import { ActionDialog, OpenAction } from "@/components/document/ActionDialog";
import { BarSpace, DocumentHeader } from "@/components/document/DocumentHeader";
import { DocumentColumns, DocumentRail, DocumentSummary } from "@/components/document/DocumentRail";
import { ASK_ADMIN, FixOptions } from "@/components/document/FixOptions";
import { PageActions } from "@/components/document/PageActions";
import { ReasonForm } from "@/components/document/ReasonForm";
import { activityTab, railTabs } from "@/components/document/tabs";
import { voidTransfer } from "../../actions";

export const metadata = { title: "Transfer" };

const account = (a: { code: string | null; name: string | null }) => `${a.code ?? ""} ${a.name ?? ""}`.trim() || "—";

/**
 * One transfer between the company's own accounts (148): where the money left and arrived, what was sent and received,
 * the rate, the fee, what it put in the books, and beside it the amount and its activity. A posted one is edited in
 * place with a reason (it keeps its number), or voided, from More. An earlier version or a voided transfer is shown as
 * it was, marked.
 */
export default async function TransferPage({ params, searchParams }: PageProps<"/banking/transfers/[id]">) {
  const [{ id }, { corrected, made }] = await Promise.all([params, searchParams]);
  const [t, history] = await Promise.all([getTransfer(id), getRecordHistory("transfer", id)]);
  if (!t) notFound();
  const journals = await Promise.all(t.entries.map((e) => getDocumentJournal(e.id)));
  const across = t.currency !== t.received_currency;
  const base = t.base_currency;
  // The rate is the company's currency per unit of the foreign one: of the sending account's when that is foreign.
  const rated = t.currency !== base ? t.currency : t.received_currency;
  const posted = t.status === "posted";
  const canCorrect = posted && t.can.correct;
  const canVoid = posted && t.can.void;
  const edit = `/banking/transfers/${encodeURIComponent(t.id)}/edit`;

  const groups = menus(
    menu("More",
      { kind: "print", label: "Print", title: `Transfer ${t.number}` },
      posted && { kind: "action", label: "Fix a mistake", name: "fix" },
      canVoid && { kind: "action", label: "Void", name: "void", danger: true }),
  );
  const rows = [
    ...(across ? [{ label: `Received in ${t.received_currency}`, amount: t.amount_received }] : []),
    ...(t.fee !== "0.00" ? [{ label: "Fee", amount: t.fee }] : []),
  ];

  return (
    <PageActions actions={{ void: voidTransfer }}>
      <DocumentHeader
        crumbs={<>Transfer</>}
        title={<>Transfer <span className="num">{t.number}</span>{t.version > 1 && <span className="ml-2 align-middle text-[15px] font-semibold text-muted">version {t.version}</span>}</>}
        status={t.status === "voided" ? <Pill tone="bad">Voided</Pill> : t.status === "replaced" ? <Pill tone="warn">Replaced by an edit</Pill> : <Pill tone="good">Posted</Pill>}
        edit={canCorrect ? { href: edit, label: "Edit", warnings: t.edit_warnings } : null}
        menus={groups}
      />
      <StampLine history={history} />
      {corrected === "1" && posted && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
          Changes saved. Activity shows what changed, and the version before.
        </p>
      )}
      {made === "1" && posted && t.version === 1 && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">Transferred and posted.</p>
      )}
      {t.status === "replaced" && (t.standing ?? t.replaced_by) && (
        <p className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
          This is transfer {t.number} as it was before an edit.{" "}
          <Link href={`/banking/transfers/${encodeURIComponent((t.standing ?? t.replaced_by)!.id)}`} className="underline">Open version {(t.standing ?? t.replaced_by)!.version}</Link>, as it stands.
        </p>
      )}
      {t.voided && (
        <p className="mb-4 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">
          Voided{t.voided.by ? ` by ${t.voided.by}` : ""}{t.voided.at && <> on <Dt v={t.voided.at} time /></>}{t.voided.reason ? `: ${t.voided.reason}` : ""}. Its entry is reversed.
        </p>
      )}

      <DocumentColumns rail={
        <DocumentRail tabs={railTabs(activityTab(t.id, history))} label="More about this transfer"
          summary={
            <DocumentSummary currency={t.currency}
              summary={{ open: { label: across ? "Amount sent" : "Amount", amount: t.amount }, rows, idle: t.status === "voided" ? "void" : null, total: t.amount }}
              facts={<>{account(t.from_account)} to {account(t.to_account)}</>} />
          } />
      }>
        <Card className="min-w-0" label="Transfer">
          <dl className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-4 text-sm">
            <div><dt className="text-[13px] text-muted">From</dt><dd className="font-semibold"><Link href={`/banking/${encodeURIComponent(t.from_account.id)}`} className="hover:underline">{account(t.from_account)}</Link></dd></div>
            <div><dt className="text-[13px] text-muted">To</dt><dd className="font-semibold"><Link href={`/banking/${encodeURIComponent(t.to_account.id)}`} className="hover:underline">{account(t.to_account)}</Link></dd></div>
            <div><dt className="text-[13px] text-muted">Date</dt><dd className="num"><Dt v={t.date} /></dd></div>
            <div><dt className="text-[13px] text-muted">{across ? "Amount sent" : "Amount"}</dt><dd className="num text-[18px] font-bold">{formatAmount(t.amount)} <span className="text-[13px] text-muted">{t.currency}</span></dd></div>
            {across && <div><dt className="text-[13px] text-muted">Amount received</dt><dd className="num text-[18px] font-bold">{formatAmount(t.amount_received)} <span className="text-[13px] text-muted">{t.received_currency}</span></dd></div>}
            {t.fx_rate && rated !== base && <div><dt className="text-[13px] text-muted">Exchange rate</dt><dd className="num">1 {rated} = {t.fx_rate} {base}</dd></div>}
            {t.fx_rate_to && <div><dt className="text-[13px] text-muted">Exchange rate</dt><dd className="num">1 {t.received_currency} = {t.fx_rate_to} {base}</dd></div>}
            {t.fee !== "0.00" && <div><dt className="text-[13px] text-muted">Fee</dt><dd className="num">{formatAmount(t.fee)} <span className="text-[13px] text-muted">{t.currency}</span></dd></div>}
            <div><dt className="text-[13px] text-muted">Journal</dt><dd className="num">
              {t.entries.length === 0 ? "—" : t.entries.map((e, i) => (
                <span key={e.id}>{i > 0 && ", "}<Link href={`/journal/${encodeURIComponent(e.id)}${t.status === "replaced" ? "?as_was=1" : ""}`} className="hover:underline">JE-{e.number}</Link></span>
              ))}
              {t.reversal_entries.map((e) => (
                <span key={e.id}>, reversed by <Link href={`/journal/${encodeURIComponent(e.id)}`} className="hover:underline">JE-{e.number}</Link></span>
              ))}
            </dd></div>
          </dl>
          {t.memo && <p className="mt-4 whitespace-pre-line text-sm"><span className="text-[13px] text-muted">Memo: </span>{t.memo}</p>}
          {t.edit_reason && <p className="mt-2 text-sm"><span className="text-[13px] text-muted">Reason for this version: </span>{t.edit_reason}</p>}
        </Card>
        {journals.map((found, i) => found && <TransactionJournal key={t.entries[i].id} found={found} />)}
      </DocumentColumns>

      {posted && (
        <ActionDialog name="fix" title="Fix a mistake" intro="The ways to put it right. Each of them keeps the history.">
          <FixOptions options={[
            canCorrect
              ? {
                title: "Edit this transfer", action: <ConfirmLink href={edit} warnings={t.edit_warnings} className="btn btn-primary">Edit</ConfirmLink>,
                text: "Change the date, the accounts, the amounts, the rate, the fee or the memo, say why, and save. The transfer keeps its number and shows the new figures; the version before stays in its Activity.",
              }
              : t.correct_blocked ? { title: "This transfer cannot be changed as it is", text: t.correct_blocked }
              : { title: "Edit this transfer", text: ASK_ADMIN("transfer") },
            canVoid && {
              title: "Void the whole transfer", action: <OpenAction name="void">Void</OpenAction>,
              text: "When the money never moved: void it with a reason. Its entry is reversed and it no longer counts in the books; its number is kept.",
            },
          ]} />
        </ActionDialog>
      )}
      <ActionDialog name="void" title="Void this transfer">
        {canVoid ? (
          <ReasonForm name="void" id={t.id} verb="void" warnings={t.edit_warnings} button="Void transfer" busy="Voiding…"
            intro="For a transfer that never happened. The entry is reversed and the number kept. To correct an amount, a date or an account, edit the transfer instead." />
        ) : <p className="text-sm text-muted">This transfer cannot be voided as it is.</p>}
      </ActionDialog>
      <BarSpace />
    </PageActions>
  );
}
