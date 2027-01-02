import { isDateKey, isMomentKey } from "@/lib/columns";
import { safeBack } from "@/lib/drill";
import { ALL_FILTER_FIELDS, apiQuery, customizeKeep, filterChips, filterQuery, pickFilters, withFilters, type Filters } from "@/lib/reportFilters";
import { FilterChips, FilterFields, filterNames } from "@/components/ReportFilters";
import { BackToReport, DrillAmount } from "@/components/DrillAmount";
import { Dt } from "@/components/Dt";
import { rangeLabel } from "@/lib/periods";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { sourceHref } from "@/lib/journal";
import { exportPeriod, OPEN_FROM, OPEN_TO } from "@/lib/periodParams";
import { Card, PageTitle } from "@/components/ui";
import { getChart, getFilterChoices, getGeneralLedger, getReportPeriod, getDateFormatter } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { parse, toString } from "@/lib/decimal";
import { ExportLink } from "../ReportsNav";
import { drCr } from "@/lib/ledger";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { chooseColumns, rightAligned, withoutEmpty, withoutUnusedForeign } from "@/lib/columns";
import { GL_COLUMNS, GL_FOREIGN, GL_SCREEN_DEFAULTS, GL_THEIRS, glRow, type GlColumn, type GlRow } from "@/lib/ledgerColumns";
import { periodQuery } from "@/lib/periodParams";
import { typeLabel } from "@/lib/transactionColumns";
import { MoneyPair } from "@/components/MoneyPair";
import { ReportBar } from "@/components/report/ReportBar";

export const metadata = { title: "General ledger" };

/** Debits less credits, as a decimal string. */
const net = (debits: string, credits: string) => toString(parse(debits) - parse(credits));

function Balance({ value }: { value: string }) {
  const b = drCr(value);
  return <>{formatAmount(b.amount)}{b.side && <span className="ml-1 text-[12px] text-muted">{b.side}</span>}</>;
}

const def = (c: GlColumn) => GL_COLUMNS.find((d) => d.key === c)!;
const MONEY = new Set<GlColumn>(["debit", "credit", "amount", "foreign_debit", "foreign_credit", "foreign_amount"]);
/** The columns in the company's currency: their headers name it, so a foreign account's figures are never read as them (137). */
const IN_BASE = new Set<GlColumn>(["debit", "credit", "amount", "balance"]);
const header = (c: GlColumn, base: string) => (IN_BASE.has(c) ? `${def(c).label} (${base})` : def(c).label);

