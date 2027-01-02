import { isDateKey, isMomentKey } from "@/lib/columns";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { sourceHref } from "@/lib/journal";
import { Card, PageTitle } from "@/components/ui";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { chooseColumns, rightAligned, withoutEmpty, withoutUnusedForeign } from "@/lib/columns";
import { getFilterChoices, getJournalReport, getReportPeriod } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { DrillAmount } from "@/components/DrillAmount";
import { parse, toString } from "@/lib/decimal";
import { GL_THEIRS, JOURNAL_COLUMNS, JOURNAL_DEFAULTS, JOURNAL_FOREIGN, journalEntries, type JournalColumn, type JournalRow } from "@/lib/ledgerColumns";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { rangeLabel } from "@/lib/periods";
import { typeLabel } from "@/lib/transactionColumns";
import { ExportLink } from "../ReportsNav";
import { ALL_FILTER_FIELDS, apiQuery, customizeKeep, filterChips, pickFilters, withFilters } from "@/lib/reportFilters";
import { FilterChips, FilterFields, filterNames } from "@/components/ReportFilters";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "Journal report" };

const MONEY = new Set<JournalColumn>(["debit", "credit", "amount", "foreign_debit", "foreign_credit", "foreign_amount"]);
const def = (c: JournalColumn) => JOURNAL_COLUMNS.find((d) => d.key === c)!;

function cell(c: JournalColumn, r: JournalRow) {
  const v = r[c];
  // A line with no number of its own (a manual journal, a transfer) still opens its entry.
  if (c === "number" && (v === null || v === "")) return <Link href={sourceHref(r.source, r.entry_id) ?? `/journal/${encodeURIComponent(r.entry_id)}`} className="hover:underline">{r.entry}</Link>;
  if (v === null || v === "") return "";
  if (isDateKey(c) || isMomentKey(c)) return <Dt v={String(v)} seconds={isMomentKey(c)} />;
  // A line's amount opens its transaction, as its number does.
  if (MONEY.has(c)) return v === "0.00" && (c === "debit" || c === "credit") ? "" : <DrillAmount value={v} href={sourceHref(r.source, r.entry_id)} what="the transaction of" />;
  if (c === "type") return typeLabel(v);
  if (c === "entry") return <Link href={`/journal/${encodeURIComponent(r.entry_id)}`} className="hover:underline">{v}</Link>;
  if (c === "number") {
    const href = sourceHref(r.source, r.entry_id);
    return href ? <Link href={href} className="hover:underline">{v}</Link> : v;
  }
  return v;
}

/**
 * Module 6: the Journal report: every entry of a period with all its lines (Date, Transaction
 * type, No., Name, Memo, Account, Debit, Credit), each entry totalled, debits equal to credits. Customize adds the
 * journal number, due date, amount, foreign amount, currency, rate, location, class, project, created and posted by.
 * Narrowed by the Filter bar (lib/reportFilters.ts) as the general ledger is: an entry's number or type brings all its
 * lines; an account, name, amount or words the lines that have it.
 */
export default async function JournalReportPage({ searchParams }: PageProps<"/reports/journal">) {
  const q = await searchParams;
  const period = await getReportPeriod(q, "this_month");
  const choices = await getFilterChoices();
  const filters = pickFilters("journal", q);
  const report = await getJournalReport({ from: period.picked.from ?? undefined, to: period.picked.to ?? undefined, ...apiQuery("journal", filters) });
  const chips = filterChips(filters, filterNames(choices));
  const entries = report ? journalEntries(report.lines) : [];
  const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, JOURNAL_COLUMNS, JOURNAL_DEFAULTS), report?.lines.map((l) => ({ currency: l.currency ?? null })) ?? [], q, JOURNAL_FOREIGN),
    report?.lines ?? [], q, GL_THEIRS as JournalColumn[]);
  const custom = Boolean(q.cols) || q.customize === "1";
  const keep = { ...periodQuery(period.picked), ...customizeKeep("journal", filters) };
  const here = { ...periodQuery(period.picked), cols: custom ? cols.join(",") : undefined };
  const href = (extra: Record<string, string | undefined>) =>
    `/reports/journal?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const align = (c: JournalColumn) => (rightAligned(def(c).kind) ? "num text-right" : c === "date" || c === "due_date" ? "num" : "");
  // Decimal strings throughout (lib/decimal.ts), never floats.
  const all = { debits: toString(entries.reduce((t, e) => t + parse(e.debits), 0n)), credits: toString(entries.reduce((t, e) => t + parse(e.credits), 0n)) };

  return (
    <>
      <PageTitle crumbs={<>Ledger</>} title="Journal report"
        actions={<ExportLink nav="/reports/journal" report="journal" params={{ ...exportPeriod(period.picked), ...apiQuery("journal", filters), cols: custom ? cols.join(",") : undefined }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={{ cols: custom ? cols.join(",") : undefined }} fields={[...ALL_FILTER_FIELDS]}>
          <FilterFields report="journal" filters={filters} choices={choices} />
        </DateRangeFilter>
        <ColumnCustomizer defs={JOURNAL_COLUMNS} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })} resetHref={href({})} />
      </ReportBar>
      <FilterChips chips={chips} href={(f) => withFilters("/reports/journal", here, f)} clear={withFilters("/reports/journal", here, {})} />
      <div className="flex flex-wrap items-start gap-4">
        <Card className="!p-2 min-w-0 flex-[4_1_560px]" label="Journal report">
          {!report ? <p className="p-3 text-[14px] text-muted">Not available in the demo, or the period ends before it starts, or a choice of the filter is not this company&rsquo;s.</p> : (
            <>
              <div className="px-3 pt-3">
                <ReportHeader title="Journal" period={rangeLabel(period.picked, period.ctx)} filters={chips.map((c) => c.label)} />
              </div>
              {report.truncated && <p role="status" className="mx-3 mb-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Only the first 5,000 lines are shown: choose a shorter period or one kind of entry.</p>}
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Journal">
                <table className="tbl">
                  <thead><tr>{cols.map((c) => <th key={c} scope="col" className={align(c).includes("text-right") ? "!text-right" : ""}>{def(c).label}</th>)}</tr></thead>
                  {entries.length === 0 && <tbody><tr><td colSpan={cols.length} className="py-8 text-center text-muted">{chips.length ? "Nothing in this period matches the filter." : "Nothing posted in this period."}</td></tr></tbody>}
                  {entries.map((e) => (
                    <tbody key={e.entryId}>
                      {e.rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c} className={align(c)}>{cell(c, r)}</td>)}</tr>)}
                      <tr className="font-semibold">{cols.map((c) => (
                        <td key={c} className={`${align(c)} !border-b-line`}>{c === "debit" ? formatAmount(e.debits) : c === "credit" ? formatAmount(e.credits) : ""}</td>
                      ))}</tr>
                    </tbody>
                  ))}
                  {entries.length > 0 && (
                    <tfoot>
                      <tr className="border-t-2 border-ink font-bold">{cols.map((c, i) => (
                        <td key={c} className={align(c)}>{c === "debit" ? formatAmount(all.debits) : c === "credit" ? formatAmount(all.credits) : i === 0 ? "Total" : ""}</td>
                      ))}</tr>
                    </tfoot>
                  )}
                </table>
              </div>
              <ReportFooter basis={null} currency={report.currency} />
            </>
          )}
        </Card>
      </div>
    </>
  );
}
