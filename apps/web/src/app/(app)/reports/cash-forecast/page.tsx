import { Dt } from "@/components/Dt";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { Card, PageTitle, Pill, Segmented } from "@/components/ui";
import { getCashForecast, getDateFormatter } from "@/lib/data";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainCashForecast } from "@/lib/assist/narrative/operations";
import { formatAmount } from "@/lib/format";
import { ExportLink } from "../ReportsNav";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Cash forecast" };

const SPANS = [4, 8, 13, 26] as const;

type Week = NonNullable<Awaited<ReturnType<typeof getCashForecast>>>["data"][number];
const IN_COLUMNS = ["From customers", "Cheques in", "Recurring", "Sales orders"] as const;
const OUT_COLUMNS = ["To suppliers", "Cheques out", "Recurring", "Purchase orders", "Scheduled payments"] as const;
/** A week's money coming in and going out, in the order of the columns above. */
const moneyIn = (w: Week): string[] => [w.receivables, w.cheques_in, w.recurring_in ?? "0", w.orders_in ?? "0"];
const moneyOut = (w: Week): string[] => [w.payables, w.cheques_out, w.recurring_out ?? "0", w.orders_out ?? "0", w.scheduled_out ?? "0"];

/**
 * Module 5: the cash forecast, week by week from today: what the bank, cash and wallet accounts hold, what customers
 * owe and what is owed to suppliers by due date (overdue in the first week), the post-dated cheques held, and what the
 * recurring journals and invoices will move on their dates, what confirmed orders will bring in or pay out, and the
 * supplier payments scheduled, on their planned day.
 */
export default async function CashForecastPage({ searchParams }: PageProps<"/reports/cash-forecast">) {
  const { date: fmtDate } = await getDateFormatter();
  const { weeks } = await searchParams;
  const span = typeof weeks === "string" && (SPANS as readonly number[]).includes(Number(weeks)) ? Number(weeks) : 13;
  const f = await getCashForecast(span);

  return (
    <>
      <PageTitle title="Cash forecast" actions={<ExportLink nav="/reports/cash-forecast" report="cash-forecast" params={{ weeks: String(span) }} />} />
      <ReportBar><Segmented label="Weeks" size="sm" className="!mb-0" items={SPANS.map((w) => ({ key: String(w), href: `/reports/cash-forecast?weeks=${w}`, label: `${w} weeks`, active: span === w }))} /></ReportBar>
      <div className="flex flex-wrap items-start gap-4">
        {!f ? <p className="text-[14px] text-muted">Not available in the demo or for your role.</p> : (
          <Card className="min-w-0 flex-[4_1_560px]" label="Cash forecast">
            <ReportHeader title="Cash forecast" period={`The next ${span} weeks, from ${fmtDate(f.as_of)}`} />
            <ExplainReport explanation={explainCashForecast({ forecast: f })} />
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] text-muted">From <Dt v={f.as_of} /> · cash held now <span className="num font-semibold">{formatAmount(f.opening)}</span></div>
              {f.goes_below_zero && f.lowest
                ? <Pill tone="bad">Below zero from the week of <Dt v={f.lowest.from} /></Pill>
                : <Pill tone="good">Stays above zero</Pill>}
            </div>
            {(Number(f.overdue.receivables) > 0 || Number(f.overdue.payables) > 0) && (
              <p className="mb-3 text-[13px] text-muted">
                Overdue, counted in the first week: <span className="num">{formatAmount(f.overdue.receivables)}</span> from customers,{" "}
                <span className="num">{formatAmount(f.overdue.payables)}</span> to suppliers.
              </p>
            )}
            {/* Twelve columns do not fit a laptop screen: the weeks in a summary, then where the money comes from and
                where it goes, each in a table that fits. */}
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr><th scope="col">Week</th><th scope="col" className="!text-right">Money in</th><th scope="col" className="!text-right">Money out</th>
                    <th scope="col" className="!text-right">Net</th><th scope="col" className="!text-right">Cash at the end</th></tr>
                </thead>
                <tbody>
                  {f.data.map((w) => (
                    <tr key={w.week}>
                      <td className="num"><Dt v={w.from} /> – <Dt v={w.to} /></td>
                      <td className="num text-right">{formatAmount(w.in)}</td>
                      <td className="num text-right">{formatAmount(w.out)}</td>
                      <td className={`num text-right ${Number(w.net) < 0 ? "text-bad" : ""}`}>{formatAmount(w.net)}</td>
                      <td className={`num text-right font-semibold ${Number(w.closing) < 0 ? "text-bad" : ""}`}>{formatAmount(w.closing)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {([["Money in, by week", IN_COLUMNS, moneyIn, "in"], ["Money out, by week", OUT_COLUMNS, moneyOut, "out"]] as const).map(([title, columns, of, total]) => (
              <section key={title} aria-label={title} className="mt-6">
                <h2 className="mb-2 text-[15px] font-bold">{title}</h2>
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead>
                      <tr><th scope="col">Week</th>{columns.map((c) => <th key={c} scope="col" className="!text-right">{c}</th>)}<th scope="col" className="!text-right">Total</th></tr>
                    </thead>
                    <tbody>
                      {f.data.map((w) => (
                        <tr key={w.week}>
                          <td className="num"><Dt v={w.from} /> – <Dt v={w.to} /></td>
                          {of(w).map((v, i) => <td key={columns[i]} className="num text-right">{formatAmount(v)}</td>)}
                          <td className="num text-right font-semibold">{formatAmount(w[total])}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
            <p className="mt-3 text-[13px] text-muted">Read from the books as they stand: posted invoices and bills still owed, by due date, post-dated cheques held, and active recurring entries: a recurring journal&rsquo;s bank and cash lines on each date, a recurring invoice&rsquo;s total by the customer&rsquo;s terms after each date; and confirmed sales and purchase orders, for what is not yet on a posted invoice or bill, by the date wanted plus the contact&rsquo;s terms. A bill with a supplier payment scheduled goes out on the planned day instead of its due date. Drafts are not counted.</p>
            <ReportFooter basis={null} />
          </Card>
        )}
      </div>
    </>
  );
}
