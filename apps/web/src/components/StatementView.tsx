import { isDateKey, isMomentKey } from "@/lib/columns";
import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { sourceHref } from "@/lib/journal";
import { notFound } from "next/navigation";
import { Card, PageTitle } from "@/components/ui";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { ReportBar } from "@/components/report/ReportBar";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { chooseColumns, rightAligned, withoutEmpty, withoutUnusedForeign } from "@/lib/columns";
import { getCustomerStatement, getReportPeriod, getSupplierStatement, getDateFormatter } from "@/lib/data";
import { formatAmount, formatMoney } from "@/lib/format";
import { DrillAmount } from "@/components/DrillAmount";
import { STATEMENT_DEFAULTS, STATEMENT_FOREIGN, STATEMENT_THEIRS, statementColumns, statementRow, type StatementColumn, type StatementRow } from "@/lib/ledgerColumns";
import { exportPeriod, periodQuery, OPEN_FROM, OPEN_TO } from "@/lib/periodParams";
import { ExportLink } from "@/app/(app)/reports/ReportsNav";
import { rangeLabel } from "@/lib/periods";
import { typeLabel } from "@/lib/transactionColumns";
import { FilterChips, FilterFields, readFilter } from "@/components/ReportFilters";
import { filterFields, withFilters } from "@/lib/reportFilters";

type Query = Record<string, string | string[] | undefined>;
const MONEY = new Set<StatementColumn>(["charge", "payment", "balance", "open_balance", "foreign_amount"]);

/**
 * A customer's or supplier's statement for a period: the balance brought forward, every movement on the receivable
 * (or payable) account with a running balance, and the balance at the end. The columns by default (date,
 * transaction type, number, memo, due date, charges, payments, balance), or the ones picked under Customize: journal
 * number, open balance, foreign amount, currency and rate, created by. Foreign columns show only when a line has one.
 * Filter (step 12): the lines of a number, a type, words or an amount; each keeps its running balance, and the balances
 * brought forward and at the end stay the party's own.
 */
export async function StatementView({ party, id, q }: { party: "customer" | "supplier"; id: string; q: Query }) {
  const { date: fmtDate } = await getDateFormatter();
  const payable = party === "supplier";
  const period = await getReportPeriod(q, "last_90_days");
  const report = payable ? "supplier-statement" : "customer-statement";
  const pf = await readFilter(report, q);
  const range = { from: period.from, to: period.to, ...pf.api };
  const data = payable ? await getSupplierStatement(id, range) : await getCustomerStatement(id, range);
  if (!data) notFound();
  const who = "supplier" in data ? data.supplier : data.customer;
  const defs = statementColumns(payable);
  const rows = data.lines.map((l, i) => statementRow(l, i, payable));
  const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, defs, STATEMENT_DEFAULTS), rows, q, STATEMENT_FOREIGN), rows, q, STATEMENT_THEIRS);
  const custom = Boolean(q.cols) || q.customize === "1";
  const base = `/${party === "supplier" ? "suppliers" : "customers"}/${encodeURIComponent(id)}`;
  const keep = { ...periodQuery(period.picked), ...pf.query };
  const here = { ...periodQuery(period.picked), cols: custom ? cols.join(",") : undefined };
  const href = (extra: Record<string, string | undefined>) =>
    `${base}/statement?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const def = (c: StatementColumn) => defs.find((d) => d.key === c)!;
  const align = (c: StatementColumn) => (rightAligned(def(c).kind) ? "num text-right" : c === "date" || c === "due_date" ? "num" : "");
  const cell = (c: StatementColumn, r: StatementRow) => {
    const v = r[c];
    if (v === null || v === "") return "";
    if (isDateKey(c) || isMomentKey(c)) return <Dt v={String(v)} seconds={isMomentKey(c)} />;
    if (c === "type") return typeLabel(v);
    // A line's own amount opens its transaction, as its number does; the running balance is a plain figure.
    if (c === "charge" || c === "payment") return v === "0.00" ? "" : <DrillAmount value={v} href={sourceHref(r.source, r.entry_id)} what="the transaction of" />;
    if (MONEY.has(c)) return formatAmount(v);
    if (c === "number" || c === "entry") {
      const link = c === "entry" ? (r.entry_id ? `/journal/${encodeURIComponent(r.entry_id)}` : null) : sourceHref(r.source, r.entry_id);
      return link ? <Link href={link} className="hover:underline">{v}</Link> : v;
    }
    return v;
  };
  const title = payable ? "Supplier statement" : "Customer statement";

  return (
    <>
      <PageTitle crumbs={[<Link key="who" href={base} className="hover:underline">{who.name}</Link>, "Statement"]}
        title={data.from <= OPEN_FROM && data.to >= OPEN_TO ? <>Statement · All dates</>
          : <>Statement · {data.from <= OPEN_FROM ? "from the beginning" : <span className="num"><Dt v={data.from} /></span>} to {data.to >= OPEN_TO ? "now" : <span className="num"><Dt v={data.to} /></span>}</>}
        actions={<ExportLink report={payable ? "supplier-statement" : "customer-statement"} params={{ ...exportPeriod(period.picked), ...pf.query, contact_id: id }} />} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={{ cols: custom ? cols.join(",") : undefined }} fields={filterFields(report)}>
          <FilterFields report={report} filters={pf.filters} choices={pf.choices} />
        </DateRangeFilter>
        <ColumnCustomizer defs={defs} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })} resetHref={href({})} />
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters(`${base}/statement`, here, f)} clear={withFilters(`${base}/statement`, here, {})} />
      <Card className="max-w-[1100px]" label="Statement">
        <ReportHeader title={title} period={rangeLabel(period.picked, period.ctx)} filters={[`${payable ? "Supplier" : "Customer"}: ${who.name}`, who.tax_id ? `TIN ${who.tax_id}` : null, ...pf.labels]} />
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={title}>
          <table className="tbl">
            <thead><tr>{cols.map((c) => <th key={c} scope="col" className={align(c).includes("text-right") ? "!text-right" : ""}>{def(c).label}</th>)}</tr></thead>
            <tbody>
              <tr className="font-semibold">{cols.map((c, i) => (
                <td key={c} className={align(c)}>{c === "balance" ? formatAmount(data.opening) : i === 0 ? (data.from <= OPEN_FROM ? "Balance brought forward" : `Balance brought forward at ${fmtDate(data.from)}`) : ""}</td>
              ))}</tr>
              {rows.length === 0 && <tr><td colSpan={cols.length} className="py-6 text-center text-muted">{pf.chips.length ? "Nothing in this period matches the filter." : "Nothing in this period."}</td></tr>}
              {rows.map((r) => <tr key={r.id}>{cols.map((c) => <td key={c} className={align(c)}>{cell(c, r)}</td>)}</tr>)}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-ink font-bold">{cols.map((c, i) => (
                <td key={c} className={align(c)}>{c === "balance" ? formatMoney(data.closing, data.currency) : i === 0 ? `${payable ? "We owe" : "Owes"}${data.to >= OPEN_TO ? " now" : ` at ${fmtDate(data.to)}`}` : ""}</td>
              ))}</tr>
            </tfoot>
          </table>
        </div>
        <ReportFooter basis={null} currency={data.currency} />
      </Card>
    </>
  );
}
