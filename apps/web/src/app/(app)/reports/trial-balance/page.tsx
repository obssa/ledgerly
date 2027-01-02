import { Fragment } from "react";
import { ledgerHref } from "@/lib/drill";
import { DrillAmount } from "@/components/DrillAmount";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { CompareFilter } from "@/components/CompareFilter";
import { asOfLabel, resolveRange } from "@/lib/periods";
import { COMPARE_FIELDS, compareQuery, pickAsOfComparisons } from "@/lib/compare";
import { formatDate } from "@/lib/dates";
import { getCompanySettings, getTrialBalance, getReportAsOf } from "@/lib/data";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainTrialBalance } from "@/lib/assist/narrative/statements";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { trialForeign } from "@/lib/moneyPair";
import { ExportLink } from "../ReportsNav";
import { FilterChips, FilterFields, FindNumber, NarrowedNote, readFilter } from "@/components/ReportFilters";
import { filterFields, statementDrill, withFilters } from "@/lib/reportFilters";
import { trialTotals } from "@/lib/ledger";
import { TB_ROWS, collapseParam, parentCodes, pickCollapse, pickShowCodes, pickTbMode, pickTbRows, trialBalanceTree } from "@/lib/trialTree";
import { ModeSwitch } from "./ModeSwitch";
import { PeriodTrialBalance } from "./PeriodTrialBalance";
import { foldUnion, isHidden } from "@/lib/fold";
import { FoldAll, FoldInput, FoldRow, FoldToggle } from "@/components/Fold";
import { ReportBar } from "@/components/report/ReportBar";
import { BarPanel, PANEL_ROW } from "@/components/report/BarPanel";

export const metadata = { title: "Trial balance" };

/**
 * Module 6: every account's balance at a date, debits against credits. By default every account is listed, nil ones
 * too; Customise lists only those with activity or with a balance, hides the account codes, compares with up to three
 * other dates and shows foreign-currency balances. Filter (step 12): a kind or range of accounts, and the lines of a type,
 * location, class or project (lib/reportFilters.ts); Find a number opens the general ledger. Sub-accounts sit under their parent with
 * a total, and a parent folds into one line (kept in the address, so it prints and exports as seen). Each amount opens
 * the general ledger behind it; a parent's total opens the parent with its sub-accounts.
 *
 * "For a period" (mode=period) shows each account's opening balance, debits, credits and closing balance for a range of
 * dates instead (PeriodTrialBalance).
 */
