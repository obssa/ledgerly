import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { measureLines } from "@/lib/compareLinesMeasure";
import { COMPARE_FIELDS, compareQuery, pickAsOfComparisons, pickDiff } from "@/lib/compare";
import { formatDate } from "@/lib/dates";
import { isDateKey, isMomentKey } from "@/lib/columns";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { Card, PageTitle, Pill, Segmented } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import {
  AGE_COLUMNS, AGE_DEFAULTS, AGE_FOREIGN, AGE_GROUPS, AGE_THEIRS, BEYOND, DEFAULT_BUCKETS, NOT_APPLIED, OTHER_MOVEMENT, UNREALISED, ageRows, bucketLabel, filterAgeing, groupAgeRows, pickAgeGroup, pickAgeOnly, pickPeriods, sumOf,
  type AgeColumn, type AgeRow,
} from "@/lib/ageing";
import { chooseColumns, rightAligned, withoutEmpty, withoutUnusedForeign } from "@/lib/columns";
import { getApAgeing, getArAgeing, getCollections, getReportAsOf, getStartSettings } from "@/lib/data";
import { WhoToChase } from "./WhoToChase";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainAgeing } from "@/lib/assist/narrative/operations";
import { formatAmount } from "@/lib/format";
import { asOfLabel } from "@/lib/periods";
import { sourceHref } from "@/lib/journal";
import { typeLabel } from "@/lib/transactionColumns";
import { ExportLink } from "./ReportsNav";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, filterQuery, type Filters } from "@/lib/reportFilters";
import { BackToReport, DrillAmount } from "@/components/DrillAmount";
import { safeBack } from "@/lib/drill";
import { ageingDetailHref } from "@/lib/reportDrills";
import { LedgerAgreement } from "@/components/LedgerAgreement";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

type Query = Record<string, string | string[] | undefined>;
const KIND = {
  invoice: { report: "ar-ageing", path: "/reports/ar-ageing", short: "AR", title: "Accounts receivable ageing", eyebrow: "Receivables", party: "/customers",
    doc: "/invoices", partyWord: "Customer", owes: "owes", none: "No customer owes anything.",
    note: "each invoice at its own rate." },
  bill: { report: "ap-ageing", path: "/reports/ap-ageing", short: "AP", title: "Accounts payable ageing", eyebrow: "Payables", party: "/suppliers",
    doc: "/bills", partyWord: "Supplier", owes: "we owe", none: "Nothing is owed to suppliers.",
    note: "each bill at its own rate." },
} as const;

const tone = (key: string, buckets: string[]): "neutral" | "warn" | "bad" => {
  const i = buckets.indexOf(key);
  return i <= 0 ? "neutral" : i >= buckets.length - 2 ? "bad" : "warn";
};

/**
 * The AR or AP ageing at a date. Summary: one line per customer (or supplier) by ageing period, then the credits not
 * applied, then a revaluation on the date (the unrealised exchange difference) and any other ledger movement (what the
 * party's ledger balance holds beyond its open items). At the foot, unfiltered, the line that sets the total against
 * the control account in the trial balance (169). Detail:
 * every open invoice (or bill) and every credit not applied, grouped by ageing period or by party, with the columns the
 * reader picks (Customize). Both take the periods: days per ageing period and number of periods. Amounts in the
 * company's currency, each document at its own rate; the foreign amounts show for a document in another currency.
 */
