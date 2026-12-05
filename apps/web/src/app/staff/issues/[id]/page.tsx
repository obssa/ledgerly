import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Pill } from "@/components/ui";
import { redirect } from "next/navigation";
import { Fragment, Suspense } from "react";
import { ApiError } from "@/lib/api";
import { ISSUE_STATUS, issueRef, voiceLength, type IssueFile } from "@/lib/issues";
import { staffApi, staffToken } from "@/lib/staff";
import { StaffIssueForm } from "../../StaffForms";

export const metadata = { title: "Issue report" };

function Files({ report, files }: { report: string; files: IssueFile[] }) {
  return files.map((f) => {
    const src = `/staff/issues/${encodeURIComponent(report)}/files/${encodeURIComponent(f.id)}`;
    return f.kind === "screenshot" ? (
      <a key={f.id} href={src} target="_blank" rel="noopener" className="mt-2 block" title="Open full size">
        {/* eslint-disable-next-line @next/next/no-img-element -- the reporter's screenshot, passed on by our route, never optimised */}
        <img src={src} alt="Screenshot sent with the report" className="w-full rounded-lg border border-line" />
      </a>
    ) : (
      <div key={f.id} className="mt-2 flex items-center gap-2">
        <audio controls preload="metadata" src={src} className="h-10 max-w-full" aria-label="Voice message" />
        {f.duration_ms !== null && <span className="num text-[12.5px] text-muted">{voiceLength(f.duration_ms)}</span>}
      </div>
    );
  });
}

/** One report: the page (with its tab), the screenshot full size, the voice message, the browser, the thread, the answer. */
export default function StaffIssuePage({ params }: PageProps<"/staff/issues/[id]">) {
  return <Suspense fallback={null}><Issue params={params} /></Suspense>;
}

async function Issue({ params }: Pick<PageProps<"/staff/issues/[id]">, "params">) {
  const token = await staffToken();
  if (!token) redirect("/staff/sign-in");
  const { id } = await params;
  let r;
  try {
    r = await staffApi.issue(token, id);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) redirect("/staff/sign-in");
    if (error instanceof ApiError && error.status === 404) return <p className="text-sm">No such report. <Link href="/staff/issues" className="font-bold text-brand">All reports</Link></p>;
    throw error;
  }
  const context = Object.entries(r.context ?? {}).filter(([k]) => k !== "errors");
  const errors = Array.isArray(r.context?.errors) ? (r.context.errors as string[]) : [];

  return (
    <>
      <p className="mb-1 text-[13px]"><Link href="/staff/issues" className="font-semibold text-brand">Issue reports</Link></p>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <h1 className="text-[22px] font-extrabold tracking-tight">{issueRef(r.number)}</h1>
        <Pill tone={ISSUE_STATUS[r.status].tone}>{ISSUE_STATUS[r.status].label}</Pill>
        <span className="text-[13px] text-muted">{r.company_name} · {r.reporter_name} · <Dt v={r.created_at} time /></span>
      </div>

      <div className="grid gap-5 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section aria-label="What was reported">
          <dl className="grid grid-cols-[90px_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-[13.5px]">
            <dt className="text-muted">Page</dt>
            <dd className="min-w-0">
              <a href={r.page_path} target="_blank" rel="noopener noreferrer" className="break-all font-mono text-[12.5px] text-brand hover:underline">{r.page_path}</a>
              <span className="block text-[12.5px] text-muted">{r.page_title}{r.tab_label ? ` · tab: ${r.tab_label}` : ""}</span>
            </dd>
            {r.note && <><dt className="text-muted">Note</dt><dd className="whitespace-pre-wrap">{r.note}</dd></>}
          </dl>
          <Files report={r.id} files={r.files.filter((f) => f.event_id === null)} />
          <details className="mt-3 text-[12.5px]">
            <summary className="cursor-pointer font-semibold">Browser and page details</summary>
            <dl className="mt-2 grid grid-cols-[110px_minmax(0,1fr)] gap-x-3 gap-y-1">
              {context.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k.replace(/_/g, " ")}</dt><dd className="break-words">{String(v)}</dd></Fragment>)}
              {errors.length > 0 && <><dt className="text-muted">errors</dt><dd><ul className="list-disc pl-4">{errors.map((e, i) => <li key={i} className="font-mono">{e}</li>)}</ul></dd></>}
            </dl>
          </details>
        </section>

        <section aria-label="Thread and answer" className="space-y-4">
          <div className="rounded-xl border border-line p-3"><StaffIssueForm id={r.id} status={r.status} /></div>
          <ol className="space-y-2">
            {r.events.map((e) => (
              <li key={e.id} className={`rounded-xl px-3 py-2 text-[13.5px] ${e.actor === "staff" ? "bg-brand-tint/50" : "bg-canvas"}`}>
                <p className="text-[12px] text-muted">
                  <span className="font-semibold text-ink">{e.actor === "staff" ? e.author_name : `${e.author_name} (reporter)`}</span> · <Dt v={e.created_at} time />
                  {e.to_status && <> · {ISSUE_STATUS[e.to_status].label}</>}
                </p>
                {e.body && <p className="mt-1 whitespace-pre-wrap">{e.body}</p>}
                <Files report={r.id} files={r.files.filter((f) => f.event_id === e.id)} />
              </li>
            ))}
          </ol>
        </section>
      </div>
    </>
  );
}
