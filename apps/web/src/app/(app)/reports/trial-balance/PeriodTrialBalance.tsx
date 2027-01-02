import { Fragment } from "react";
import { ledgerHref } from "@/lib/drill";
import { DrillAmount } from "@/components/DrillAmount";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { DateRangeFilter } from "@/components/DateRangeFilter";
import { CompareFilter } from "@/components/CompareFilter";
import { rangeLabel } from "@/lib/periods";
import { exportPeriod, periodQuery } from "@/lib/periodParams";
import { COMPARE_FIELDS, compareQuery, periodColumnLabel, pickRangeComparisons } from "@/lib/compare";
import { getCompanySettings, getReportPeriod, getTrialBalancePeriod } from "@/lib/data";
import type { TrialBalanceRow } from "@/lib/api";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { trialForeign } from "@/lib/moneyPair";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, FindNumber, NarrowedNote, readFilter } from "@/components/ReportFilters";
import { filterFields, statementDrill, withFilters } from "@/lib/reportFilters";
import { trialTotals } from "@/lib/ledger";
import { PERIOD_GROSS, TB_ROWS, balanceSide, collapseParam, parentCodes, periodResults, pickCollapse, pickShowCodes, pickTbRows, trialBalanceTree } from "@/lib/trialTree";
import { foldUnion, isHidden } from "@/lib/fold";
import { FoldAll, FoldInput, FoldRow, FoldToggle } from "@/components/Fold";
import { ModeSwitch } from "./ModeSwitch";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

type Query = Record<string, string | string[] | undefined>;

/**
 * The trial balance for a period: for each account the balance brought forward (the day before the period), the debits
 * and the credits posted in the period, and the balance at its end. Opening and closing are one figure with its side
 * (Dr or Cr); the debits and credits are everything posted, not netted. Rows, account codes, folding, foreign currency,
 * the Filter (step 12), and comparison with up to three other periods work as they do at a date. Every figure of a row
 * opens the account's ledger for that period, where the same four figures head and close the list.
 */
