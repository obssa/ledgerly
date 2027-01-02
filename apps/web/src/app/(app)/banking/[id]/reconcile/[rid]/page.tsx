import { Dt } from "@/components/Dt";
import { typeLabel } from "@/lib/transactionColumns";
import { entryLabel } from "@/lib/journal";
import Link from "@/components/Link";
import { SourceLink } from "@/components/SourceLink";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import type { ReconciliationLine } from "@/lib/api";
import { getDateFormatter, getReconciliation } from "@/lib/data";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { RECONCILIATIONS, RECONCILIATION_CHANGES, changedSummary } from "@/lib/reconciliations";
import { ChangesTable } from "@/components/ReconciliationChanges";
import { ExportLink } from "../../../../reports/ReportsNav";
import { formatAmount } from "@/lib/format";
import { DiscardReconciliation, ReconcileWorkspace, UndoReconciliation } from "../../../ReconcileForms";

export const metadata = { title: "Reconciliation" };

function Lines({ lines, empty }: { lines: ReconciliationLine[]; empty: string }) {
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead><tr><th scope="col">Date</th><th scope="col">Type</th><th scope="col">No.</th><th scope="col">What</th><th scope="col">Who</th><th scope="col" className="!text-right">Amount</th></tr></thead>
        <tbody>
          {lines.length === 0 && <tr><td colSpan={6} className="text-muted">{empty}</td></tr>}
          {lines.map((l, i) => (
            <tr key={`${l.entry}-${i}`}>
              <td className="num"><Dt v={l.date} /></td><td className="whitespace-nowrap" title={`Journal ${entryLabel({ number: l.entry, display_number: l.number })}`}>{l.number ? typeLabel(l.type ?? l.source_type) : <SourceLink source={l.source} entryId={l.entry_id}>{typeLabel(l.type ?? l.source_type)}</SourceLink>}</td>
              <td className="num whitespace-nowrap"><SourceLink source={l.source} entryId={l.entry_id}>{l.number ?? ""}</SourceLink></td><td>{l.memo ?? l.source_type}</td><td>{l.contact ?? "—"}</td>
              <td className="num text-right">{formatAmount(l.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** One reconciliation: the workspace while in progress, the saved report once finished (and how to undo it). */
export default async function ReconciliationPage({ params, searchParams }: PageProps<"/banking/[id]/reconcile/[rid]">) {
  const { id, rid } = await params;
  const { done } = await searchParams;
  const r = await getReconciliation(rid);
  if (!r || r.account.id !== id) notFound();
  const back = `/banking/${encodeURIComponent(id)}/reconcile`;
  const { date: fmtDate } = await getDateFormatter();

  return (
    <>
      <PageTitle amountsIn={r.account.currency}
        crumbs={<><Link href={back} className="hover:underline">
          <span className="num">{r.account.code}</span> {r.account.name}: reconcile</Link></>}
        title={<>Statement to <span className="num"><Dt v={r.statement_date} /></span> {r.status === "completed" ? <Pill tone="good">Reconciled</Pill> : r.status === "undone" ? <Pill>Undone</Pill> : <Pill tone="warn">In progress</Pill>}</>}
        actions={<>
          {/* A finished reconciliation is a report: print it or download it (each recorded in the audit log). */}
          {r.status !== "draft" && <ExportLink report="reconciliation" params={{ reconciliation_id: r.id, account_id: id, as_of: r.statement_date }} />}
          <Link href={RECONCILIATIONS} className="btn print:hidden">All reconciliation reports</Link>
        </>}
      />
      {r.status === "draft" ? (
        <>
          <Card className="!p-4" label="Workspace"><ReconcileWorkspace r={r} /></Card>
          {r.can.reconcile && <Card className="mt-4 max-w-[900px]" label="Discard"><h2 className="mb-2 text-[15px] font-bold">Discard this reconciliation</h2><DiscardReconciliation id={r.id} accountId={id} /></Card>}
        </>
      ) : (
        <>
          {/* Just finished or undone: the form that did it is no longer on the page, so the page says so. */}
          {done === "finished" && r.status === "completed" && (
            <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
              Reconciled to {fmtDate(r.statement_date)}. The account is locked through that date.
            </p>
          )}
          {done === "undone" && r.status === "undone" && (
            <p role="status" className="mb-4 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good print:hidden">
              Undone. Its entries can be ticked again and the period is open.
            </p>
          )}
          {/* 150: changed after it was completed. The saved figures stay as they were; the changes are listed with them. */}
          {r.changed && (
            <p role="note" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
              Changed after it was completed: {changedSummary(r.changed, formatAmount)}. The figures below are as it was completed; the changes are listed under them.
            </p>
          )}
          <Card className="mb-4" label="Report">
            <ReportHeader title="Reconciliation report" period={`Statement to ${fmtDate(r.statement_date)}`}
              filters={[`${r.account.code} ${r.account.name} (${r.account.currency})`]} />
            <dl className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3 text-[14px]">
              <div><dt className="text-muted">Opening balance</dt><dd className="num font-semibold">{formatAmount(r.opening ?? r.opening_balance)}</dd></div>
              <div><dt className="text-muted">Cleared in</dt><dd className="num font-semibold">{formatAmount(r.cleared_in ?? "0.00")}</dd></div>
              <div><dt className="text-muted">Cleared out</dt><dd className="num font-semibold">{formatAmount(r.cleared_out ?? "0.00")}</dd></div>
              <div><dt className="text-muted">Statement ending balance</dt><dd className="num font-semibold">{formatAmount(r.ending ?? r.ending_balance)}</dd></div>
              <div><dt className="text-muted">Not yet on the statement</dt><dd className="num font-semibold">{formatAmount(r.outstanding_total ?? "0.00")}</dd></div>
              <div><dt className="text-muted">Balance in the books</dt><dd className="num font-semibold">{formatAmount(r.book_balance ?? "0.00")}</dd></div>
              <div><dt className="text-muted">Completed by</dt><dd className="font-semibold">{r.completed_by ?? "—"}</dd></div>
              <div><dt className="text-muted">Completed on</dt><dd className="num font-semibold"><Dt v={r.completed_at} time /></dd></div>
            </dl>
            {r.status === "undone" && <p className="mt-3 text-[13px] text-muted">Undone{r.undone_at ? <> on <Dt v={r.undone_at} /></> : ""}: {r.undo_reason}</p>}
          </Card>
          <Card className="mb-4 !p-2" label="Cleared"><h2 className="px-3 pt-2 text-[15px] font-bold">Cleared ({r.cleared?.length ?? 0})</h2><Lines lines={r.cleared ?? []} empty="Nothing cleared." /></Card>
          <Card className="mb-4 !p-2" label="Outstanding"><h2 className="px-3 pt-2 text-[15px] font-bold">In the books, not yet on the statement ({r.outstanding?.length ?? 0})</h2><Lines lines={r.outstanding ?? []} empty="Nothing outstanding." /></Card>
          {r.changes && r.changes.length > 0 && (
            <Card className="mb-4 !p-2" label="Changes after reconciliation">
              <h2 className="px-3 pt-2 text-[15px] font-bold">Changes after it was completed ({r.changes.length})</h2>
              <p className="px-3 pb-1 text-[13px] text-muted">
                Transactions edited, voided or reversed after this reconciliation was completed, each confirmed by the person who changed it.
                <strong className="font-semibold"> Still reconciled</strong>: the bank side is unchanged and the reconciliation agrees as before.
                <strong className="font-semibold"> Came off</strong>: it is no longer ticked here; tick it in the next reconciliation if the statement shows it.
                {" "}<Link href={RECONCILIATION_CHANGES} className="font-semibold text-brand hover:underline print:hidden">All changes to reconciled transactions</Link>
              </p>
              <ChangesTable changes={r.changes} />
              <p className="px-3 py-2 text-right text-[13px]">Net difference <span className="num font-semibold">{formatAmount(r.changed?.difference ?? "0.00")}</span></p>
            </Card>
          )}
          {r.status === "completed" && r.can.reconcile && (
            <Card className="max-w-[900px] print:hidden" label="Undo">
              <h2 className="mb-1 text-[15px] font-bold">Undo this reconciliation</h2>
              <p className="mb-3 text-[13px] text-muted">Only the latest reconciliation can be undone. Its entries can then be ticked again and the period opens; the reason is kept in the audit log.</p>
              <UndoReconciliation id={r.id} />
            </Card>
          )}
          <ReportFooter basis={null} currency={r.account.currency} />
        </>
      )}
    </>
  );
}
