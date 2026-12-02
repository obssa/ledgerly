import Link from "@/components/Link";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { getBudget, getBudgetAccounts, getDimensions } from "@/lib/data";
import { BudgetGrid } from "../BudgetForms";

export const metadata = { title: "Budget" };

const KIND: Record<string, string> = { location: "location", class: "class", project: "project" };

/**
 * One budget's amounts, as QuickBooks' budget grid: every income and expense account by period of the fiscal year. A
 * budget subdivided by location, class or project is entered one of them at a time, chosen above the grid.
 */
export default async function BudgetPage({ params, searchParams }: PageProps<"/budgets/[id]">) {
  const { id } = await params;
  const q = await searchParams;
  const [budget, accounts, dimensions] = await Promise.all([getBudget(id), getBudgetAccounts(), getDimensions()]);
  if (!budget) notFound();
  const kind = KIND[budget.subdivide];
  const choices = kind ? dimensions.filter((d) => d.kind === budget.subdivide && (d.is_active || budget.lines.some((l) => l.dimension_id === d.id))) : [];
  const wanted = typeof q.dimension === "string" ? q.dimension : undefined;
  const dimension = kind ? choices.find((d) => d.id === wanted) ?? choices[0] ?? null : null;
  const used = new Set(budget.lines.map((l) => l.account_id));
  const shown = accounts.filter((a) => a.is_active || used.has(a.id));

  return (
    <>
      <PageTitle title={budget.name} crumbs={<>{budget.name}</>}
        description={`Fiscal year ${budget.year}${budget.subdivide === "none" ? "" : `, by ${budget.subdivide}`}. Amounts for each period of the year, in the company's calendar.`}
        actions={<Link href={`/reports/budget-vs-actuals?budget_id=${budget.id}${dimension ? `&dimension_id=${dimension.id}` : ""}`} className="btn">Budget vs actuals</Link>} />
      {kind && (
        <form method="get" className="mb-3 flex flex-wrap items-end gap-2">
          <div>
            <label className="field-label" htmlFor="dimension">{kind[0].toUpperCase() + kind.slice(1)}</label>
            <select className="field" id="dimension" name="dimension" defaultValue={dimension?.id}>
              {choices.map((d) => <option key={d.id} value={d.id}>{d.code ? `${d.code} · ` : ""}{d.name}{d.is_active ? "" : " (off)"}</option>)}
            </select>
          </div>
          <button type="submit" className="btn">Show</button>
          <span className="pb-2 text-[13px] text-muted">Each {kind} has its own amounts; save before moving to another.</span>
        </form>
      )}
      <Card className="!p-3" label="Budget amounts">
        {kind && !dimension ? (
          <p className="text-[14px] text-muted">This budget is by {kind}, and the company has none yet. <Link href="/settings/tracking" className="text-primary hover:underline">Add one</Link> first.</p>
        ) : (
          <BudgetGrid key={dimension?.id ?? "all"} budget={budget} accounts={shown} dimensionId={dimension?.id ?? null} dimensionName={dimension?.name} />
        )}
      </Card>
    </>
  );
}