export async function PeriodTrialBalance({ q }: { q: Query }) {
  const period = await getReportPeriod(q);
  const cmp = pickRangeComparisons(q, period.picked, period.ctx, []);
  const ownLabel = period.picked.from && period.picked.to ? periodColumnLabel({ from: period.picked.from, to: period.picked.to }, period.ctx) : "This period";
  const periods = [{ from: period.from, to: period.to, label: ownLabel }, ...cmp.periods];
  const pf = await readFilter("trial-balance", q);
  const dims = pf.api;
  const show = pickTbRows(q.rows);
  const codes = pickShowCodes(q.codes);
  const collapse = pickCollapse(q.collapse);
  const [results, settings] = await Promise.all([
    Promise.all(periods.map((p) => getTrialBalancePeriod({ from: p.from, to: p.to }, dims, show))),
    getCompanySettings().catch(() => null),
  ]);
  const base = settings?.base_currency;
  const all = results.every(Boolean) ? (results as TrialBalanceRow[][]) : null;
  const rows = all?.[0] ?? null;
  // Three results a period: brought forward, the period, the end. The middle one is added up as it stands.
  const sets = (all ?? []).flatMap(periodResults);
  const gross = periods.flatMap(() => [...PERIOD_GROSS]);
  const totals = (all ?? []).map((r) => { const [opening, moved, closing] = periodResults(r).map((s) => trialTotals(s)); return { opening, moved, closing }; });
  const balanced = totals.length > 0 && totals[0].moved.balanced && totals[0].closing.balanced;
  const lines = all ? foldUnion((c) => trialBalanceTree(sets, c, gross), (l) => `${l.kind}-${l.account_id}${l.folded ? "-folded" : ""}`,
    (l) => (l.parent && l.kind === "account" ? { key: l.code, folded: l.folded } : undefined)) : [];
  const parents = all ? parentCodes(trialBalanceTree(sets, undefined, gross)) : [];
  const fx = q.fx === "1";
  const compared = periods.length > 1;
  const left = (codes ? 1 : 0) + 1 + (fx ? 1 : 0);
  const amount = (v: string | null) => (v === null || v === "0.00" ? null : v);

  const options = { ...(show !== "all" ? { rows: show } : {}), ...(codes ? {} : { codes: "hide" }) };
  const kept: Record<string, string | undefined> = { mode: "period", ...compareQuery(cmp.slots, null), ...(fx ? { fx: "1" } : {}), ...dims, ...options };
  const foldNow = collapseParam(collapse);
  const back = `/reports/trial-balance?${new URLSearchParams(Object.entries({ ...periodQuery(period.picked), ...kept, ...(foldNow ? { collapse: foldNow } : {}) }).filter(([, x]) => x) as [string, string][])}`;
  const unit = base ? ` (${base})` : "";

  /** A balance as one figure with its side; it opens the account's ledger for the period, like every figure of the row. */
  const balance = (debit: string | null, credit: string | null, href: string | null) => {
    const b = balanceSide(debit, credit);
    return b ? <><DrillAmount value={b.amount} fold href={href} /> <span className="text-[12px] text-muted">{b.side}</span></> : null;
  };

  return (
    <>
      <PageTitle
        title={<>Trial balance {rows && (balanced ? <Pill tone="good">Balanced</Pill> : <Pill tone="bad">Out of balance</Pill>)}</>}
        actions={<ExportLink nav="/reports/trial-balance" report="trial-balance" params={{ ...exportPeriod(period.picked), ...kept, collapse: foldNow }} />} />
      <ReportBar>
        <ModeSwitch mode="period" keep={{ ...(fx ? { fx: "1" } : {}), ...dims, ...options, ...(foldNow ? { collapse: foldNow } : {}) }} />
        <DateRangeFilter bar picked={period.picked} keep={q} fields={["compare", "fx", "rows", "codes", "collapse", ...COMPARE_FIELDS, ...filterFields("trial-balance")]}>
          <FoldInput initial={foldNow} />
          <CompareFilter slots={cmp.slots} diff="none" />
          <FilterFields report="trial-balance" filters={pf.filters} choices={pf.choices} />
          <BarPanel label="View" value={[TB_ROWS.find(([k]) => k === show)?.[1], codes ? null : "no codes", fx ? "foreign currency" : null].filter(Boolean).join(", ")} assist="report-view">
            <div className={PANEL_ROW}>
              <div>
                <label className="field-label" htmlFor="rows">Rows</label>
                <select className="field" id="rows" name="rows" defaultValue={show}>
                  {TB_ROWS.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="codes">Account codes</label>
                <select className="field" id="codes" name="codes" defaultValue={codes ? "" : "hide"}>
                  <option value="">Show</option>
                  <option value="hide">Hide</option>
                </select>
              </div>
              <label className="flex h-[42px] items-center gap-2 text-sm"><input type="checkbox" name="fx" value="1" defaultChecked={fx} className="size-4" /> Show foreign currency</label>
            </div>
          </BarPanel>
        </DateRangeFilter>
        <FindNumber />
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/trial-balance", { ...periodQuery(period.picked), ...kept, collapse: foldNow }, f)}
        clear={withFilters("/reports/trial-balance", { ...periodQuery(period.picked), ...kept, collapse: foldNow }, {})} />
      {!rows || !all ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <Card className="!p-2" label="Trial balance">
          <div className="px-3 pt-3"><ReportHeader title="Trial balance" period={rangeLabel(period.picked, period.ctx)}
            filters={[show === "active" ? "Accounts with activity" : show === "non_zero" ? "Accounts with a balance or activity in the period" : null,
              compared ? `Compared with ${cmp.periods.map((p) => p.label).join(", ")}` : null, ...pf.labels]} /><NarrowedNote filters={pf.filters} filtered={pf.chips.length > 0} /></div>
          {parents.length > 0 && <FoldAll className="px-3 pb-2" />}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                {compared && <tr><th colSpan={left} />{periods.map((p) => <th key={`${p.from}-${p.to}`} colSpan={4} scope="colgroup" className="!text-center">{p.label}</th>)}</tr>}
                <tr>{codes && <th scope="col">Code</th>}<th scope="col">Account</th>{fx && <th scope="col" className="!text-right">Foreign balance</th>}
                  {periods.map((p) => <Fragment key={`${p.from}-${p.to}`}>
                    <th scope="col" className="!text-right">Opening balance{unit}</th><th scope="col" className="!text-right">Debit{unit}</th>
                    <th scope="col" className="!text-right">Credit{unit}</th><th scope="col" className="!text-right">Closing balance{unit}</th>
                  </Fragment>)}</tr>
              </thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={left + 4 * periods.length} className="text-muted">{show === "all" ? "No accounts yet." : "Nothing posted up to the end of this period."}</td></tr>}
                {lines.map((fl) => {
                  const l = fl.line;
                  const total = l.kind === "total";
                  const own = !total && !l.folded;
                  const f = fx && rows && base ? trialForeign(rows, l) : null;
                  const cell = `num text-right ${total ? "border-t border-line" : ""}`;
                  return (
                    <FoldRow key={fl.id} hiders={fl.hiders} variantOf={fl.variantOf} hidden={isHidden(fl, collapse)} className={total || l.folded ? "font-semibold" : ""}>
                      {codes && <td className="num">{total ? "" : l.code}</td>}
                      <td style={{ paddingInlineStart: `${12 + l.depth * 20}px` }}>
                        {total ? l.name : (
                          <span className="inline-flex items-baseline gap-1.5">
                            {l.parent && <FoldToggle foldKey={l.code} label={l.name} folded={l.folded} />}
                            <Link href={`/reports/general-ledger?${new URLSearchParams({ account_id: l.account_id, from: period.from, to: period.to, range: "custom", ...(l.folded ? { subs: "1" } : {}) })}`} className="hover:underline">{l.name}</Link>
                          </span>
                        )}
                      </td>
                      {fx && <td className="text-right">{f && base ? <MoneyPair amount={f.amount} currency={f.currency} base={base} /> : ""}</td>}
                      {periods.map((p, i) => {
                        const [openDr, openCr, dr, cr, closeDr, closeCr] = l.values.slice(i * 6, i * 6 + 6);
                        // The account's ledger for this period: brought forward, debits, credits and the balance at its end.
                        const href = ledgerHref({ code: l.code, from: p.from, to: p.to, ...statementDrill(pf.filters), back, subs: !own });
                        return (
                          <Fragment key={`${p.from}-${p.to}`}>
                            <td className={cell}>{balance(openDr, openCr, href)}</td>
                            <td className={cell}>{amount(dr) && <DrillAmount value={dr!} fold href={href} />}</td>
                            <td className={cell}>{amount(cr) && <DrillAmount value={cr!} fold href={href} />}</td>
                            <td className={cell}>{balance(closeDr, closeCr, href)}</td>
                          </Fragment>
                        );
                      })}
                    </FoldRow>
                  );
                })}
              </tbody>
              <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={left}>Total</td>
                {totals.map((t, i) => {
                  // The balances of a ledger that balances come to nothing; a difference is shown with its side.
                  const net = (s: { debit: string; credit: string }) => { const b = balanceSide(s.debit, s.credit); return b ? `${formatAmount(b.amount)} ${b.side}` : formatAmount("0.00"); };
                  return (
                    <Fragment key={i}>
                      <td className="num text-right">{net(t.opening)}</td><td className="num text-right">{formatAmount(t.moved.debit)}</td>
                      <td className="num text-right">{formatAmount(t.moved.credit)}</td><td className="num text-right">{net(t.closing)}</td>
                    </Fragment>
                  );
                })}</tr></tfoot>
            </table>
          </div>
          <p className="px-3 pb-1 pt-3 text-[13px] text-muted">Opening balance is the balance the day before the period. Debit and Credit are everything posted in the period. Closing balance is the opening balance plus the debits less the credits.</p>
          <ReportFooter />
        </Card>
      )}
    </>
  );
}
