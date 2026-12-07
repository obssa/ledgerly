import { Fragment } from "react";
import { ledgerHref } from "@/lib/drill";
import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { CompareFilter } from "@/components/CompareFilter";
import { asOfLabel, resolveRange } from "@/lib/periods";
import { COMPARE_FIELDS, compareQuery, pickAsOfComparisons } from "@/lib/compare";
import { formatDate } from "@/lib/dates";
import { getCompanySettings, getTrialBalance, getReportAsOf, getReportDimensions } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { trialForeign } from "@/lib/moneyPair";
import { ExportLink } from "../ReportsNav";
import { DimensionFilter, FilteredNote } from "@/components/DimensionFilter";
import { DIM_FIELDS, pickDims } from "@/lib/dims";
import { trialTotals } from "@/lib/ledger";
import { TB_ROWS, collapseParam, parentCodes, pickCollapse, pickShowCodes, pickTbRows, toggleCollapse, trialBalanceTree } from "@/lib/trialTree";

export const metadata = { title: "Trial balance" };

/**
 * Module 6: every account's balance at a date, debits against credits. By default every account is listed, nil ones
 * too; Customise lists only those with activity or with a balance, hides the account codes, compares with up to three
 * other dates, shows foreign-currency balances and filters by class or location. Sub-accounts sit under their parent with
 * a total, and a parent folds into one line (kept in the address, so it prints and exports as seen). Each amount opens
 * the general ledger behind it; a parent's total opens the parent with its sub-accounts.
 */
