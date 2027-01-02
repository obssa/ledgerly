import Link from "@/components/Link";
import { Dt } from "@/components/Dt";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { Card, PageTitle } from "@/components/ui";
import { getRealizedGains, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { entryLabel, sourceHref, sourceWord } from "@/lib/journal";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { rangeLabel } from "@/lib/periods";
import { typeLabel } from "@/lib/transactionColumns";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Realized gains and losses" };

/**
 * The Realized Gains and Losses: every exchange difference booked when foreign money actually moved (a payment
 * at a rate other than its invoice's or bill's, a credit applied later, a refund, a write-off, a currency transfer), with
 * its transaction. A gain is positive; month-end revaluations are unrealized and left out. Filter (step 12): the lines of a
 * number, a type, words, or a gain or loss of a size; the total is theirs.
 */
export default async function RealizedGainsPage({ searchParams }: PageProps<"/reports/exchange-gains">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "this_fiscal_year_to_date");
  const pf = await readFilter("realized-gains", q);
  const r = await getRealizedGains({ from: period.from, to: period.to, ...pf.api });
  const what = (l: NonNullable<typeof r>["lines"][number]) =>
    l.source?.id ? sourceWord(l) : l.payment_id ? (l.direction === "in" ? "Payment received" : "Payment made") : l.document_type ? typeLabel(l.document_type) : typeLabel(l.source_type);
  const href = (l: NonNullable<typeof r>["lines"][number]) =>
    // The record behind the line (a refund opens as a refund, not as a payment), else the document it names, else its entry.
    sourceHref(l.source?.id ? l.source : l.document_id && l.document_type ? { type: l.document_type, id: l.document_id } : null, l.entry_id) ?? `/journal/${encodeURIComponent(l.entry_id)}`;

  return (
    <>
      <PageTitle title="Realized gains and losses" actions={<ExportLink nav="/reports/exchange-gains" report="realized-gains" params={{ ...exportPeriod(period.picked), ...pf.query }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={q} fields={filterFields("realized-gains")}>
          <FilterFields report="realized-gains" filters={pf.filters} choices={pf.choices} />
        </DateRangeFilter>
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/exchange-gains", periodQuery(period.picked), f)} clear={withFilters("/reports/exchange-gains", periodQuery(period.picked), {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, for your role, or for that period.</p> : (
          <Card className="!p-2 min-w-0 flex-[4_1_560px]" label="Realized gains and losses">
            <div className="px-3 pt-3"><ReportHeader title="Realized gains and losses" period={rangeLabel(period.picked, period.ctx)} filters={["A gain is positive, a loss negative", ...pf.labels]} /></div>
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Date</th><th scope="col">Transaction type</th><th scope="col">No.</th><th scope="col">Name</th><th scope="col">Currency</th>
                  <th scope="col" className="!text-right">Foreign amount</th><th scope="col" className="!text-right">Exchange rate</th><th scope="col" className="!text-right">Gain or loss ({r.currency})</th></tr></thead>
                <tbody>
                  {r.lines.length === 0 && <tr><td colSpan={8} className="text-muted">{pf.chips.length ? "Nothing in the period matches the filter." : "No exchange gain or loss booked in the period."}</td></tr>}
                  {r.lines.map((l, i) => (
                    <tr key={`${l.entry_id}-${i}`}>
                      <td className="num"><Dt v={l.date} /></td>
                      <td>{what(l)}</td>
                      <td className="num"><Link href={href(l)} className="hover:underline">{l.document_number ?? l.reference ?? entryLabel({ number: l.entry })}</Link></td>
                      <td>{l.name ?? "—"}</td>
                      <td>{l.currency ?? "—"}</td>
                      <td className="num text-right">{l.foreign_amount ? formatAmount(l.foreign_amount) : "—"}</td>
                      <td className="num text-right text-muted">{l.exchange_rate ?? "—"}</td>
                      <td className={`num text-right font-semibold ${l.gain.startsWith("-") ? "text-bad" : ""}`}>{formatAmount(l.gain)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={7}>Total realized {r.total.startsWith("-") ? "loss" : "gain"}</td><td className="num text-right">{formatAmount(r.total)}</td></tr></tfoot>
              </table>
            </div>
            <p className="px-3 pb-2 text-[13px] text-muted">Booked to the exchange gains and losses account when the money moved. What open foreign balances would gain or lose at today&apos;s rate is in <Link href="/reports/exchange-gains/unrealized" className="font-semibold text-brand hover:underline">Unrealized gains and losses</Link>.</p>
            <ReportFooter basis={null} currency={r.currency} />
          </Card>
        )}
      </div>
    </>
  );
}
