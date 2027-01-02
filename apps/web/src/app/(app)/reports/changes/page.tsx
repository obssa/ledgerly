import { Dt } from "@/components/Dt";
import { rangeLabel } from "@/lib/periods";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { sourceHref } from "@/lib/journal";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getAuditLog, getReportPeriod } from "@/lib/data";
import { actionLabel, changesOf } from "@/lib/history";
import { ExportLink, ReportsNav } from "../ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { exportPeriod } from "@/lib/periodParams";
import { filterFields, withFilters } from "@/lib/reportFilters";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel } from "@/components/report/BarPanel";

export const metadata = { title: "Changes" };

const KIND: Record<string, string> = { invoice: "Invoice", credit_note: "Credit note", bill: "Bill", vendor_credit: "Supplier credit", expense: "Expense", sales_receipt: "Cash sale", company: "Books" };

/**
 * Changes: every invoice, bill or credit that was edited, voided or credited, newest first. For each: which document,
 * who changed it and when, the reason they gave, and exactly what changed (each field from old to new, lines removed
 * and added). Read from the audit log, which nobody can change. The Filter (step 12): words in the reason, the before and
 * after, or the document's number. Exported and printed like every report.
 */
export default async function ChangesReport({ searchParams }: PageProps<"/reports/changes">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "all");
  const filters = { from: period.picked.from ?? undefined, to: period.picked.to ?? undefined, user_id: typeof q.user_id === "string" && /^[0-9a-f-]{36}$/.test(q.user_id) ? q.user_id : undefined,
    before_id: typeof q.before_id === "string" && /^\d{1,18}$/.test(q.before_id) ? q.before_id : undefined };
  const pf = await readFilter("changes", q);
  const log = await getAuditLog({ ...filters, ...pf.api, group: "document_changes" });
  const keep = Object.fromEntries(Object.entries(q).filter(([k, v]) => k !== "before_id" && typeof v === "string")) as Record<string, string>;
  const when = (iso: string) => <Dt v={iso} seconds />;
  const more = (id: number) => `/reports/changes?${new URLSearchParams(Object.entries({ ...filters, ...pf.query, before_id: String(id) }).filter(([, v]) => v) as [string, string][]).toString()}`;

  return (
    <>
      <PageTitle title="Changes" description="Every edit, void and credit of an invoice or bill: who made it, when, why, and exactly what changed."
        actions={log ? <ExportLink nav="/reports/changes" report="changes" params={{ ...exportPeriod(period.picked), user_id: filters.user_id, ...pf.query }} /> : <ReportsNav current="/reports/changes" />} />
      <div className="flex flex-wrap items-start gap-4">
        <div className="min-w-0 flex-[4_1_560px]">
          {!log ? <p className="text-[14px] text-muted">Shown to owners, admins and accountants.</p> : (
            <>
              <ReportBar>
                <DateRangeFilter bar picked={period.picked} keep={q} fields={["user_id", "before_id", ...filterFields("changes")]}>
                  <FilterFields report="changes" filters={pf.filters} choices={pf.choices} />
                  <BarPanel label="Changed by" value={log.people.find((p) => p.id === filters.user_id)?.name ?? "Anyone"} assist="report-view">
                    <label className="field-label" htmlFor="user_id">Changed by</label>
                    <select className="field" id="user_id" name="user_id" defaultValue={filters.user_id ?? ""}>
                      <option value="">Anyone</option>
                      {log.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </BarPanel>
                </DateRangeFilter>
              </ReportBar>
              <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/changes", keep, f)} clear={withFilters("/reports/changes", keep, {})} />
              <Card className="!p-2" label="Changes">
                <div className="px-3 pt-3"><ReportHeader title="Changes: who changed what" period={rangeLabel(period.picked, period.ctx)}
                  filters={[filters.user_id ? `Changed by ${log.people.find((p) => p.id === filters.user_id)?.name ?? "one person"}` : null, ...pf.labels]} /></div>
                <div className="overflow-x-auto">
                  <table className="tbl">
                    <thead><tr><th scope="col">When</th><th scope="col">Document</th><th scope="col">What happened</th><th scope="col">By</th><th scope="col">What changed</th><th scope="col">Reason</th></tr></thead>
                    <tbody>
                      {log.data.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-muted">{pf.chips.length ? "No changes in this period match the filter." : "No changes in this period."}</td></tr>}
                      {log.data.map((e) => {
                        const changes = changesOf({ id: e.id, action: e.action, user_id: e.user?.id ?? null, before: e.before, after: e.after, reason: e.reason, created_at: e.at });
                        const doc = e.document;
                        const href = doc ? sourceHref({ type: doc.type, id: doc.id }) : null;
                        return (
                          <tr key={e.id} className="align-top">
                            <td className="num">{when(e.at)}</td>
                            <td>
                              <span className="block text-[12px] text-muted">{KIND[doc?.type ?? e.subject_type] ?? e.subject_type}</span>
                              {href ? <Link href={href} className="num font-semibold text-ink hover:underline">{doc?.number ?? "Draft"}</Link> : <span className="num font-semibold">{doc?.number ?? "—"}</span>}
                            </td>
                            <td><Pill tone={e.action === "voided" ? "bad" : e.action === "edited_after_posting" ? "warn" : "neutral"}>{actionLabel(e.action)}</Pill></td>
                            <td>{e.user?.name ?? "Evenbooks"}</td>
                            <td className="!whitespace-normal text-[13px]">
                              {changes.length === 0 ? <span className="text-muted">—</span> : (
                                <ul className="grid gap-0.5">
                                  {changes.map((c, i) => c.kind === "field" ? (
                                    <li key={i}><span className="text-muted">{c.label}:</span> <span className="num line-through decoration-faint">{c.from}</span> → <span className="num font-semibold">{c.to}</span></li>
                                  ) : (
                                    <li key={i} className={c.change === "added" ? "text-good" : "text-bad"}>
                                      <span className="sr-only">{c.change === "added" ? "Line added: " : "Line removed: "}</span>
                                      <span aria-hidden="true">{c.change === "added" ? "+ " : "− "}</span><span className="num">{c.text}</span>
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                            <td className="!whitespace-normal text-[13px]">{e.reason ?? <span className="text-muted">—</span>}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {log.more && log.next_before_id && <p className="p-3"><Link href={more(log.next_before_id)} className="btn">Earlier changes</Link></p>}
                <ReportFooter basis={null} currency={null} />
              </Card>
            </>
          )}
        </div>
      </div>
    </>
  );
}
