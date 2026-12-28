import Link from "@/components/Link";
import { Pill } from "@/components/ui";
import { ledgerAgreement } from "@/lib/ageing";
import { formatAmount } from "@/lib/format";

/**
 * 169: one line at the foot of the aged reports and of the customer and supplier lists. It sets what they add up to
 * against the control account in the trial balance at the date: "Trade receivables in the ledger 1,234,500.00. This
 * report 1,234,500.00. No difference." A difference, or ledger movement no open item explains, links to the payables
 * and receivables check, which names the customer or supplier and the lines.
 */
export function LedgerAgreement({ side, ledger, shown, what, asOf, other }: {
  side: "receivable" | "payable"; ledger: string; shown: string; what: "report" | "list"; asOf: string; other?: string | null;
}) {
  const a = ledgerAgreement(side, ledger, shown, what, other);
  const check = `/reports/payables-receivables-check?as_of=${encodeURIComponent(asOf)}`;
  const attention = a.differs || a.unexplained !== null;
  return (
    <p className={`mx-3 my-2 text-[13px] ${attention ? "" : "text-muted"}`} data-ledger-agreement={a.differs ? "differs" : "agrees"}>
      <Pill tone={attention ? "warn" : "good"}>{a.differs ? "Differs" : "Agrees"}</Pill>{" "}
      {a.sentence}
      {a.differs && <> The <Link href={check} className="underline">payables and receivables check</Link> shows where it comes from.</>}
      {!a.differs && a.unexplained !== null && (
        <> Of it, {formatAmount(a.unexplained)} is on the account beyond the open items: the{" "}
          <Link href={check} className="underline">payables and receivables check</Link> shows why.</>
      )}
    </p>
  );
}