export default async function TrialBalancePage({ searchParams }: PageProps<"/reports/trial-balance">) {
  const q = await searchParams;
  if (pickTbMode(q.mode) === "period") return <PeriodTrialBalance q={q} />;
  const at = await getReportAsOf(q);
  const asOf = at.asOf;
  const cmp = pickAsOfComparisons(q, asOf, at.ctx);
  const dates = [asOf, ...cmp.dates.map((d) => d.asOf)];
  const pf = await readFilter("trial-balance", q);
  const dims = pf.api;
  const show = pickTbRows(q.rows);
  const codes = pickShowCodes(q.codes);
  const collapse = pickCollapse(q.collapse);
  const [results, settings] = await Promise.all([Promise.all(dates.map((d) => getTrialBalance(d, dims, show))), getCompanySettings().catch(() => null)]);
  // The company's currency: the debit and credit columns name it, beside an account's balance in its own (137).
  const base = settings?.base_currency;
  const rows = results[0];
  const all = results.every(Boolean) ? (results as NonNullable<(typeof results)[number]>[]) : null;
  const totals = (all ?? []).map((r) => trialTotals(r));
  // Every line the trial balance can show, folded or open: the ▸/▾ fold in place (components/Fold.tsx).
  const lines = all ? foldUnion((c) => trialBalanceTree(all, c), (l) => `${l.kind}-${l.account_id}${l.folded ? "-folded" : ""}`,
    (l) => (l.parent && l.kind === "account" ? { key: l.code, folded: l.folded } : undefined)) : [];
  const parents = all ? parentCodes(trialBalanceTree(all)) : [];
  // Show foreign currency: an account kept in another currency, with that currency and its balance in it at the date.
  const fx = q.fx === "1";
  const prefs = { calendar: at.ctx.calendar, dateFormat: at.ctx.dateFormat ?? "DD/MM/YYYY" } as const;
  const compared = dates.length > 1;
  // Each account opens its ledger for the fiscal year up to this date.
  const from = resolveRange("this_fiscal_year", { ...at.ctx, today: asOf })?.from ?? asOf;
  const money = (v: string | null) => (v === null || v === "0.00" ? "" : formatAmount(v));
  const left = (codes ? 1 : 0) + 1 + (fx ? 1 : 0);

  // The page as it stands, for the file and the way back from a ledger (their links then follow what is folded now).
  const options = { ...(show !== "all" ? { rows: show } : {}), ...(codes ? {} : { codes: "hide" }) };
  const params: Record<string, string | undefined> = { as_of: asOf, range: at.picked.preset, ...compareQuery(cmp.slots, null), ...(fx ? { fx: "1" } : {}), ...dims, ...options };
  const foldNow = collapseParam(collapse);
  const back = `/reports/trial-balance?${new URLSearchParams(Object.entries({ ...params, ...(foldNow ? { collapse: foldNow } : {}) }).filter(([, x]) => x) as [string, string][])}`;

  return (
    <>
      <PageTitle
        title={<>Trial balance {rows && (totals[0]?.balanced ? <Pill tone="good">Balanced</Pill> : <Pill tone="bad">Out of balance</Pill>)}</>}
        actions={<ExportLink nav="/reports/trial-balance" report="trial-balance" params={{ ...params, collapse: collapseParam(collapse) }} />} />
      <ReportBar>
        <ModeSwitch mode="date" keep={{ ...(fx ? { fx: "1" } : {}), ...dims, ...options, ...(foldNow ? { collapse: foldNow } : {}) }} />
        <AsOfFilter bar picked={at.picked} keep={q} fields={["compare", "fx", "rows", "codes", "collapse", ...COMPARE_FIELDS, ...filterFields("trial-balance")]}>
          <FoldInput initial={foldNow} />
          <CompareFilter slots={cmp.slots} diff="none" asOf />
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
        </AsOfFilter>
        <FindNumber />
      </ReportBar>
      <FilterChips chips={pf.chips} href={(f) => withFilters("/reports/trial-balance", { ...params, collapse: foldNow }, f)} clear={withFilters("/reports/trial-balance", { ...params, collapse: foldNow }, {})} />
      {!rows || !all ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <Card className="!p-2" label="Trial balance">
          <div className="px-3 pt-3"><ReportHeader title="Trial balance" period={asOfLabel(asOf, at.ctx)}
            filters={[show === "active" ? "Accounts with activity" : show === "non_zero" ? "Accounts with a balance" : null,
              compared ? `Compared with ${cmp.dates.map((d) => d.label).join(", ")}` : null, ...pf.labels]} /><NarrowedNote filters={pf.filters} filtered={pf.chips.length > 0} /></div>
          {rows && <div className="px-3"><ExplainReport explanation={explainTrialBalance({ rows, asOf })} /></div>}
          {parents.length > 0 && <FoldAll className="px-3 pb-2" />}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                {compared && <tr><th colSpan={left} />{dates.map((d) => <th key={d} colSpan={2} scope="colgroup" className="!text-center">{formatDate(d, prefs)}</th>)}</tr>}
                <tr>{codes && <th scope="col">Code</th>}<th scope="col">Account</th>{fx && <th scope="col" className="!text-right">Foreign balance</th>}{dates.map((d) => <Fragment key={d}><th scope="col" className="!text-right">{base ? `Debit (${base})` : "Debit"}</th><th scope="col" className="!text-right">{base ? `Credit (${base})` : "Credit"}</th></Fragment>)}</tr>
              </thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={left + 2 * dates.length} className="text-muted">{show === "all" ? "No accounts yet." : "Nothing posted yet."}</td></tr>}
                {lines.map((fl) => {
                  const l = fl.line;
                  const total = l.kind === "total";
                  const own = !total && !l.folded;
                  // In the account's natural sign (a loan owed is positive), a folded or total line with its sub-accounts' (137).
                  const f = fx && rows && base ? trialForeign(rows, l) : null;
                  return (
                    <FoldRow key={fl.id} hiders={fl.hiders} variantOf={fl.variantOf} hidden={isHidden(fl, collapse)} className={total || l.folded ? "font-semibold" : ""}>
                      {codes && <td className="num">{total ? "" : l.code}</td>}
                      <td style={{ paddingInlineStart: `${12 + l.depth * 20}px` }}>
                        {total ? l.name : (
                          <span className="inline-flex items-baseline gap-1.5">
                            {l.parent && <FoldToggle foldKey={l.code} label={l.name} folded={l.folded} />}
                            <Link href={`/reports/general-ledger?${new URLSearchParams({ account_id: l.account_id, from, to: asOf, range: "custom", ...(l.folded ? { subs: "1" } : {}) })}`} className="hover:underline">{l.name}</Link>
                          </span>
                        )}
                      </td>
                      {fx && <td className="text-right">{f && base ? <MoneyPair amount={f.amount} currency={f.currency} base={base} /> : ""}</td>}
                      {l.values.map((v, i) => (
                        <td key={i} className={`num text-right ${total ? "border-t border-line" : ""}`}>{v !== null && money(v) && <DrillAmount value={v} fold href={ledgerHref({ code: l.code, to: dates[Math.floor(i / 2)], ...statementDrill(pf.filters), back, subs: !own })} />}</td>
                      ))}
                    </FoldRow>
                  );
                })}
              </tbody>
              <tfoot><tr className="border-t-2 border-ink font-bold"><td colSpan={left}>Total</td>
                {totals.map((t, i) => <Fragment key={i}><td className="num text-right">{formatAmount(t.debit)}</td><td className="num text-right">{formatAmount(t.credit)}</td></Fragment>)}</tr></tfoot>
            </table>
          </div>
          <ReportFooter />
        </Card>
      )}
    </>
  );
}
