import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { KIND_LABELS, TYPE_LABELS, type AccountType } from "@/lib/chart";
import { getStandardChart } from "@/lib/data";
import { AddStandardAccounts } from "../AccountForms";

export const metadata = { title: "Standard accounts" };

const STATUS = {
  have: { tone: "good", text: "In the chart" },
  taken: { tone: "warn", text: "Code used by another account" },
  add: { tone: "neutral", text: "To add" },
} as const;

/**
 * The standard chart of accounts (IFRS for SMEs, with the country's accounts), for a company that began with its own:
 * add the ones the chart lacks. The system accounts are not listed: every company has them, perhaps renamed.
 */
export default async function StandardAccountsPage() {
  const t = await getStandardChart();
  if (!t) {
    return (
      <>
        <PageTitle title="Standard accounts" />
        <p className="text-[14px] text-muted">Not available in the demo.</p>
      </>
    );
  }

  return (
    <>
      <PageTitle title="Standard accounts" actions={<Link href="/accounts" className="btn">Chart of accounts</Link>} />
      <Card className="max-w-[1000px]" label="The standard chart">
        <h2 className="mb-2 text-[15px] font-bold">The standard chart</h2>
        <p className="mb-3 text-[13px] text-muted">
          {t.chart_start === "own"
            ? "The company began with its own chart. These are the accounts of the standard chart it left out; add them all, or add only the ones you need by hand under Chart of accounts."
            : "The company began with the standard chart: these accounts came with it."}{" "}
          Adding puts in only the accounts the chart lacks; an account already in the chart, or a code another account uses, is left as it is.
        </p>
        <div className="overflow-x-auto">
          <table className="tbl">
            <thead><tr><th scope="col">Code</th><th scope="col">Account</th><th scope="col">Type</th><th scope="col">Kind</th><th scope="col">In your chart</th></tr></thead>
            <tbody>
              {t.accounts.map((a) => (
                <tr key={a.code}>
                  <td className="num">{a.code}</td>
                  <td>{a.name}</td>
                  <td className="text-[13px] text-muted">{TYPE_LABELS[a.type as AccountType] ?? a.type}</td>
                  <td className="text-[13px] text-muted">{a.subtype ? (KIND_LABELS[a.subtype] ?? a.subtype) : "—"}</td>
                  <td><Pill tone={STATUS[a.status].tone}>{STATUS[a.status].text}</Pill></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {t.can.manage && <div className="mt-3"><AddStandardAccounts count={t.to_add} /></div>}
      </Card>
    </>
  );
}
