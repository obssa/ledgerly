import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTabs, PageTitle, Pill } from "@/components/ui";
import { getIssueReports } from "@/lib/data";
import { ISSUE_GROUPS, ISSUE_STATUS, issueRef, type IssueGroup } from "@/lib/issues";
import { pickTab } from "@/lib/tabs";

export const metadata = { title: "My reports" };

const EMPTY: Record<IssueGroup, string> = {
  open: "Nothing with support now. Use the button at the bottom right of any page to report what looks wrong.",
  check: "Nothing to check. When support fixes one of your reports it comes here, for you to confirm.",
  closed: "Nothing done yet.",
};

/**
 * My reports (Report an issue, API schema 127): what this person reported in this company, with support, to check
 * (fixed or declined, for them to confirm or reopen) and done. Each opens with its screenshot, voice message and replies.
 */
export default async function MyReportsPage({ searchParams }: PageProps<"/issues">) {
  const query = await searchParams;
  const open = pickTab(ISSUE_GROUPS.map((g) => ({ key: g.key, label: g.label })), query.tab) as IssueGroup;
  const list = await getIssueReports(open);

  return (
    <>
      <PageTitle title="My reports" description="What you reported with Report an issue, and what support has done about it." />
      {list === null ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <>
          <PageTabs label="Reports" path="/issues" query={query} open={open}
            tabs={ISSUE_GROUPS.map((g) => ({ key: g.key, label: g.label, count: list.counts[g.key] }))} />
          {!list.enabled && <p role="status" className="mb-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Report an issue is switched off for this company: you can still follow what you sent.</p>}
          <Card className="!p-2" label="Your reports">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead>
                  <tr><th scope="col">Report</th><th scope="col">Page</th><th scope="col">What you said</th><th scope="col">Status</th><th scope="col">Sent</th><th scope="col">Last change</th></tr>
                </thead>
                <tbody>
                  {list.data.length === 0 && <tr><td colSpan={6} className="text-muted">{EMPTY[open]}</td></tr>}
                  {list.data.map((r) => (
                    <tr key={r.id}>
                      <td className="whitespace-nowrap"><Link href={`/issues/${r.id}`} className="font-semibold text-brand hover:underline">{issueRef(r.number)}</Link></td>
                      <td className="max-w-[260px] text-[13px]">
                        <span className="block truncate">{r.page_title?.replace(/ · Evenbooks$/, "") ?? r.page_path}{r.tab_label ? ` · ${r.tab_label}` : ""}</span>
                        <span className="block truncate font-mono text-[11.5px] text-muted">{r.page_path}</span>
                      </td>
                      <td className="max-w-[320px] text-[13px]">
                        <span className="line-clamp-2">{r.note ?? <span className="text-muted">{r.has_voice ? "Voice message" : "Screenshot"}</span>}</span>
                        <span className="text-[11.5px] text-muted">{[r.has_voice && "voice message", r.has_screenshot && "screenshot"].filter(Boolean).join(" and ")}</span>
                      </td>
                      <td><Pill tone={ISSUE_STATUS[r.status].tone}>{ISSUE_STATUS[r.status].label}</Pill></td>
                      <td className="whitespace-nowrap text-[13px]"><Dt v={r.created_at} /></td>
                      <td className="whitespace-nowrap text-[13px]"><Dt v={r.updated_at} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
