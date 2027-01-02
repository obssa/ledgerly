import type { BudgetPace as Pace, BudgetPaceFigures } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { Cur } from "@/components/CompanyCurrency";

/**
 * "At this pace the year ends at…" on Budget vs actuals (the assistant, step 9): the API's straight-line estimate of
 * where income, costs and net income end the budget's year if the rest of it is like the periods that have ended,
 * beside the year's budget. Marked as an estimate, and left out of the printed report. Every figure is the API's.
 */
export function BudgetPace({ pace }: { pace: Pace | null | undefined }) {
  if (!pace) return null;
  const rows: [string, BudgetPaceFigures][] = [["Income", pace.income], ["Costs", pace.costs], ["Net income", pace.net_income]];
  const periods = pace.done === 1 ? "the first period" : `the ${pace.done} periods`;
  const net = pace.net_income;
  const above = !net.over.startsWith("-") && net.over !== "0.00";

  return (
    <section aria-labelledby="budget-pace" className="mb-3 rounded-lg border border-line bg-brand-tint/40 p-3 print:hidden" data-assist="budget-pace">
      <h3 id="budget-pace" className="flex flex-wrap items-center gap-2 text-[14px] font-bold">
        At this pace the year ends at {formatAmount(net.year_end)} net income
        <span className="rounded-full bg-warn-tint px-2 py-0.5 text-[11px] font-semibold text-warn">Estimate</span>
      </h3>
      <p className="mt-1 text-[13px]">
        If the rest of the year is like {periods} to {pace.through}, net income ends the year {net.over === "0.00" ? "on budget" : `${formatAmount(net.over.replace(/^-/, ""))} ${above ? "above" : "below"} budget`} ({formatAmount(net.budget)}).
      </p>
      <div className="overflow-x-auto">
        <table className="tbl mt-2 text-[13px]">
          <thead>
            <tr>
              <th scope="col"><span className="sr-only">Figure</span></th>
              <th scope="col" className="!text-right">To {pace.through}</th>
              <th scope="col" className="!text-right">At this pace</th>
              <th scope="col" className="!text-right">Budget for the year<Cur /></th>
              <th scope="col" className="!text-right">Difference</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, f]) => (
              <tr key={label} className={label === "Net income" ? "font-semibold" : ""}>
                <th scope="row" className="text-left font-normal">{label}</th>
                <td className="num text-right">{formatAmount(f.so_far)}</td>
                <td className="num text-right">{formatAmount(f.year_end)}</td>
                <td className="num text-right text-muted">{formatAmount(f.budget)}</td>
                <td className="num text-right">{formatAmount(f.over)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-1 text-[12px] text-muted">A straight line from the periods that have ended: it does not know about seasons, one-off sales or costs still to come. For the whole budget{"\u2019"}s year, whatever periods the report shows.</p>
    </section>
  );
}