export default async function TrialBalancePage({ searchParams }: PageProps<"/reports/trial-balance">) {
  const q = await searchParams;
  const at = await getReportAsOf(q);
  const asOf = at.asOf;
  const cmp = pickAsOfComparisons(q, asOf, at.ctx);
  const dates = [asOf, ...cmp.dates.map((d) => d.asOf)];
  const choices = await getReportDimensions();
  const { dims, labels: dimLabels } = pickDims(q, choices);
  const show = pickTbRows(q.rows);
  const codes = pickShowCodes(q.codes);
  const collapse = pickCollapse(q.collapse);
  const [results, settings] = await Promise.all([Promise.all(dates.map((d) => getTrialBalance(d, dims, show))), getCompanySettings().catch(() => null)]);
  // The company's currency: the debit and credit columns name it, beside an account's balance in its own (137).
  const base = settings?.base_currency;
  const rows = results[0];
  const all = results.every(Boolean) ? (results as NonNullable<(typeof results)[number]>[]) : null;
  const totals = (all ?? []).map((r) => trialTotals(r));
  const lines = all ? trialBalanceTree(all, collapse) : [];
  const parents = all ? parentCodes(trialBalanceTree(all)) : [];
  // Show foreign currency: an account kept in another currency, with that currency and its balance in it at the date.
  const fx = q.fx === "1";
  const prefs = { calendar: at.ctx.calendar, dateFormat: at.ctx.dateFormat ?? "DD/MM/YYYY" } as const;
  const compared = dates.length > 1;
  // Each account opens its ledger for the fiscal year up to this date.
  const from = resolveRange("this_fiscal_year", { ...at.ctx, today: asOf })?.from ?? asOf;
  const money = (v: string | null) => (v === null || v === "0.00" ? "" : formatAmount(v));
  const left = (codes ? 1 : 0) + 1 + (fx ? 1 : 0);

  // The page as it stands, for the file, the way back from a ledger, and the fold links.
  const options = { ...(show !== "all" ? { rows: show } : {}), ...(codes ? {} : { codes: "hide" }) };
  const params: Record<string, string | undefined> = { as_of: asOf, range: at.picked.preset, ...compareQuery(cmp.slots, null), ...(fx ? { fx: "1" } : {}), ...dims, ...options };
  const here = (c: typeof collapse) => {
    const v = collapseParam(c);
    return `/reports/trial-balance?${new URLSearchParams(Object.entries({ ...params, ...(v ? { collapse: v } : {}) }).filter(([, x]) => x) as [string, string][])}`;
  };
  const back = here(collapse);

  return (
    <>
      <PageTitle
        title={<>Trial balance {rows && (totals[0]?.balanced ? <Pill tone="good">Balanced</Pill> : <Pill tone="bad">Out of balance</Pill>)}</>}
        actions={<ExportLink report="trial-balance" params={{ ...params, collapse: collapseParam(collapse) }} />} />
      <AsOfFilter picked={at.picked} keep={q} fields={["compare", "fx", "rows", "codes", ...COMPARE_FIELDS, ...DIM_FIELDS]}>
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
        <DimensionFilter choices={choices} dims={dims} />
        <label className="flex h-[42px] items-center gap-2 text-sm"><input type="checkbox" name="fx" value="1" defaultChecked={fx} className="size-4" /> Show foreign currency</label>
        <CompareFilter slots={cmp.slots} diff="none" asOf />
      </AsOfFilter>
      {!rows || !all ? <p className="text-[14px] text-muted">Not available in the demo.</p> : (
        <Card className="!p-2" label="Trial balance">
          <div className="px-3 pt-3"><ReportHeader title="Trial balance" period={asOfLabel(asOf, at.ctx)}
            filters={[show === "active" ? "Accounts with activity" : show === "non_zero" ? "Accounts with a balance" : null,
              compared ? `Compared with ${cmp.dates.map((d) => d.label).join(", ")}` : null, ...dimLabels]} /><FilteredNote dims={dims} /></div>
          {parents.length > 0 && (
            <p className="flex gap-3 px-3 pb-2 text-[13px] font-semibold print:hidden">
              <Link href={here({ all: true, codes: new Set() })} className="text-primary hover:underline">Collapse all</Link>
              <Link href={here({ all: false, codes: new Set() })} className="text-primary hover:underline">Expand all</Link>
            </p>
          )}
          <div className="overflow-x-auto">
            <table className="tbl">
              <thead>
                {compared && <tr><th colSpan={left} />{dates.map((d) => <th key={d} colSpan={2} scope="colgroup" className="!text-center">{formatDate(d, prefs)}</th>)}</tr>}
                <tr>{codes && <th scope="col">Code</th>}<th scope="col">Account</th>{fx && <th scope="col" className="!text-right">Foreign balance</th>}{dates.map((d) => <Fragment key={d}><th scope="col" className="!text-right">{base ? `Debit (${base})` : "Debit"}</th><th scope="col" className="!text-right">{base ? `Credit (${base})` : "Credit"}</th></Fragment>)}</tr>
              </thead>
              <tbody>
                {lines.length === 0 && <tr><td colSpan={left + 2 * dates.length} className="text-muted">{show === "all" ? "No accounts yet." : "Nothing posted yet."}</td></tr>}
                {lines.map((l) => {
                  const total = l.kind === "total";
                  const own = !total && !l.folded;
                  // In the account's natural sign (a loan owed is positive), a folded or total line with its sub-accounts' (137).
                  const f = fx && rows && base ? trialForeign(rows, l) : null;
                  return (
                    <tr key={`${l.kind}-${l.account_id}`} className={total || l.folded ? "font-semibold" : ""}>
                      {codes && <td className="num">{total ? "" : l.code}</td>}
                      <td style={{ paddingInlineStart: `${12 + l.depth * 20}px` }}>
                        {total ? l.name : (
                          <span className="inline-flex items-baseline gap-1.5">
                            {l.parent && (
                              <Link href={here(toggleCollapse(collapse, l.code, parents))} className="text-muted hover:text-ink print:hidden"
                                aria-label={l.folded ? `Expand ${l.name}` : `Collapse ${l.name}`} title={l.folded ? "Show its sub-accounts" : "Fold into one line"}>
                                {l.folded ? "▸" : "▾"}
                              </Link>
                            )}
                            <Link href={`/reports/general-ledger?${new URLSearchParams({ account_id: l.account_id, from, to: asOf, range: "custom", ...(l.folded ? { subs: "1" } : {}) })}`} className="hover:underline">{l.name}</Link>
                          </span>
                        )}
                      </td>
                      {fx && <td className="text-right">{f && base ? <MoneyPair amount={f.amount} currency={f.currency} base={base} /> : ""}</td>}
                      {l.values.map((v, i) => (
                        <td key={i} className={`num text-right ${total ? "border-t border-line" : ""}`}>{money(v) && <Link className="hover:underline" title={own ? "See the transactions" : "See the transactions, its sub-accounts' too"}
                          href={ledgerHref({ code: l.code, to: dates[Math.floor(i / 2)], dims, back, subs: !own })}>{money(v)}</Link>}</td>
                      ))}
                    </tr>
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
