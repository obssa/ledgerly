import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { SourceLink } from "@/components/SourceLink";
import { Pill } from "@/components/ui";
import type { ReconciliationChange, ReconciliationChangedMark } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { CHANGE_KIND, isoMoment, reconciliationHref } from "@/lib/reconciliations";
import { typeLabel } from "@/lib/transactionColumns";

/*
 * 150: what confirmed changes did to completed reconciliations, as the reconciliation pages and the report of changes
 * show it. Each transaction opens as it stands now; each reconciliation opens its report.
 */

/** The mark on a list row: "Changed", with the net difference under it. Nothing when it was not changed. */
export function ChangedMark({ changed }: { changed?: ReconciliationChangedMark | null }) {
  if (!changed) return null;
  return (
    <span className="mt-0.5 block">
      <Pill tone="warn">Changed</Pill>
      <span className="ml-1.5 text-[12px] text-muted">net <span className="num">{formatAmount(changed.difference)}</span></span>
    </span>
  );
}

/**
 * The changes as a table: when, the transaction, what it did to the reconciliation, what it was reconciled with and
 * what it is now, the difference, who and why. `across` adds the account and the reconciliation's statement date.
 */
export function ChangesTable({ changes, across = false, empty = "No changes." }: { changes: readonly ReconciliationChange[]; across?: boolean; empty?: string }) {
  const columns = across ? 11 : 9;
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Changed on</th>
            {across && <><th scope="col">Account</th><th scope="col">Reconciliation</th></>}
            <th scope="col">Transaction</th><th scope="col">Effect</th>
            <th scope="col" className="!text-right">Was</th><th scope="col" className="!text-right">Now</th><th scope="col" className="!text-right">Difference</th>
            <th scope="col">By</th><th scope="col">Why</th>
          </tr>
        </thead>
        <tbody>
          {changes.length === 0 && <tr><td colSpan={columns} className="text-muted">{empty}</td></tr>}
          {changes.map((c) => (
            <tr key={c.id}>
              <td className="num whitespace-nowrap"><Dt v={isoMoment(c.at)} time /></td>
              {across && (
                <>
                  <td><span className="num">{c.account.code}</span> {c.account.name} <span className="text-[12px] text-muted">{c.account.currency}</span></td>
                  <td className="num whitespace-nowrap">
                    <Link href={reconciliationHref(c.account.id, c.reconciliation.id)} className="text-brand hover:underline"><Dt v={c.reconciliation.statement_date} /></Link>
                  </td>
                </>
              )}
              <td>
                <SourceLink source={c.source} entryId={c.entry_id} className="font-semibold text-brand hover:underline">
                  {typeLabel(c.source?.type ?? "manual")}{c.number ? ` ${c.number}` : ""}
                </SourceLink>
                {c.memo && <div className="max-w-[260px] text-[12px] text-muted [overflow-wrap:anywhere]">{c.memo}</div>}
              </td>
              <td><Pill tone={c.kind === "released" ? "warn" : "good"}>{CHANGE_KIND[c.kind]}</Pill></td>
              <td className="num whitespace-nowrap text-right">{formatAmount(c.old.amount)}<div className="text-[12px] text-muted"><Dt v={c.old.date} /></div></td>
              <td className="num whitespace-nowrap text-right">
                {c.new ? <>{formatAmount(c.new.amount)}<div className="text-[12px] text-muted"><Dt v={c.new.date} /></div></> : <span className="text-muted">Voided or reversed</span>}
              </td>
              <td className={`num text-right font-semibold ${c.difference === "0.00" ? "" : "text-bad"}`}>{formatAmount(c.difference)}</td>
              <td>{c.by ?? "—"}</td>
              <td className="max-w-[280px] text-[13px] [overflow-wrap:anywhere]">{c.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
