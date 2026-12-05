import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Pill, Segmented } from "@/components/ui";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/lib/api";
import { ISSUE_STATUS, issueRef } from "@/lib/issues";
import { staffApi, staffToken } from "@/lib/staff";

export const metadata = { title: "Issue reports" };

const GROUPS = [
  { key: "open", label: "To work on" },
  { key: "waiting", label: "With the reporter" },
  { key: "closed", label: "Done" },
  { key: "all", label: "All" },
] as const;

/** Report an issue (127): what customers reported, from every company, newest reopened first (SECURITY.md S8b). */
export default function StaffIssuesPage({ searchParams }: PageProps<"/staff/issues">) {
  return <Suspense fallback={null}><Issues searchParams={searchParams} /></Suspense>;
}

async function Issues({ searchParams }: Pick<PageProps<"/staff/issues">, "searchParams">) {
  const token = await staffToken();
  if (!token) redirect("/staff/sign-in");
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : "");
  const group = GROUPS.find((g) => g.key === one("group"))?.key ?? "open";
  const search = one("search").slice(0, 100);
  const page = Math.max(1, Math.min(1000, Number(one("page")) || 1));
  let list;
  try {
    list = await staffApi.issues(token, { group, search: search || undefined, page: String(page) });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) redirect("/staff/sign-in");
    throw error;
  }
  const href = (g: string, p = 1) => `/staff/issues?${new URLSearchParams({ group: g, ...(search ? { search } : {}), ...(p > 1 ? { page: String(p) } : {}) })}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-extrabold tracking-tight">Issue reports</h1>
        <Link href="/staff" className="text-[13px] font-semibold text-brand">Customers</Link>
      </div>
      <Segmented label="Reports" size="sm" items={GROUPS.map((g) => ({ key: g.key, href: href(g.key), label: g.label, active: g.key === group }))} />
      <form action="/staff/issues" className="mb-4 flex gap-2">
        <input type="hidden" name="group" value={group} />
        <input className="field max-w-[320px]" name="search" defaultValue={search} placeholder="R-12, a company, a page or words" aria-label="Find a report" />
        <button type="submit" className="btn">Find</button>
      </form>
      {list.data.length === 0 ? <p className="text-sm text-muted">No report here.</p> : (
        <ul className="grid gap-3">
          {list.data.map((r) => (
            <li key={r.id} className="rounded-xl border border-line p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Link href={`/staff/issues/${r.id}`} className="font-bold text-brand hover:underline">{issueRef(r.number)}</Link>
                <Pill tone={ISSUE_STATUS[r.status].tone}>{ISSUE_STATUS[r.status].label}</Pill>
                <span className="text-[12.5px] text-muted">{r.company_name} · {r.reporter_name} · <Dt v={r.created_at} time /></span>
                <span className="ml-auto text-[12px] text-muted">{[r.has_voice && "voice", r.has_screenshot && "screenshot"].filter(Boolean).join(" · ")}</span>
              </div>
              <p className="mt-1 truncate font-mono text-[12px] text-muted">{r.page_path}{r.tab_label ? `  (tab: ${r.tab_label})` : ""}</p>
              {r.note && <p className="mt-1 line-clamp-2 text-[13.5px]">{r.note}</p>}
            </li>
          ))}
        </ul>
      )}
      {list.total > list.page * 50 && <p className="mt-4"><Link href={href(group, page + 1)} className="btn">Next 50</Link></p>}
    </>
  );
}
