import { notFound } from "next/navigation";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getIssueReport } from "@/lib/data";
import { ISSUE_STATUS, issueRef, voiceLength, type IssueFile } from "@/lib/issues";
import { IssueAnswer } from "./IssueAnswer";

export const metadata = { title: "Report" };

const fileUrl = (report: string, f: IssueFile) => `/issue-reports/${encodeURIComponent(report)}/files/${encodeURIComponent(f.id)}`;

function Files({ report, files }: { report: string; files: IssueFile[] }) {
  if (files.length === 0) return null;
  return (
    <div className="mt-2 space-y-2">
      {files.map((f) => f.kind === "screenshot" ? (
        <a key={f.id} href={fileUrl(report, f)} target="_blank" rel="noopener" className="block">
          {/* eslint-disable-next-line @next/next/no-img-element -- the reporter's own screenshot, passed on by our route, never optimised */}
          <img src={fileUrl(report, f)} alt="Screenshot sent with the report" className="max-h-[480px] w-auto max-w-full rounded-lg border border-line" />
        </a>
      ) : (
        <div key={f.id} className="flex items-center gap-2">
          <audio controls preload="metadata" src={fileUrl(report, f)} className="h-10 max-w-full" aria-label="Voice message" />
          {f.duration_ms !== null && <span className="num text-[12.5px] text-muted">{voiceLength(f.duration_ms)}</span>}
        </div>
      ))}
    </div>
  );
}

/** One of my reports: what was sent (page, screenshot, voice message, note), support's replies, and the answer it needs. */
export default async function IssueReportPage({ params }: PageProps<"/issues/[id]">) {
  const { id } = await params;
  const report = await getIssueReport(id);
  if (!report) notFound();
  const status = ISSUE_STATUS[report.status];
  const first = report.files.filter((f) => f.event_id === null);
  const page = report.page_path.startsWith("/") && !report.page_path.startsWith("//") ? report.page_path : "/";

  return (
    <>
      <PageTitle crumbs={[<Link key="r" href="/issues">My reports</Link>]} title={issueRef(report.number)}
        actions={<Pill tone={status.tone}>{status.label}</Pill>} />
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Card label="What you sent">
          <dl className="grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-2 text-[13.5px]">
            <dt className="text-muted">Page</dt>
            <dd className="min-w-0">
              <Link href={page} className="font-semibold text-brand hover:underline">{report.page_title?.replace(/ · Evenbooks$/, "") ?? "Open the page"}</Link>
              {report.tab_label && <span> · {report.tab_label}</span>}
              <span className="block truncate font-mono text-[12px] text-muted" title={report.page_path}>{report.page_path}</span>
            </dd>
            <dt className="text-muted">Sent</dt>
            <dd><Dt v={report.created_at} time /></dd>
            {report.note && <><dt className="text-muted">Note</dt><dd className="whitespace-pre-wrap">{report.note}</dd></>}
          </dl>
          <Files report={report.id} files={first} />
        </Card>

        <div className="space-y-4">
          {(report.can.confirm || report.can.close || report.can.reopen || report.can.withdraw) && (
            <Card label="Your answer"><IssueAnswer id={report.id} status={report.status} page={page} /></Card>
          )}
          <Card label="Replies and changes">
            <h2 className="mb-2 text-[14px] font-bold">Replies and changes</h2>
            {report.events.length === 0 ? <p className="text-[13.5px] text-muted">Nothing yet: support will reply here, and email you when it is fixed.</p> : (
              <ol className="space-y-3">
                {report.events.map((e) => (
                  <li key={e.id} className={`rounded-xl px-3 py-2 text-[13.5px] ${e.actor === "staff" ? "bg-brand-tint/50" : "bg-canvas"}`}>
                    <p className="text-[12px] text-muted">
                      <span className="font-semibold text-ink">{e.actor === "staff" ? `${e.author_name}, Evenbooks support` : "You"}</span> · <Dt v={e.created_at} time />
                      {e.to_status && <> · <Pill tone={ISSUE_STATUS[e.to_status].tone}>{ISSUE_STATUS[e.to_status].label}</Pill></>}
                    </p>
                    {e.body && <p className="mt-1 whitespace-pre-wrap">{e.body}</p>}
                    <Files report={report.id} files={report.files.filter((f) => f.event_id === e.id)} />
                  </li>
                ))}
              </ol>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
