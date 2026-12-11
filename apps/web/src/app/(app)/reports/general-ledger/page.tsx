import { isDateKey, isMomentKey } from "@/lib/columns";
import { safeBack } from "@/lib/drill";
import { Dt } from "@/components/Dt";
import { rangeLabel } from "@/lib/periods";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import Link from "@/components/Link";
import { sourceHref } from "@/lib/journal";
import { exportPeriod, OPEN_FROM, OPEN_TO } from "@/lib/periodParams";
import { Card, PageTitle } from "@/components/ui";
import { getChart, getDimensions, getGeneralLedger, getReportPeriod, getDateFormatter } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { parse, toString } from "@/lib/decimal";
import { ExportLink } from "../ReportsNav";
import { drCr } from "@/lib/ledger";
import { ColumnCustomizer } from "@/components/ColumnCustomizer";
import { chooseColumns, rightAligned, withoutUnusedForeign } from "@/lib/columns";
import { GL_COLUMNS, GL_FOREIGN, GL_SCREEN_DEFAULTS, glRow, type GlColumn, type GlRow } from "@/lib/ledgerColumns";
import { periodQuery } from "@/lib/periodParams";
import { typeLabel } from "@/lib/transactionColumns";
import { AccountOptions } from "@/components/AccountOptions";
import { MoneyPair } from "@/components/MoneyPair";

export const metadata = { title: "General ledger" };

/** Debits less credits, as a decimal string. */
const net = (debits: string, credits: string) => toString(parse(debits) - parse(credits));

const uuid = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/.test(v) ? v : undefined);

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
  if (MONEY.has(c)) return v === "0.00" && (c === "debit" || c === "credit") ? "" : formatAmount(v);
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
 * created and posted by.
 */
export default async function GeneralLedgerPage({ searchParams }: PageProps<"/reports/general-ledger">) {
  const { date: fmtDate } = await getDateFormatter();
  const q = await searchParams;
  const period = await getReportPeriod(q);
  // A report's amount opens its account by code (drill-down), with the report to come back to.
  const chart = await getChart(true);
  const byCode = typeof q.account_code === "string" ? chart.data.find((a) => a.code === q.account_code)?.id : undefined;
  const back = safeBack(q.back);
  const filters = {
    from: period.from, to: period.to,
    account_id: uuid(q.account_id) ?? byCode, location_id: uuid(q.location_id), class_id: uuid(q.class_id), project_id: uuid(q.project_id),
  };
  // One account with its sub-accounts (a parent's total on the trial balance opens this way).
  const subs = filters.account_id && q.subs === "1" ? "1" : undefined;
  const [gl, dimensions] = await Promise.all([getGeneralLedger({ ...filters, subs }), getDimensions()]);
  const kinds = [["location", "location_id", "Location"], ["class", "class_id", "Class"], ["project", "project_id", "Project"]] as const;
  const lines = gl?.accounts.flatMap((a) => a.lines) ?? [];
  const cols = withoutUnusedForeign(chooseColumns(q, GL_COLUMNS, GL_SCREEN_DEFAULTS), lines.map((l) => ({ currency: l.currency ?? null })), q, GL_FOREIGN);
  const custom = Boolean(q.cols) || q.customize === "1";
  const keep = { ...periodQuery(period.picked), account_id: filters.account_id, subs, location_id: filters.location_id, class_id: filters.class_id, project_id: filters.project_id };
  const href = (extra: Record<string, string | undefined>) =>
    `/reports/general-ledger?${new URLSearchParams(Object.entries({ ...keep, ...extra }).filter(([, v]) => v) as [string, string][])}`;
  const align = (c: GlColumn) => (rightAligned(def(c).kind) || c === "balance" ? "num text-right" : c === "date" || c === "due_date" || c === "number" ? "num" : "");

  return (
    <>
      <PageTitle title="General ledger"
        actions={<ExportLink report="general-ledger" params={{ ...exportPeriod(period.picked), account_id: filters.account_id, subs, location_id: filters.location_id, class_id: filters.class_id, project_id: filters.project_id,
          cols: custom ? cols.join(",") : undefined }} />} />
      {back && <p className="mb-3 print:hidden"><Link href={back} className="text-[13px] font-semibold text-primary hover:underline">‹ Back to the report</Link></p>}
      <DateRangeFilter picked={period.picked} keep={{ ...q, account_code: undefined, account_id: filters.account_id, cols: custom ? cols.join(",") : undefined, col: undefined, customize: undefined }} fields={["account_id", "subs", "location_id", "class_id", "project_id"]}>
        <div className="min-w-[220px]">
          <label className="field-label" htmlFor="account_id">Account</label>
          <select className="field" id="account_id" name="account_id" defaultValue={filters.account_id ?? ""}>
            <option value="">Every account</option>
            <AccountOptions accounts={chart.data} />
          </select>
        </div>
        <label className="flex h-[42px] items-center gap-2 text-sm"><input type="checkbox" name="subs" value="1" defaultChecked={Boolean(subs)} className="size-4" /> With its sub-accounts</label>
        {kinds.filter(([kind]) => dimensions.some((d) => d.kind === kind)).map(([kind, column, label]) => (
          <div key={kind}>
            <label className="field-label" htmlFor={column}>{label}</label>
            <select className="field" id={column} name={column} defaultValue={filters[column] ?? ""}>
              <option value="">All</option>
              {dimensions.filter((d) => d.kind === kind).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        ))}
      </DateRangeFilter>
      <ColumnCustomizer defs={GL_COLUMNS} cols={cols} keep={keep} moveHref={(next) => href({ cols: next.join(",") })} resetHref={href({})} />
      {!gl && <p className="text-[14px] text-muted">{chart.demo ? "Not available in the demo." : "Check the dates: the period ends on or after it starts."}</p>}
      {gl?.truncated && <p role="status" className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Only the first lines of a long period are shown: choose a shorter period or one account.</p>}
      {gl && gl.accounts.length === 0 && <p className="text-[14px] text-muted">Nothing posted in this period.</p>}
      {gl && gl.accounts.length > 0 && <ReportHeader title="General ledger" period={rangeLabel(period.picked, period.ctx)}
        filters={[filters.account_id ? `${chart.data.find((c) => c.id === filters.account_id)?.name ?? ""}${subs ? " and its sub-accounts" : ""}` : "Every account"]} />}
      {gl?.accounts.map((a) => { const acols = a.currency ? cols : withoutUnusedForeign(cols, a.lines.map((l) => ({ currency: l.currency ?? null })), q, GL_FOREIGN); return (
        <Card key={a.account_id} className="mb-4 !p-2" label={`${a.code} ${a.name}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-3 pt-2">
            <h2 className="text-[15px] font-bold"><Link href={`/accounts/${encodeURIComponent(a.account_id)}`} className="hover:underline"><span className="num">{a.code}</span> {a.name}</Link>{a.currency && <span className="ml-2 text-[12px] font-semibold text-muted">{a.currency}</span>}</h2>
            {a.lines.length > 0 && (
              <Link href={`/journal/reclassify?${new URLSearchParams({ account_id: a.account_id, from: gl.from, to: gl.to }).toString()}`} className="text-[13px] font-semibold text-brand hover:underline print:hidden">
                Reclassify lines
              </Link>
            )}
          </div>
          <div className="overflow-x-auto">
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
              </tfoot>
            </table>
          </div>
        </Card>
      ); })}
      {gl && gl.accounts.length > 0 && <ReportFooter />}
    </>
  );
}
