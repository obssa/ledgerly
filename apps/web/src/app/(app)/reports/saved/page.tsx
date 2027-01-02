import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { getFilterChoices, getSavedReports, getDateFormatter } from "@/lib/data";
import { isDate } from "@/lib/reports";
import { SAVEABLE, SCHEDULES, savedReportUrl, savedReportInitial, OPTION_KEYS } from "@/lib/saved-reports";
import { ALL_FILTER_FIELDS, filterNames, isFilterReport, savedFilters } from "@/lib/reportFilters";
import { optionWords } from "@/lib/savedReportWords";
import { ReportsNav } from "../ReportsNav";
import { RemoveSavedReport, SavedReportForm } from "./SavedReportForms";

export const metadata = { title: "Saved reports" };

// A word, a column list ("date,number,name"), a whole number (the ageing periods), an id or a date (a comparison's);
// the API checks each against its list.
const OPTION = /^[a-z_,]{1,400}$|^[0-9]{1,3}$|^[0-9a-f-]{36}$|^\d{4}-\d{2}-\d{2}$/;

/** Module 10: your saved reports, each opened for its period today, and the ones emailed to you weekly or monthly. */
const AS_OF_TO_RANGE: Record<string, string> = {
  today: "today", yesterday: "yesterday", end_of_last_week: "last_week", end_of_this_month: "this_month", end_of_last_month: "last_month",
  end_of_this_quarter: "this_quarter", end_of_last_quarter: "last_quarter", end_of_this_year: "this_year", end_of_last_year: "last_year",
  end_of_this_fiscal_year: "this_fiscal_year", end_of_last_fiscal_quarter: "last_fiscal_quarter", end_of_last_fiscal_year: "last_fiscal_year",
};

export default async function SavedReportsPage({ searchParams }: PageProps<"/reports/saved">) {
  const { date: fmtDate } = await getDateFormatter();
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);
  const report = one("report");
  // A report with the Filter bar keeps its filters as its page reads them (lib/reportFilters.ts); its other options as words.
  const filtered = isFilterReport(report);
  const options = { ...Object.fromEntries(OPTION_KEYS.filter((k) => !filtered || !ALL_FILTER_FIELDS.includes(k)).map((k) => [k, one(k)]).filter(([, v]) => v && OPTION.test(v))),
    ...(filtered ? savedFilters(report, q) : {}) } as Record<string, string>;
  const asOf = one("as_of");
  // A report at a date keeps its rolling date: "As of today" is saved as today, "End of last month" as last month (its end).
  const range = one("range");
  const rolling = range && range in AS_OF_TO_RANGE ? AS_OF_TO_RANGE[range] : range;
  const initial = { report, range: rolling, from: isDate(one("from")) ? one("from") : undefined, to: isDate(one("to")) ? one("to") : isDate(asOf) ? asOf : undefined, options };
  const saved = await getSavedReports();
  const schedule = Object.fromEntries(SCHEDULES);
  // ?edit=<id>: one of your saved reports, changed in the form at the top (name, period, schedule).
  const editing = saved?.find((r) => r.id === one("edit"));
  // What it is saved with, in words: the names behind the ids only when there are options to say.
  const shown = editing ? savedReportInitial(editing) : initial;
  const words = Object.keys(shown.options).length ? optionWords(shown.report, shown.options, filterNames(await getFilterChoices())) : [];

  return (
    <>
      <PageTitle title="Saved and scheduled reports" actions={<ReportsNav current="/reports/saved" />} />
      <div className="flex flex-wrap items-start gap-4">
        {saved === null ? <p className="text-[14px] text-muted">Not available in the demo, or for your role.</p> : (
          <div className="min-w-0 flex-[4_1_560px]">
            <Card className="mb-4" label={editing ? `Change ${editing.name}` : initial.report ? "Save this report" : "Save a report"}>
              {editing ? <SavedReportForm key={editing.id} initial={shown} editing={editing} words={words} /> : <SavedReportForm initial={initial} words={words} />}
            </Card>
            <Card className="!p-2" label="Your saved reports">
              <div className="overflow-x-auto">
                <table className="tbl">
                  <thead><tr><th scope="col">Name</th><th scope="col">Report</th><th scope="col">Period</th><th scope="col">Emailed</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>
                    {saved.length === 0 && <tr><td colSpan={5} className="text-muted">Nothing saved yet. Use Save on any report, or the form above.</td></tr>}
                    {saved.map((r) => (
                      <tr key={r.id}>
                        <td><Link href={savedReportUrl(r)} className="font-semibold hover:underline">{r.name}</Link></td>
                        <td className="text-[13px]">{SAVEABLE[r.report]?.label ?? r.report}</td>
                        <td className="text-[13px]">{r.period === "custom" ? (r.from_date ? `${fmtDate(r.from_date)} to ${fmtDate(r.to_date)}` : `At ${fmtDate(r.to_date)}`) : r.period_label}
                          <span className="block text-[11px] text-muted">{r.covers.as_of ? `at ${fmtDate(r.covers.as_of)}` : `${fmtDate(r.covers.from)} to ${fmtDate(r.covers.to)}`}</span></td>
                        <td className="text-[13px]">{r.schedule === "none" ? <span className="text-muted">No</span> : <><Pill tone="good">{schedule[r.schedule]}</Pill>
                          <span className="block text-[11px] text-muted">next <Dt v={r.next_send_on} /></span></>}</td>
                        <td className="whitespace-nowrap text-right">
                          <Link href={`/reports/saved?edit=${encodeURIComponent(r.id)}`} className="mr-3 text-[13px] font-semibold text-brand hover:underline" aria-label={`Change ${r.name}`}>Change</Link>
                          <RemoveSavedReport id={r.id} name={r.name} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