function cell(c: GlColumn, r: GlRow, base: string) {
  const v = r[c];
  // A line with no number of its own (a manual journal, a transfer, a stock adjustment) still opens its entry.
  if (c === "number" && (v === null || v === "")) return <Link href={sourceHref(r.source, r.entry_id) ?? `/journal/${encodeURIComponent(r.entry_id)}`} className="hover:underline">{r.entry}</Link>;
  if (v === null || v === "") return "";
  if (isDateKey(c) || isMomentKey(c)) return <Dt v={String(v)} seconds={isMomentKey(c)} />;
  if (c === "balance") return <Balance value={r.balance} />;
  // A foreign figure says its currency, so it is never read as the company's own.
  if ((c === "foreign_amount" || c === "foreign_balance" || c === "foreign_debit" || c === "foreign_credit") && r.currency) return <MoneyPair amount={String(v)} currency={r.currency} base={base} />;
  // An amount of a line opens the line's transaction, as its number does.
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
 * Module 6: every posted line of a period, account by account, with the balance carried forward and a running balance,
 * in the columns (Date, Transaction type, No., Name, Memo, Split, Debit, Credit, Balance) or the ones the
 * reader picks under Customize: due date, journal number, foreign amount, currency and rate, location, class, project,
 * created and posted by. Narrowed by the Filter bar (lib/reportFilters.ts): number, their reference, accounts, names, types,
 * words, amount, currency, method, location, class, project, tag and who entered it; and by what an amount's drill-down set.
 */
export default async function GeneralLedgerPage({ searchParams }: PageProps<"/reports/general-ledger">) {
  const { date: fmtDate } = await getDateFormatter();
  const q = await searchParams;
  const period = await getReportPeriod(q);
  const [chart, choices] = await Promise.all([getChart(true), getFilterChoices()]);
  // The Filter bar and what a report's amount narrowed the list by (lib/reportFilters.ts): an account named by its code
  // (a report's amount, a line of the cash flow) is the Filter's Account, by its id.
  const asked = pickFilters("general-ledger", q);
  const idOf = (code: string) => chart.data.find((a) => a.code === code)?.id;
  const codes = asked.account_code ? [asked.account_code] : (asked.account_codes ?? "").split(",").filter(Boolean);
  const byCode = codes.map(idOf);
  const filters: Filters = codes.length && byCode.every(Boolean)
    ? Object.fromEntries(Object.entries({ ...asked, account_code: undefined, account_codes: undefined,
      ...(byCode.length === 1 ? { account_id: byCode[0] } : { account_ids: byCode.join(",") }) }).filter(([, v]) => v)) as Filters
    : asked;
  const back = safeBack(q.back);
  const gl = await getGeneralLedger({ from: period.from, to: period.to, ...apiQuery("general-ledger", filters) });
  const lines = gl?.accounts.flatMap((a) => a.lines) ?? [];
  const cols = withoutEmpty(withoutUnusedForeign(chooseColumns(q, GL_COLUMNS, GL_SCREEN_DEFAULTS), lines.map((l) => ({ currency: l.currency ?? null })), q, GL_FOREIGN), lines, q, GL_THEIRS);
  const custom = Boolean(q.cols) || q.customize === "1";
  const own = filterQuery(filters);
  const base: Record<string, string | undefined> = { ...periodQuery(period.picked), back: back ?? undefined };
  const keep: Record<string, string | undefined> = { ...base, ...customizeKeep("general-ledger", filters) };
  // Each filter in use, a link that takes it away; and Clear all.
  const chips = filterChips(filters, filterNames(choices, { contact: gl?.filters?.contact?.name, tag: gl?.filters?.tag ?? null }));
  const here = { ...base, cols: custom ? cols.join(",") : undefined };
  const many = (gl?.accounts.length ?? 0) > 1;
  const href = (extra: Record<string, string | undefined>) =>
    `/reports/general-ledger?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const accountChosen = Boolean(filters.account_id || filters.account_ids || filters.account_codes || filters.account_type);
  const align = (c: GlColumn) => (rightAligned(def(c).kind) || c === "balance" ? "num text-right" : c === "date" || c === "due_date" || c === "number" ? "num" : "");

  return (
    <>
      <PageTitle title="General ledger"
        actions={<ExportLink nav="/reports/general-ledger" report="general-ledger" params={{ ...exportPeriod(period.picked), ...own,
          cols: custom ? cols.join(",") : undefined }} />} />
      <BackToReport back={back} />
      <ReportBar>
        <DateRangeFilter bar picked={period.picked} keep={{ ...q, cols: custom ? cols.join(",") : undefined, col: undefined, customize: undefined }} fields={[...ALL_FILTER_FIELDS]}>
          <FilterFields report="general-ledger" filters={filters} choices={choices} accounts={chart.data.map((a) => ({ id: a.id, code: a.code, name: a.name, parent_id: a.parent_id ?? null }))} />
        </DateRangeFilter>
        <ColumnCustomizer defs={GL_COLUMNS} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })} resetHref={href({})} />
      </ReportBar>
      <FilterChips chips={chips} href={(f) => withFilters("/reports/general-ledger", here, f)} clear={withFilters("/reports/general-ledger", here, {})} />
      {!gl && <p className="text-[14px] text-muted">{chart.demo ? "Not available in the demo." : "Check the dates and the filter: the period ends on or after it starts, and the filter's choices are this company's."}</p>}
      {gl?.truncated && <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Only the first lines of a long period are shown: choose a shorter period or one account.</p>}
      {gl && gl.accounts.length === 0 && <p className="text-[14px] text-muted">{chips.length ? "Nothing in this period matches the filter." : "Nothing posted in this period."}</p>}
      {gl && gl.accounts.length > 0 && <ReportHeader title="General ledger" period={rangeLabel(period.picked, period.ctx)}
        filters={[accountChosen ? null : "Every account", ...chips.map((c) => c.label)]} />}
      {gl?.accounts.map((a) => { const acols = withoutEmpty(a.currency ? cols : withoutUnusedForeign(cols, a.lines.map((l) => ({ currency: l.currency ?? null })), q, GL_FOREIGN), a.lines, q, GL_THEIRS); return (
        <Card key={a.account_id} className="mb-4 !p-2" label={`${a.code} ${a.name}`}>
          <div data-assist="ledger-account" className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2">
            <h2 className="text-[15px] font-bold"><Link href={`/accounts/${encodeURIComponent(a.account_id)}`} className="hover:underline"><span className="num">{a.code}</span> {a.name}</Link>{a.currency && <span className="ml-2 text-[12px] font-semibold text-muted">{a.currency}</span>}</h2>
            {a.lines.length > 0 && (
              <Link href={`/journal/reclassify?${new URLSearchParams({ account_id: a.account_id, from: gl.from, to: gl.to }).toString()}`} className="text-[13px] font-semibold text-brand hover:underline print:hidden">
                Reclassify lines
              </Link>
            )}
          </div>
          <div data-assist="ledger-lines" className="overflow-x-auto">
            <table className="tbl tbl-tight">
              <thead><tr>{acols.map((c) => <th key={c} scope="col" className={align(c).includes("text-right") ? "!text-right" : ""}>{header(c, gl.currency)}</th>)}</tr></thead>
              <tbody>
                <tr className="font-semibold">{acols.map((c, i) => (
                  <td key={c} className={align(c)}>{c === "balance" ? <Balance value={a.opening} /> : c === "foreign_balance" && a.foreign_opening ? <MoneyPair amount={a.foreign_opening} currency={a.currency} base={gl.currency} /> : c === "currency" && a.currency ? a.currency : i === 0 ? <span className="whitespace-normal">{gl.from <= OPEN_FROM ? "Brought forward" : `Brought forward at ${fmtDate(gl.from)}`}</span> : ""}</td>
                ))}</tr>
                {a.lines.map((l) => {
                  const r = glRow(l);
                  return <tr key={r.id}>{acols.map((c) => <td key={c} className={align(c)}>{cell(c, r, gl.currency)}</td>)}</tr>;
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-ink font-bold">{acols.map((c, i) => (
                  <td key={c} className={align(c)}>
                    {c === "balance" ? <Balance value={a.closing} /> : c === "debit" ? formatAmount(a.debits) : c === "credit" ? formatAmount(a.credits)
                      : c === "amount" ? formatAmount(net(a.debits, a.credits)) : c === "foreign_balance" && a.foreign_closing ? <MoneyPair amount={a.foreign_closing} currency={a.currency} base={gl.currency} /> : c === "currency" && a.currency ? a.currency : i === 0 ? <span className="whitespace-normal">{gl.to >= OPEN_TO ? "Balance" : `Balance at ${fmtDate(gl.to)}`}</span> : ""}
                  </td>
                ))}</tr>
                {gl.from > OPEN_FROM && <tr className="font-semibold text-muted">{acols.map((c, i) => (
                  <td key={c} className={align(c)}>{c === "balance" ? <Balance value={net(a.debits, a.credits)} /> : i === 0 ? <span className="whitespace-normal">Change in the period</span> : ""}</td>
                ))}</tr>}
              </tfoot>
            </table>
          </div>
        </Card>
      ); })}
      {gl && many && gl.totals && (
        <Card className="mb-4" label="Total of the accounts shown">
          <h2 className="mb-2 text-[15px] font-bold">Total of the accounts shown</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[14px] sm:grid-cols-5">
            <div><dt className="text-[12px] text-muted">Brought forward</dt><dd className="num font-semibold"><Balance value={gl.totals.opening} /></dd></div>
            <div><dt className="text-[12px] text-muted">Debit</dt><dd className="num font-semibold">{formatAmount(gl.totals.debits)}</dd></div>
            <div><dt className="text-[12px] text-muted">Credit</dt><dd className="num font-semibold">{formatAmount(gl.totals.credits)}</dd></div>
            <div><dt className="text-[12px] text-muted">Change in the period</dt><dd className="num font-semibold"><Balance value={gl.totals.change} /></dd></div>
            <div><dt className="text-[12px] text-muted">Balance</dt><dd className="num font-semibold"><Balance value={gl.totals.closing} /></dd></div>
          </dl>
        </Card>
      )}
      {gl && gl.accounts.length > 0 && <ReportFooter />}
    </>
  );
}
