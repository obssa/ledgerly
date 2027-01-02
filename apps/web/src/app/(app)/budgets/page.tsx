import Link from "@/components/Link";
import { Card, PageTitle } from "@/components/ui";
import { getBudgets } from "@/lib/data";
import { parse } from "@/lib/decimal";
import { formatAmount } from "@/lib/format";
import { DeleteBudget, NewBudget } from "./BudgetForms";
import { Cur } from "@/components/CompanyCurrency";

export const metadata = { title: "Budgets" };

const BY: Record<string, string> = { none: "—", location: "Location", class: "Class", project: "Project" };

/** Budgeting (119): the company's budgets, a new one, and Budget vs Actuals for each. */
export default async function BudgetsPage() {
  const b = await getBudgets();
  return (
    <>
      <PageTitle title="Budgets" actions={<Link href="/reports/budget-vs-actuals" className="btn">Budget vs actuals</Link>}
        description="What you plan to earn and spend, account by account and month by month, set beside what happened." />
      {!b ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
          {b.can.manage && (
            <Card className="max-w-[980px]" label="New budget">
              <h2 className="mb-3 text-[15px] font-bold">New budget</h2>
              <NewBudget years={b.years} budgets={b.data} />
            </Card>
          )}
          <Card className="!p-2" label="Budgets">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">Budget</th><th scope="col">Fiscal year</th><th scope="col">Subdivided by</th>
                  <th scope="col" className="!text-right">Income<Cur /></th><th scope="col" className="!text-right">Expenses<Cur /></th><th scope="col" className="!text-right">Net income<Cur /></th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {b.data.length === 0 && <tr><td colSpan={7} className="text-muted">No budgets yet.{b.can.manage ? " Create one above." : ""}</td></tr>}
                  {b.data.map((x) => {
                    const net = parse(x.income) - parse(x.expenses);
                    return (
                      <tr key={x.id}>
                        <td className="font-semibold"><Link href={`/budgets/${x.id}`} className="hover:underline">{x.name}</Link></td>
                        <td>{x.year}</td>
                        <td>{BY[x.subdivide] ?? x.subdivide}</td>
                        <td className="num text-right">{formatAmount(x.income)}</td>
                        <td className="num text-right">{formatAmount(x.expenses)}</td>
                        <td className={`num text-right ${net < BigInt(0) ? "text-bad" : ""}`}>{formatAmount(net)}</td>
                        <td>
                          <div className="flex flex-wrap items-center gap-1">
                            <Link href={`/budgets/${x.id}`} className="btn !px-2 !py-1 text-[13px]">{b.can.manage ? "Edit" : "View"}</Link>
                            <Link href={`/reports/budget-vs-actuals?budget_id=${x.id}`} className="btn !px-2 !py-1 text-[13px]">Budget vs actuals</Link>
                            {b.can.manage && <DeleteBudget id={x.id} name={x.name} />}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="px-3 pb-2 text-[13px] text-muted">Expenses include cost of sales. A budget posts nothing to the books; changes are kept in the audit log.</p>
          </Card>
        </div>
      )}
    </>
  );
}
