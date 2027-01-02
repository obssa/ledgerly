import Link from "@/components/Link";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { Card, PageTitle } from "@/components/ui";
import type { BudgetCell, BudgetVsActuals } from "@/lib/api";
import { getBudgetVsActuals, getDimensions } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { ExportLink, ReportsNav } from "../ReportsNav";
import { DrillAmount } from "@/components/DrillAmount";
import { budgetActualHref } from "@/lib/reportDrills";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainBudget } from "@/lib/assist/narrative/operations";
import { BudgetPace } from "@/components/assist/BudgetPace";
import { FilterChips, FilterFields, readFilter, type PageFilter } from "@/components/ReportFilters";
import { withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Budget vs actuals" };

const pick = (v: string | string[] | undefined, re: RegExp) => (typeof v === "string" && re.test(v) ? v : undefined);
const UUID = /^[0-9a-f-]{36}$/i;
const PERIOD = /^(?:[1-9]|1[0-2])$/;
const FIGURES = ["Actual", "Budget", "Over budget", "% of budget"] as const;
/** "Plan (2026/27)", or the name alone when it says the year already. */
const named = (b: { name: string; year: string }) => (b.name.includes(b.year) ? b.name : `${b.name} (${b.year})`);
const KIND_WORDS: Record<string, [string, string]> = { location: ["Location", "locations"], class: ["Class", "classes"], project: ["Project", "projects"] };

function Cells({ c, strong = false, href }: { c: BudgetCell; strong?: boolean; /** The lines behind the actual. */ href?: string | null }) {
  return (
    <>
      <td className={`num text-right ${strong ? "font-semibold" : ""}`}><DrillAmount value={c.actual} href={href} /></td>
      <td className="num text-right text-muted">{formatAmount(c.budget)}</td>
      <td className="num text-right">{formatAmount(c.over)}</td>
      <td className="num text-right">{c.pct === null ? "—" : `${c.pct}%`}</td>
    </>
  );
}

/**
 * Budget vs Actuals (119): for a budget, each income and expense account's actual figure from the ledger
 * beside its budget, the amount over budget and the actual as a percentage of budget, in total or period by period;
 * for all of a subdivided budget or one location, class or project. Accrual basis, as the profit and loss. Filter (step
 * 12): some accounts (with their sub-accounts), a tag.
 */
export default async function BudgetVsActualsPage({ searchParams }: PageProps<"/reports/budget-vs-actuals">) {
  const q = await searchParams;
  const query = {
    budget_id: pick(q.budget_id, UUID), from_period: pick(q.from_period, PERIOD), to_period: pick(q.to_period, PERIOD),
    dimension_id: pick(q.dimension_id, UUID), months: q.months === "1" ? "1" : undefined,
  };
  const clean = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined)) as Record<string, string>;
  const pf = await readFilter("budget-vs-actuals", q);
  const [r, dimensions] = await Promise.all([getBudgetVsActuals({ ...clean, ...pf.api }), getDimensions().catch(() => [])]);
  const b = r?.budget ?? null;
  const words = b ? KIND_WORDS[b.subdivide] : undefined;
  const choices = b && words ? dimensions.filter((d) => d.kind === b.subdivide) : [];

  return (
    <>
      <PageTitle title="Budget vs actuals"
        actions={<>
          <Link href="/budgets" className="btn">Budgets</Link>
          {!b && <ReportsNav current="/reports/budget-vs-actuals" />}
          {b && <ExportLink nav="/reports/budget-vs-actuals" report="budget-vs-actuals" params={{ budget_id: b.id, from_period: String(r?.from_period ?? 1), to_period: String(r?.to_period ?? 12), dimension_id: r?.dimension?.id, months: r?.months ? "1" : undefined, ...pf.query }} />}
        </>} />
      {r && b && r.periods && (
        <ReportBar>
          <form method="get" data-period-form="" aria-label="Report period">
            <BarPanel label="Budget" value={named(b)} assist="report-period">
              <div className={PANEL_ROW}>
                <div>
                  <label className="field-label" htmlFor="budget_id">Budget</label>
                  <select className="field" id="budget_id" name="budget_id" defaultValue={b.id}>
                    {r.budgets.map((x) => <option key={x.id} value={x.id}>{named(x)}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="from_period">From</label>
                  <select className="field" id="from_period" name="from_period" defaultValue={String(r.from_period ?? 1)}>
                    {r.periods.map((p) => <option key={p.number} value={p.number}>{p.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="field-label" htmlFor="to_period">To</label>
                  <select className="field" id="to_period" name="to_period" defaultValue={String(r.to_period ?? 12)}>
                    {r.periods.map((p) => <option key={p.number} value={p.number}>{p.label}</option>)}
                  </select>
                </div>
              </div>
            </BarPanel>
            <FilterFields report="budget-vs-actuals" filters={pf.filters} choices={pf.choices} />
            <BarPanel label="View" value={[r.dimension?.name, r.months ? "By month" : "In total"].filter(Boolean).join(", ")} assist="report-view">
              <div className={PANEL_ROW}>
                {words && choices.length > 0 && (
                  <div>
                    <label className="field-label" htmlFor="dimension_id">{words[0]}</label>
                    <select className="field" id="dimension_id" name="dimension_id" defaultValue={r.dimension?.id ?? ""}>
                      <option value="">All {words[1]}</option>
                      {choices.map((d) => <option key={d.id} value={d.id}>{d.code ? `${d.code} · ` : ""}{d.name}</option>)}
                    </select>
                  </div>
                )}
                <label className="flex items-center gap-2 pb-2 text-[13px]"><input type="checkbox" name="months" value="1" defaultChecked={r.months} /> By month</label>
              </div>
            </BarPanel>
          </form>
        </ReportBar>
      )}
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/budget-vs-actuals", clean, f)} clear={withFilters("/reports/budget-vs-actuals", clean, {})} />
      <div className="flex flex-wrap items-start gap-4">
        {!r ? <p className="text-[14px] text-muted">Not available in the demo, for your role, or for those choices.</p> : !b ? (
          <Card className="max-w-[760px]" label="No budget">
            <p className="text-[14px]">There is no budget yet. <Link href="/budgets" className="font-semibold text-primary hover:underline">Make a budget</Link> to set it beside what happened.</p>
          </Card>
        ) : <Report r={r} pf={pf} back={`/reports/budget-vs-actuals?${new URLSearchParams({ ...clean, ...pf.query })}`} />}
      </div>
    </>
  );
}

function Report({ r, back, pf }: { r: BudgetVsActuals; back: string; pf: PageFilter }) {
  const b = r.budget!;
  const periods = r.periods ?? [];
  const first = periods[(r.from_period ?? 1) - 1]?.label ?? "";
  const last = periods[(r.to_period ?? 12) - 1]?.label ?? "";
  const words = KIND_WORDS[b.subdivide];
  const cols = r.columns ?? [];
  const sections = [["Income", "income"], ["Cost of sales", "cost_of_sales"], ["Expenses", "expenses"]] as const;
  const totals = r.totals!;
  const all = r.sections!;
  // An actual opens the account's lines of its period (a month's, or the whole of the report's), for the report's dimension.
  const dimension = r.dimension && words ? { kind: b.subdivide, id: r.dimension.id } : null;
  const actual = (code: string, first: number, last: number) => budgetActualHref(code, periods, first, last, dimension, back, pf.filters.tag_id);
  const totalRow = (label: string, key: keyof typeof totals, strong = false) => (
    <tr className={strong ? "border-t-2 border-ink font-bold" : "font-semibold"}>
      <td className="sticky left-0 bg-surface">{label}</td>
      {totals[key].cells.map((c, i) => <Cells key={i} c={c} />)}
      <Cells c={totals[key].total} strong />
    </tr>
  );

  return (
    <Card className="!p-2 min-w-0 flex-[4_1_560px]" label="Budget vs actuals">
      <div className="px-3 pt-3">
        <ReportHeader title="Budget vs actuals" period={first === last ? first : `${first} – ${last}`}
          filters={[named(b), words ? (r.dimension ? `${words[0]}: ${r.dimension.name}` : `All ${words[1]}`) : null, ...pf.labels]} />
        <ExplainReport explanation={explainBudget({ report: r, href: (code) => actual(code, r.from_period ?? 1, r.to_period ?? 12) })} />
        <BudgetPace pace={r.pace} />
      </div>
      <div className="relative overflow-x-auto">
        <table className="tbl text-[13px]">
          <thead>
            {cols.length > 0 && (
              <tr>
                <th scope="col"><span className="sr-only">Account</span></th>
                {cols.map((c) => <th key={c.period} scope="colgroup" colSpan={4} className="!text-center">{c.label}</th>)}
                <th scope="colgroup" colSpan={4} className="!text-center">Total</th>
              </tr>
            )}
            <tr>
              <th scope="col" className="min-w-[220px]">Account</th>
              {[...cols.map((c) => String(c.period)), "total"].flatMap((k) => FIGURES.map((f) => <th key={`${k}-${f}`} scope="col" className="whitespace-nowrap !text-right">{f}</th>))}
            </tr>
          </thead>
          {sections.map(([label, key]) => (
            <tbody key={key}>
              {all[key].length > 0 && <tr><td colSpan={1 + 4 * (cols.length + 1)} className="pt-3 font-bold"><span className="sticky left-3">{label}</span></td></tr>}
              {all[key].map((a) => (
                <tr key={a.account_id}>
                  <td className="sticky left-0 bg-surface"><span className="num text-muted">{a.code}</span> {a.name}</td>
                  {a.cells.map((c, i) => <Cells key={i} c={c} href={cols[i] ? actual(a.code, cols[i].period, cols[i].period) : null} />)}
                  <Cells c={a.total} strong href={actual(a.code, r.from_period ?? 1, r.to_period ?? 12)} />
                </tr>
              ))}
              {all[key].length > 0 && totalRow(`Total ${label.toLowerCase()}`, key)}
              {key === "cost_of_sales" && all.cost_of_sales.length > 0 && totalRow("Gross profit", "gross_profit")}
            </tbody>
          ))}
          <tfoot>{totalRow("Net income", "net_income", true)}</tfoot>
        </table>
      </div>
      {all.income.length + all.cost_of_sales.length + all.expenses.length === 0 && (
        <p className="px-3 py-2 text-[14px] text-muted">Nothing budgeted or posted to income or expenses in this period.</p>
      )}
      <p className="px-3 pb-2 text-[13px] text-muted">Over budget is the actual less the budget: on income, above zero is more earned than planned; on expenses, more spent.</p>
      <ReportFooter basis="accrual" currency={r.currency} />
    </Card>
  );
}
