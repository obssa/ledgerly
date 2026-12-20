import Link from "@/components/Link";
import { Card, PageTitle, Segmented } from "@/components/ui";
import { IMPORT_KINDS, columnLabel, importKind, importRequires, sampleCsv, sampleOf } from "@/lib/imports";
import { MIGRATION_GUIDE } from "@/lib/migration";
import { getDatePrefs } from "@/lib/data";
import { ImportForm } from "./ImportForm";

export const metadata = { title: "Import from a spreadsheet" };

/**
 * Module 1: customers, suppliers, items, the chart of accounts and the opening trial balance brought in from a spreadsheet
 * saved as CSV (Excel: File, Save as, CSV UTF-8).
 * The same rules apply as adding one by hand; a check shows every row to fix, and an import adds all the rows or none.
 */
export default async function ImportPage({ searchParams }: PageProps<"/import">) {
  const q = await searchParams;
  const kind = importKind(q.kind);
  const k = IMPORT_KINDS[kind];
  const link = (key: string) => `/import?kind=${key}`;
  const prefs = await getDatePrefs();
  return (
    <>
      <PageTitle title="Import from a spreadsheet" />
      <Segmented label="What to import" items={(Object.keys(IMPORT_KINDS) as (keyof typeof IMPORT_KINDS)[]).map((key) => (
        { key, href: link(key), label: IMPORT_KINDS[key].label, active: key === kind }
      ))} />
      <div className="flex flex-wrap items-start gap-4">
        <Card className="min-w-0 flex-[2_1_520px]" label={`Import ${k.label.toLowerCase()}`}>
          <h2 className="mb-3 text-[17px] font-bold">{k.label}</h2>
          <ImportForm key={kind} kind={kind} example={sampleCsv(kind, prefs)} dateFormat={prefs.dateFormat} />
        </Card>
        <Card className="min-w-0 flex-[1_1_280px]" label="The file">
          <h2 className="text-[15px] font-bold">The file</h2>
          <p className="mt-1.5 text-[13px] text-muted">
            Start from our template: replace its sample rows with your own and import it here. The Excel template keeps TINs,
            phones and codes exactly as typed, and its second sheet says what goes in each column.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <a href={`/import/template/${kind}?format=xlsx`} className="btn btn-primary" download>Download Excel template</a>
            <a href={`/import/template/${kind}?format=csv`} className="btn" download>Download CSV template</a>
          </div>
          <p className="mt-3 text-[13px] text-muted">Or use your own Excel workbook (its first sheet is read) or CSV file. The first line names the columns. {importRequires(kind)} Columns read:</p>
          <ul className="mt-2 list-disc pl-5 text-[13px]">{sampleOf(kind).columns.map((c) => <li key={c.heading}>{columnLabel(c)}</li>)}</ul>
          <p className="mt-2 text-[13px] text-muted">Up to 2,000 rows. Amounts may have thousands separators. Other columns are left out and named after a check.</p>
        </Card>
      </div>
      <Card className="mt-4 max-w-[1000px]" label={MIGRATION_GUIDE.title}>
        <h2 className="text-[15px] font-bold">{MIGRATION_GUIDE.title}?</h2>
        <p className="mt-1.5 text-[13px] text-muted">Export each list from the old system as CSV or Excel and import it on the matching tab, in this order.</p>
        <ol className="mt-2 grid gap-1.5 text-[13px]">
          {MIGRATION_GUIDE.steps.map((s, i) => (
            <li key={s.kind} className={s.kind === kind ? "font-semibold" : ""}>
              <span className="num">{i + 1}.</span> <Link href={link(s.kind)} className="text-brand hover:underline">{IMPORT_KINDS[s.kind].label}</Link>: {s.how}
            </li>
          ))}
        </ol>
        <ul className="mt-2 list-disc pl-5 text-[13px] text-muted">{MIGRATION_GUIDE.tips.map((tip) => <li key={tip}>{tip}</li>)}</ul>
        <p className="mt-2 text-[13px] text-muted">Each export comes in as it is: its own column names and account types are read. Check first: nothing is kept until every row is fine.</p>
      </Card>
    </>
  );
}
