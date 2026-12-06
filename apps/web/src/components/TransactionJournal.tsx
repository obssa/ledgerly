import Link from "@/components/Link";
import { Card } from "@/components/ui";
import type { JournalDetail } from "@/lib/api";
import { formatAmount, formatMoney } from "@/lib/format";
import { entryLabel } from "@/lib/journal";
import { foreignSide } from "@/lib/ledgerColumns";

const money = (v: string) => (v === "" ? "" : formatAmount(v));

/**
 * The Transaction journal (More → Transaction journal): what a posted document put in the books, line by
 * line, in the company's currency and, for a foreign-currency document, its foreign debit and foreign credit with
 * the rate it was booked at. Shown only to those who may see the books; nothing in the demo.
 */
export function TransactionJournal({ found }: { found: { entry: JournalDetail; baseCurrency: string } | null }) {
  if (!found) return null;
  const { entry: e, baseCurrency } = found;
  const foreign = e.currency !== baseCurrency;
  return (
    <Card className="!p-2" label="Transaction journal">
      <div className="flex flex-wrap items-baseline justify-between gap-2 px-3 pb-1 pt-2">
        <h2 className="text-[15px] font-bold">Transaction journal</h2>
        <Link href={`/journal/${encodeURIComponent(e.id)}`} className="text-[13px] font-semibold text-primary hover:underline">Journal <span className="num">{entryLabel(e)}</span></Link>
      </div>
      {foreign && <p className="px-3 pb-2 text-[13px] text-muted">Booked at <span className="num">1 {e.currency} = {e.fx_rate} {baseCurrency}</span>.</p>}
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th scope="col">Account</th>
              <th scope="col" className="!text-right">Debit ({baseCurrency})</th>
              <th scope="col" className="!text-right">Credit ({baseCurrency})</th>
              {foreign && <th scope="col" className="!text-right">Foreign debit ({e.currency})</th>}
              {foreign && <th scope="col" className="!text-right">Foreign credit ({e.currency})</th>}
            </tr>
          </thead>
          <tbody>
            {e.lines.map((l) => (
              <tr key={l.line_no}>
                <td><Link href={`/accounts/${encodeURIComponent(l.account_id)}`} className="hover:underline"><span className="num">{l.code}</span> {l.account}</Link>
                  {l.description && <span className="block text-[12px] text-muted">{l.description}</span>}</td>
                <td className="num text-right">{l.debit === "0.00" ? "" : formatAmount(l.debit)}</td>
                <td className="num text-right">{l.credit === "0.00" ? "" : formatAmount(l.credit)}</td>
                {foreign && <td className="num text-right">{money(foreignSide(l.amount_txn, "debit"))}</td>}
                {foreign && <td className="num text-right">{money(foreignSide(l.amount_txn, "credit"))}</td>}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td>Total</td>
              <td className="num text-right">{formatMoney(e.total, baseCurrency)}</td>
              <td className="num text-right">{formatMoney(e.total, baseCurrency)}</td>
              {foreign && <td colSpan={2} />}
            </tr>
          </tfoot>
        </table>
      </div>
    </Card>
  );
}
