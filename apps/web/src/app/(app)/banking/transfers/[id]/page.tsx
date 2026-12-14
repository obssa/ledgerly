import { notFound } from "next/navigation";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { RecordHistory, RecordStamp } from "@/components/RecordStamp";
import { TransactionJournal } from "@/components/TransactionJournal";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getDocumentJournal, getTransfer } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { FixTransfer, VoidTransfer } from "./TransferCards";
import { ConfirmLink } from "@/components/ConfirmEdit";

export const metadata = { title: "Transfer" };

const account = (a: { code: string | null; name: string | null }) => `${a.code ?? ""} ${a.name ?? ""}`.trim() || "—";

/**
 * One transfer between the company's own accounts (148): where the money left and arrived, what was sent and received,
 * the rate, the fee, what it put in the books, and its history. A posted one offers Edit (in place, with a reason: it
 * keeps its number) and Void. An earlier version or a voided transfer is shown as it was, marked.
 */
export default async function TransferPage({ params, searchParams }: PageProps<"/banking/transfers/[id]">) {
  const [{ id }, { corrected, made }] = await Promise.all([params, searchParams]);
  const t = await getTransfer(id);
  if (!t) notFound();
  const journals = await Promise.all(t.entries.map((e) => getDocumentJournal(e.id)));
  const across = t.currency !== t.received_currency;
  const base = t.base_currency;
  // The rate is the company's currency per unit of the foreign one: of the sending account's when that is foreign.
  const rated = t.currency !== base ? t.currency : t.received_currency;
  const posted = t.status === "posted";

  return (
    <>
      <PageTitle
        crumbs={[<Link key="l" href="/banking/transfers" className="hover:underline">Transfers</Link>]}
        title={<>Transfer <span className="num">{t.number}</span>{t.version > 1 && <span className="ml-2 align-middle text-[15px] font-semibold text-muted">version {t.version}</span>}{" "}
          {t.status === "voided" ? <Pill tone="bad">Voided</Pill> : t.status === "replaced" ? <Pill tone="warn">Replaced by an edit</Pill> : <Pill tone="good">Posted</Pill>}</>}
        actions={posted && t.can.correct ? <ConfirmLink href={`/banking/transfers/${encodeURIComponent(t.id)}/edit`} warnings={t.edit_warnings} className="btn">Edit</ConfirmLink> : undefined} />
      <RecordStamp kind="transfer" id={id} />
      {corrected === "1" && posted && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">
          Changes saved. The history below shows what changed, and the version before.
        </p>
      )}
      {made === "1" && posted && t.version === 1 && (
        <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">Transferred and posted.</p>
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
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_560px]" label="Transfer">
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
        {posted && (
          <aside className="flex min-w-0 flex-[1_1_300px] flex-col gap-4">
            <FixTransfer id={t.id} canCorrect={t.can.correct} blocked={t.correct_blocked} canVoid={t.can.void} warnings={t.edit_warnings} />
            {t.can.void && <VoidTransfer id={t.id} warnings={t.edit_warnings} />}
          </aside>
        )}
      </div>
      {journals.map((found, i) => found && <div key={t.entries[i].id} className="mt-4 max-w-[1100px]"><TransactionJournal found={found} /></div>)}
      <RecordHistory kind="transfer" id={id} />
    </>
  );
}
