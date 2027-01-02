import { Dt } from "@/components/Dt";
import { exportPeriod } from "@/lib/periodParams";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { ReportFooter } from "@/components/ReportHeader";
import { actionLabel, changesOf, type AuditValue } from "@/lib/audit";
import { getAuditLog, verifyAuditLog, getReportPeriod } from "@/lib/data";
import { ExportLink } from "../reports/ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Audit log" };

const word = (v: unknown) => (typeof v === "string" && /^[a-z_]{1,60}$/.test(v) ? v : undefined);
/** A changed value: a day or a moment in the company's format, else its words. */
function Val({ v }: { v: AuditValue }) {
  if (v.kind === "date") return <Dt v={v.text} />;
  if (v.kind === "moment") return <Dt v={v.text} time />;
  return <span className={v.kind === "amount" ? "num" : undefined}>{v.text}</span>;
}

/** The address without the page's place in the list, which a new filter starts again from. */
const keepOf = (q: Record<string, string | string[] | undefined>) => Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== "before_id" && typeof v === "string")) as Record<string, string>;

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

/**
 * Module 10/11: every change, post, void, approval and export, who did it, when, what it was before and after, and why.
 * The Filter (step 12): words in the reason, the before and after, or the document's number.
 */
export default async function AuditLogPage({ searchParams }: PageProps<"/audit">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const filters = { from: (period.picked.from ?? undefined), to: (period.picked.to ?? undefined), action: word(q.action), user_id: uuid(q.user_id),
    subject_id: uuid(q.subject_id), before_id: typeof q.before_id === "string" && /^\d{1,18}$/.test(q.before_id) ? q.before_id : undefined };
  const pf = await readFilter("audit-log", q);
  const [log, check] = await Promise.all([getAuditLog({ ...filters, ...pf.api }), q.verify === "1" ? verifyAuditLog() : Promise.resolve(null)]);
  const reasons = Boolean(log?.data.some((e) => e.reason));   // "Why" only when an entry gives one
  const more = log?.next_before_id ? `/audit?${new URLSearchParams(Object.entries({ ...filters, ...pf.query, before_id: String(log.next_before_id) }).filter(([, v]) => v) as [string, string][]).toString()}` : null;

  return (
    <>
      <PageTitle title="Audit log"
        actions={log ? <ExportLink nav="/audit" report="audit-log" params={{ ...exportPeriod(period.picked), action: filters.action, user_id: filters.user_id, ...pf.query }} /> : undefined} />
      {!log ? <p className="text-[14px] text-muted">The audit log is not available in the demo.</p> : (
        <>
          <ReportBar>
            <DateRangeFilter bar picked={period.picked} keep={q} fields={["action", "user_id", "before_id", ...filterFields("audit-log")]}>
              <BarPanel label="Who and what" assist="report-view"
                value={[filters.user_id ? log.people.find((p) => p.id === filters.user_id)?.name : "Everyone", filters.action ? actionLabel(filters.action) : "everything"].filter(Boolean).join(", ")}>
                <div className={PANEL_ROW}>
                  <div className="min-w-[180px]"><label className="field-label" htmlFor="user_id">Who</label>
                    <select className="field" id="user_id" name="user_id" defaultValue={filters.user_id ?? ""}><option value="">Everyone</option>
                      {log.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
                  <div className="min-w-[200px]"><label className="field-label" htmlFor="action">What</label>
                    <select className="field" id="action" name="action" defaultValue={filters.action ?? ""}><option value="">Everything</option>
                      {log.actions.map((a) => <option key={a} value={a}>{actionLabel(a)}</option>)}</select></div>
                </div>
              </BarPanel>
              <FilterFields report="audit-log" filters={pf.filters} choices={pf.choices} />
            </DateRangeFilter>
          </ReportBar>
          <FilterChips chips={pf.chips} href={(f) => withFilters("/audit", keepOf(q), f)} clear={withFilters("/audit", keepOf(q), {})} />
          <Card className="mb-4" label="Integrity">
            <div className="flex flex-wrap items-center gap-3">
              {check ? (check.intact
                ? <Pill tone="good">Intact: all {check.rows} entries as written</Pill>
                : <Pill tone="bad">Broken at entry {check.broken_at}</Pill>) : null}
              <Link href="/audit?verify=1" className="btn">Check the chain</Link>
              <span className="text-[13px] text-muted">Each entry carries the fingerprint of the one before it, so a changed or removed entry breaks the chain from there on. Entries can only be added.</span>
            </div>
          </Card>
          <Card className="!p-2" label="Entries">
            <div className="overflow-x-auto">
              <table className="tbl">
                <thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">What</th><th scope="col">Record</th><th scope="col">Changes</th>{reasons && <th scope="col">Why</th>}</tr></thead>
                <tbody>
                  {log.data.length === 0 && <tr><td colSpan={reasons ? 6 : 5} className="text-muted">Nothing matches.</td></tr>}
                  {log.data.map((e) => (
                    <tr key={e.id} className="align-top">
                      <td className="num whitespace-nowrap text-[13px]"><Dt v={e.at} seconds /></td>
                      {/* The address it came from is kept and exported; on screen it is a tooltip, not a column of numbers. */}
                      <td className="text-[13px]" title={e.ip ? `From ${e.ip}` : undefined}>{e.user?.name ?? <span className="text-muted">{e.actor_type === "system" ? "Evenbooks" : e.actor_type}</span>}</td>
                      <td className="text-[13px] font-semibold">{actionLabel(e.action)}</td>
                      <td className="text-[13px]">{e.subject_type.replace(/_/g, " ")}
                        {e.subject_id && <Link href={`/audit?subject_id=${encodeURIComponent(e.subject_id)}`} className="ml-1 text-[11px] text-brand hover:underline">history</Link>}</td>
                      <td className="min-w-[220px] text-[12px] [overflow-wrap:anywhere]">
                        {changesOf(e.before, e.after, 8, e.subject_type).map((c) => (
                          <div key={c.key}><span className="text-muted">{c.label}:</span> {c.from && <><span className="line-through"><Val v={c.from} /></span>{c.to && " → "}</>}{c.to && <Val v={c.to} />}</div>
                        ))}
                      </td>
                      {reasons && <td className="text-[13px] [overflow-wrap:anywhere]">{e.reason ?? ""}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          {more && <nav aria-label="Pages" className="mt-3"><Link href={more} className="btn">Older</Link></nav>}
        </>
      )}
      <ReportFooter basis={null} currency={null} />
    </>
  );
}