export async function AgeingReport({ kind, q }: { kind: "invoice" | "bill"; q: Query }) {
  const k = KIND[kind];
  const detail = q.view === "detail";
  const at = await getReportAsOf(q);
  // Who to chase first (the assistant, step 10): a third view of receivables, while the assistant is offered to a
  // role that sees invoices. It is asked for only when chosen.
  const start = kind === "invoice" ? await getStartSettings() : null;
  const chaseOffered = start !== null && start.assistant && (start.may.includes("invoices.view") || start.may.includes("*"));
  if (chaseOffered && q.view === "chase") {
    return <WhoToChase c={await getCollections()} prefs={{ calendar: at.ctx.calendar, dateFormat: at.ctx.dateFormat ?? "DD/MM/YYYY" }}
      views={{ summary: k.path, detail: `${k.path}?view=detail`, chase: `${k.path}?view=chase` }} />;
  }
  const periods = pickPeriods(q);
  const asOf = at.asOf;
  const cmp = pickAsOfComparisons(detail ? { c1: "none" } : q, asOf, at.ctx);
  const diff = pickDiff(q, "pct");
  const prefs = { calendar: at.ctx.calendar, dateFormat: at.ctx.dateFormat ?? "DD/MM/YYYY" } as const;
  const headers = [formatDate(asOf, prefs), ...cmp.dates.map((d) => d.label)];
  const comparedWith = cmp.dates.length ? `Compared with ${cmp.dates.map((d) => d.label).join(", ")}` : null;
  // The Filter (lib/reportFilters.ts): whose, the document's number, their reference, currency, one class or location; in the
  // API, so the export is the list on the screen.
  const pf = await readFilter(k.report, q);
  const dims = pf.api;
  const [whole, ...others] = await Promise.all([asOf, ...cmp.dates.map((d) => d.asOf)].map((d) => (kind === "bill" ? getApAgeing : getArAgeing)(d, periods, dims)));
  // An amount of the summary opens the detail of its customer or supplier, and of its column: the detail narrowed to them.
  const only = detail && whole ? pickAgeOnly(q, whole.buckets) : {};
  const ageing = whole ? filterAgeing(whole, only) : whole;
  const back = safeBack(q.back);
  const onlyName = only.contactId ? whole?.rows.find((r) => r.contact_id === only.contactId)?.name ?? k.partyWord : null;
  // The summary compared: the total each customer (or supplier) owes at each date.
  const lines = !detail && cmp.dates.length && ageing && others.every(Boolean)
    ? measureLines([ageing, ...others] as NonNullable<typeof ageing>[], (x) => x.rows, (row) => row.contact_id, (row) => row.total, (row) => row.name,
      { label: "Total", value: (x) => x.totals.total ?? "0.00" })
    : null;
  const rows = ageing ? ageRows(ageing) : [];
  const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, AGE_COLUMNS, AGE_DEFAULTS), rows, q, AGE_FOREIGN), rows, q, AGE_THEIRS);
  const group = pickAgeGroup(q);
  const custom = q.cols || q.customize === "1";
  const keep: Record<string, string | undefined> = {
    as_of: at.asOf, range: at.picked.preset, view: detail ? "detail" : undefined,
    interval: periods.interval !== 30 ? String(periods.interval) : undefined, periods: periods.periods !== 4 ? String(periods.periods) : undefined,
    ...(detail ? { group: group !== "age" ? group : undefined, cols: custom ? cols.join(",") : undefined, contact_id: only.contactId, age: only.age, back: back ?? undefined } : compareQuery(cmp.slots, diff)),
    ...dims,
  };
  // The summary as it stands: where an amount's detail leads back to.
  const summaryHere = `${k.path}?${new URLSearchParams(Object.entries({ as_of: at.asOf, range: "custom", interval: keep.interval, periods: keep.periods, ...compareQuery(cmp.slots, diff), ...dims }).filter(([, v]) => v) as [string, string][])}`;
  const drill = (contactId: string, column: string, date: string = asOf) => ageingDetailHref(k.path, { asOf: date, ...periods, dims }, contactId, column, summaryHere);
  const href = (extra: Record<string, string | undefined>) =>
    `${k.path}?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  // A chip's cross: the same page without that filter (the detail keeps its one customer or supplier and column).
  const filterHref = (f: Filters) => href({ ...Object.fromEntries(Object.keys(pf.query).map((x) => [x, undefined])), ...filterQuery(f) });
  const title = `${k.title} ${detail ? "detail" : "summary"}`;
  const periodsNote = periods.interval !== 30 || periods.periods !== 4 ? `${periods.periods} periods of ${periods.interval} days` : null;

  return (
    <>
      <PageTitle title={`${k.short} ageing ${detail ? "detail" : "summary"}`}
        actions={<ExportLink nav={detail ? `${k.path}?view=detail` : k.path} report={k.report} params={keep} />} />
      {ageing === null ? (
        <Card><p className="text-sm text-muted">Not available in the demo.</p></Card>
      ) : (
        <>
          {detail && <BackToReport back={back} />}
          <ReportBar>
            <Segmented label="View" size="sm" className="!mb-0" items={[
              { key: "summary", href: href({ view: undefined, cols: undefined, group: undefined, contact_id: undefined, age: undefined, back: undefined }), label: "Summary", active: !detail },
              { key: "detail", href: href({ view: "detail" }), label: "Detail", active: detail },
              ...(chaseOffered ? [{ key: "chase", href: `${k.path}?view=chase`, label: "Who to chase first", active: false }] : []),
            ]} />
            <AsOfFilter bar picked={at.picked} keep={keep} fields={["interval", "periods", ...COMPARE_FIELDS, ...filterFields(k.report)]} label="Days late counted at">
              {!detail && <CompareFilter slots={cmp.slots} diff={diff} asOf />}
              <FilterFields report={k.report} filters={pf.filters} choices={pf.choices} />
              <BarPanel label="View" value={`${periods.periods} periods of ${periods.interval} days`} assist="report-view">
                <div className={PANEL_ROW}>
                  <div><label className="field-label" htmlFor="interval">Days per ageing period</label>
                    <input className="field w-[110px]" id="interval" name="interval" type="number" min={1} max={365} defaultValue={periods.interval} /></div>
                  <div><label className="field-label" htmlFor="periods">Number of periods</label>
                    <input className="field w-[110px]" id="periods" name="periods" type="number" min={2} max={12} defaultValue={periods.periods} /></div>
                </div>
              </BarPanel>
            </AsOfFilter>
            {detail && (
              <ColumnCustomizer defs={AGE_COLUMNS} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })}
                resetHref={href({ cols: undefined, group: undefined })} summary="Customize: columns and grouping">
                <div><label className="field-label" htmlFor="group">Group by</label>
                  <select className="field" id="group" name="group" defaultValue={group}>{AGE_GROUPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
              </ColumnCustomizer>
            )}
          </ReportBar>
          <FilterChips chips={pf.chips} href={filterHref} clear={filterHref({})} />
          {(only.contactId || only.age) && (
            <ul className="mb-3 flex flex-wrap items-center gap-2 print:hidden" aria-label="Filters on this list">
              {only.contactId && <li className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px]"><span>{k.partyWord}: {onlyName}</span>
                <Link href={href({ contact_id: undefined })} className="font-bold text-muted hover:text-ink" aria-label={`Remove the filter: ${k.partyWord}: ${onlyName}`} title="Remove this filter">×</Link></li>}
              {only.age && <li className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px]"><span>Only: {columnWord(only.age)}</span>
                <Link href={href({ age: undefined })} className="font-bold text-muted hover:text-ink" aria-label={`Remove the filter: ${columnWord(only.age)}`} title="Remove this filter">×</Link></li>}
            </ul>
          )}
          <ReportHeader title={title} period={asOfLabel(at.asOf, at.ctx)}
            filters={[only.contactId ? `${k.partyWord}: ${onlyName}` : null, only.age ? `Only: ${columnWord(only.age)}` : null, periodsNote, detail ? `Grouped by ${group === "age" ? "ageing period" : k.partyWord.toLowerCase()}` : null, lines ? (kind === "bill" ? "What we owe" : "What each owes") : null, comparedWith, ...pf.labels]} />
          {!detail && <ExplainReport explanation={explainAgeing({ ageing, kind, drill: (contactId) => drill(contactId, "total") })} />}
          {detail ? <Detail kind={kind} rows={rows} cols={cols} group={group} ageing={ageing} />
            : lines ? <Card className="!p-2" label={`${k.short} ageing compared`}><CompareTable first={k.partyWord} lines={lines} headers={headers} diff={diff}
              // What a customer (or supplier) owed at each date: their detail at that date.
              href={(l, i) => drill(l.key, "total", i === 0 ? asOf : cmp.dates[i - 1]?.asOf ?? asOf)} /></Card>
            : <Summary kind={kind} ageing={ageing} drill={drill} />}
          {/* 169: the whole report, unfiltered, against the trial balance. */}
          {whole && whole.ledger != null && !only.contactId && !only.age && (
            <LedgerAgreement side={kind === "bill" ? "payable" : "receivable"} ledger={whole.ledger} shown={whole.totals.total ?? "0.00"} what="report"
              asOf={asOf} other={whole.totals.other} />
          )}
          <ReportFooter basis={null} currency={ageing.currency ?? undefined} />
          <p className="mt-3 text-[13px] text-muted">Amounts in the company&apos;s currency, {k.note}</p>
        </>
      )}
    </>
  );
}

/** A column of the ageing, in words. */
const columnWord = (key: string) => (key === "not_applied" ? NOT_APPLIED : key === "other" ? OTHER_MOVEMENT : key === "unrealised" ? UNREALISED : bucketLabel(key));

function Summary({ kind, ageing, drill }: { kind: "invoice" | "bill"; ageing: NonNullable<Awaited<ReturnType<typeof getArAgeing>>>;
  /** Where an amount leads: the detail of that customer or supplier, narrowed to the column (the row's total: to them alone). */
  drill: (contactId: string, column: string) => string }) {
  const k = KIND[kind];
  const buckets = ageing.buckets ?? DEFAULT_BUCKETS;
  // The unrealised exchange difference and other ledger movement, each only when some party has any.
  const beyond = BEYOND.filter(([key]) => ageing.rows.some((r) => r[key] && r[key] !== "0.00"));
  const columns: [string, string][] = [...buckets.map((b) => [b, bucketLabel(b)] as [string, string]), ["not_applied", NOT_APPLIED],
    ...beyond.map(([key, label]) => [key, label] as [string, string]), ["total", kind === "bill" ? "We owe" : "Owes"]];
  const last = buckets[buckets.length - 1];
  return (
    <Card className="!p-2" label={`${k.short} ageing`}>
      <div className="overflow-x-auto">
        <table className="tbl">
          <thead><tr><th scope="col">{k.partyWord}</th>{columns.map(([c, label]) => <th key={c} scope="col" className="!text-right">{label}</th>)}</tr></thead>
          <tbody>
            {ageing.rows.length === 0 && <tr><td colSpan={columns.length + 1} className="text-muted">{k.none}</td></tr>}
            {ageing.rows.map((r) => (
              <tr key={r.contact_id}>
                <td className="font-semibold"><Link href={`${k.party}/${encodeURIComponent(r.contact_id)}/statement`} className="hover:underline">{r.name}</Link></td>
                {columns.map(([c]) => (
                  <td key={c} className={`num text-right ${c === "total" ? "font-semibold" : ""} ${c === last && r[c] !== "0.00" ? "text-bad" : ""}`}>
                    {!r[c] || r[c] === "0.00" ? "—" : <DrillAmount value={r[c]} href={drill(r.contact_id, c)} />}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          {ageing.rows.length > 0 && (
            <tfoot><tr className="border-t-2 border-ink font-bold"><td>Total</td>{columns.map(([c]) => <td key={c} className="num text-right">{formatAmount(ageing.totals[c] ?? "0.00")}</td>)}</tr></tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}

const MONEY = new Set<AgeColumn>(["amount", "open_balance", "foreign_amount", "foreign_open_balance"]);

/** A group's subtotal of an amount column (none for the unrealised difference or other ledger movement, which have only a balance). */
function groupSum(key: string, rows: AgeRow[], c: AgeColumn): string {
  if (key === "other" || key === "unrealised" || (c !== "amount" && c !== "foreign_amount" && c !== "foreign_open_balance")) return "";
  const sum = sumOf(rows, c);
  return sum === null ? "" : formatAmount(sum);
}

function Detail({ kind, rows, cols, group, ageing }: { kind: "invoice" | "bill"; rows: AgeRow[]; cols: AgeColumn[]; group: "age" | "name"; ageing: NonNullable<Awaited<ReturnType<typeof getArAgeing>>> }) {
  const k = KIND[kind];
  const buckets = ageing.buckets ?? DEFAULT_BUCKETS;
  const blocks = groupAgeRows(ageing, rows, group);
  const align = (c: AgeColumn) => (rightAligned(AGE_COLUMNS.find((d) => d.key === c)!.kind) ? "num text-right" : c === "date" || c === "due_date" ? "num" : "");
  const label = (c: AgeColumn) => AGE_COLUMNS.find((d) => d.key === c)!.label;
  // A line of only an amount (other ledger movement, a party's total): the label across the columns before Open balance.
  const at = Math.max(cols.indexOf("open_balance"), 0) || cols.length - 1;
  const amountLine = (text: string, amount: string, className = "") => (
    <tr className={className}>
      <td colSpan={Math.max(at, 1)} className={at === 0 ? "" : "text-right"}>{text}</td>
      <td className="num text-right">{formatAmount(amount)}</td>
      {cols.length - Math.max(at, 1) - 1 > 0 && <td colSpan={cols.length - Math.max(at, 1) - 1} />}
    </tr>
  );
  const cell = (c: AgeColumn, r: AgeRow) => {
    const v = r[c];
    if (v === null || v === "") return "";
    if (isDateKey(c) || isMomentKey(c)) return <Dt v={String(v)} seconds={isMomentKey(c)} />;
    if (c === "type") return r.type === "other" ? OTHER_MOVEMENT : r.type === "unrealised" ? UNREALISED : typeLabel(String(v));
    if (c === "age") return v === "not_applied" ? NOT_APPLIED : <Pill tone={tone(String(v), buckets)}>{bucketLabel(String(v))}</Pill>;
    if (c === "number") {
      // An invoice or bill, a credit note or supplier credit, a payment, a journal's open item: each opens where it lives.
      const to = sourceHref({ type: r.type, id: r.type === "journal" ? null : r.id }, r.entry_id) ?? `${k.doc}/${encodeURIComponent(r.id)}`;
      return <Link href={to} className="font-semibold text-ink hover:underline">{String(v)}</Link>;
    }
    if (c === "name") return <Link href={`${k.party}/${encodeURIComponent(r.contact_id)}/statement`} className="hover:underline">{String(v)}</Link>;
    if (c === "days_past_due") return <span className={Number(v) > 90 ? "font-semibold text-bad" : ""}>{String(v)}</span>;
    // An item's amount opens the item, as its number does.
    if (MONEY.has(c)) return <DrillAmount value={String(v)} what="the transaction of"
      href={sourceHref({ type: r.type, id: r.type === "journal" ? null : r.id }, r.entry_id) ?? `${k.doc}/${encodeURIComponent(r.id)}`} />;
    return String(v);
  };

  return (
    <Card className="!p-2" label={`${k.short} ageing detail`}>
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={`${k.short} ageing detail`}>
        <table className="tbl">
          <thead><tr>{cols.map((c) => <th key={c} scope="col" className={align(c).includes("text-right") ? "!text-right" : ""}>{label(c)}</th>)}</tr></thead>
          {blocks.length === 0 && <tbody><tr><td colSpan={cols.length} className="text-muted">Nothing is outstanding.</td></tr></tbody>}
          {blocks.map((b) => (
            <tbody key={b.key}>
              <tr className="!bg-[#f8faf9]">
                <th scope="rowgroup" colSpan={cols.length} className="!bg-transparent !normal-case !tracking-normal !text-[13.5px] !font-bold !text-ink">
                  {b.contactId ? <Link href={`${k.party}/${encodeURIComponent(b.contactId)}/statement`} className="text-ink hover:underline">{b.label}</Link> : b.label}
                </th>
              </tr>
              {b.rows.map((r) => (
                r.type === "other" || r.type === "unrealised" ? <tr key={r.id}><td colSpan={Math.max(at, 1)}>{r.name}</td><td className="num text-right">{formatAmount(r.open_balance)}</td>
                  {cols.length - Math.max(at, 1) - 1 > 0 && <td colSpan={cols.length - Math.max(at, 1) - 1} />}</tr>
                  : <tr key={r.id}>{cols.map((c) => <td key={c} className={align(c)}>{cell(c, r)}</td>)}</tr>
              ))}
              {b.unrealised && amountLine(UNREALISED, b.unrealised, "text-muted")}
              {b.other && amountLine(OTHER_MOVEMENT, b.other, "text-muted")}
              {b.total !== null && (group === "name"
                ? amountLine(`${b.label}: ${k.owes}`, b.total, "font-semibold")
                : <tr className="font-semibold">{cols.map((c, i) => (
                  <td key={c} className={MONEY.has(c) ? "num text-right" : ""}>
                    {i === 0 ? `Total ${b.label}` : c === "open_balance" ? formatAmount(b.total!) : groupSum(b.key, b.rows, c)}
                  </td>))}</tr>)}
            </tbody>
          ))}
          {blocks.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-ink font-bold">
                {cols.map((c, i) => (
                  <td key={c} className={MONEY.has(c) ? "num text-right" : ""}>
                    {i === 0 ? "Total" : c === "open_balance" ? formatAmount(ageing.totals.total ?? "0.00") : c === "amount" ? formatAmount(sumOf(rows, "amount") ?? "0.00") : ""}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </Card>
  );
}
