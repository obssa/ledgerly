import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { AccountTabs } from "../AccountTabs";
import { notFound } from "next/navigation";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getReconciliations, getCompanyToday } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { StartReconciliation } from "../../ReconcileForms";
import { RECONCILIATIONS, RECONCILIATION_CHANGES, reconciliationChangesHref } from "@/lib/reconciliations";
import { ChangedMark, ChangesTable } from "@/components/ReconciliationChanges";
import { Cur } from "@/components/CompanyCurrency";

export const metadata = { title: "Reconcile" };

const STATUS = { draft: ["In progress", "warn"], completed: ["Reconciled", "good"], undone: ["Undone", "neutral"] } as const;

/** Module 5: a money account's reconciliations, and the start of the next one. */
export default async function ReconcilePage({ params }: PageProps<"/banking/[id]/reconcile">) {
  const { id } = await params;
  const list = await getReconciliations(id);
  if (!list) notFound();
  const account = list.account;
  const href = (rid: string) => `/banking/${encodeURIComponent(id)}/reconcile/${encodeURIComponent(rid)}`;
  const today = await getCompanyToday();

  return (
    <>
      <PageTitle
        crumbs={[<Link key="up" href={`/banking/${encodeURIComponent(id)}`} className="hover:underline">
          <span className="num">{account.code}</span> {account.name}</Link>, "Reconcile"]}
        title="Reconcile"
        actions={<><Link href={RECONCILIATIONS} className="btn">All reconciliation reports</Link><Link href={RECONCILIATION_CHANGES} className="btn">Changes to reconciled transactions</Link></>}
      />
      <AccountTabs id={id} current="reconcile" kind={account.kind} />
      <p className="mb-4 text-[14px] text-muted">
        {list.reconciled_through ? <>Reconciled through <span className="num font-semibold text-ink"><Dt v={list.reconciled_through} /></span>; entries on or before that date are locked.</> : "Not reconciled yet."}
      </p>
      {/* 150: transactions changed after a completed reconciliation that came off it and are not ticked again. */}
      {list.came_off && list.came_off.length > 0 && (
        <Card className="mb-4 !p-2" label="Came off a reconciliation">
          <h2 className="px-3 pt-2 text-[15px] font-bold">Changed after a reconciliation ({list.came_off.length})</h2>
          <p className="px-3 pb-1 text-[13px] text-muted">
            These came off a completed reconciliation when they were edited, voided or reversed. The next reconciliation starts from the last statement&apos;s
            ending balance: tick them there if that statement shows them, or undo the last reconciliation and reconcile it again.
            {" "}<Link href={reconciliationChangesHref({ account_id: id })} className="font-semibold text-brand hover:underline">All changes for this account</Link>
          </p>
          <ChangesTable changes={list.came_off} />
        </Card>
      )}
      {list.draft_id ? (
        <Card className="mb-4" label="In progress">
          <p className="text-[14px]">A reconciliation is in progress. <Link href={href(list.draft_id)} className="font-semibold text-brand hover:underline">Carry on with it</Link>.</p>
        </Card>
      ) : list.can.reconcile && (
        <Card className="mb-4 max-w-[900px]" label="Start">
          <h2 className="mb-2 text-[15px] font-bold">Reconcile a statement</h2>
          <StartReconciliation accountId={id} currency={account.currency} opening={list.next_opening} today={today} />
        </Card>
      )}
      <Card className="!p-2" label="History">
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Statement ends</th><th scope="col">Status</th><th scope="col" className="!text-right">Opening<Cur code={account.currency} /></th><th scope="col" className="!text-right">Ending ({account.currency})</th><th scope="col">Note</th></tr></thead>
            <tbody>
              {list.data.length === 0 && <tr><td colSpan={5} className="text-muted">No reconciliations yet.</td></tr>}
              {list.data.map((r) => (
                <tr key={r.id}>
                  <td className="num font-semibold"><Link href={href(r.id)} className="hover:underline"><Dt v={r.statement_date} /></Link></td>
                  <td><Pill tone={STATUS[r.status][1]}>{STATUS[r.status][0]}</Pill><ChangedMark changed={r.changed} /></td>
                  <td className="num text-right">{formatAmount(r.opening_balance)}</td>
                  <td className="num text-right">{formatAmount(r.ending_balance)}</td>
                  <td className="text-[13px] text-muted">{r.undo_reason ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </>
  );
}
