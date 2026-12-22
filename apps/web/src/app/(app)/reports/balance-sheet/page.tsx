import { ReportFooter, ReportHeader } from "@/components/ReportHeader";
import { ledgerHref } from "@/lib/drill";
import { Card, PageTitle, Pill } from "@/components/ui";
import { AsOfFilter } from "@/components/DateRangeFilter";
import { CompareFilter } from "@/components/CompareFilter";
import { CompareTable } from "@/components/CompareTable";
import { asOfLabel } from "@/lib/periods";
import { COMPARE_FIELDS, compareQuery, pickAsOfComparisons, pickDiff } from "@/lib/compare";
import { balanceSheetFolds, balanceSheetLines } from "@/lib/compareLines";
import { TB_ROWS, collapseParam, pickCollapse, pickShowCodes, pickTbRows } from "@/lib/trialTree";
import { foldUnion } from "@/lib/fold";
import { FoldAll, FoldInput } from "@/components/Fold";
import { formatDate } from "@/lib/dates";
import { getBalanceSheet, getCompanySettings, getReportAsOf, getReportDimensions } from "@/lib/data";
import { formatAmount } from "@/lib/format";
import { MoneyPair } from "@/components/MoneyPair";
import { sheetForeign } from "@/lib/moneyPair";
import { ExportLink, ReportsNav } from "../ReportsNav";
import { DimensionFilter, FilteredNote } from "@/components/DimensionFilter";
import { DIM_FIELDS, pickDims } from "@/lib/dims";
import { ExplainReport } from "@/components/assist/ExplainReport";
import { explainBalanceSheet } from "@/lib/assist/narrative/statements";

export const metadata = { title: "Balance sheet" };

/**
 * Module 10: the balance sheet at a date, with Assets = Liabilities + Equity checked and any difference shown, compared
 * with up to three other dates (a month, a quarter, a year or two years earlier in the company's calendar, any preset
 * or a date of the reader's own), with the change and % change against the first. Accounts sit in the standard groups
 * (current and fixed assets, current and long-term liabilities, equity), each sub-account under its parent; every
 * account is listed by default, nil ones too (Rows), and any group or parent folds into one line, kept in the address
 * so the page prints and downloads as seen. An amount opens its transactions; a parent's total, its sub-accounts' too.
 */
export default async function BalanceSheetPage({ searchParams }: PageProps<"/reports/balance-sheet">) {
  const q = await searchParams;
  const at = await getReportAsOf(q);
  const asOf = at.asOf;
  const cmp = pickAsOfComparisons(q, asOf, at.ctx);
  // Older links: pct=1 asked for % change.
  const diff = pickDiff(q, q.pct === "1" ? "pct" : "none");
  // The Filter by class or location, read before the statements it filters.
  const choices = await getReportDimensions();
  const { dims, labels: dimLabels } = pickDims(q, choices);
  const show = pickTbRows(q.rows);
  const codes = pickShowCodes(q.codes);
  const collapse = pickCollapse(q.collapse);
  const [results, settings] = await Promise.all([Promise.all([asOf, ...cmp.dates.map((d) => d.asOf)].map((d) => getBalanceSheet(d, dims, show))), getCompanySettings()]);
  const bs = results[0];
  const cur = settings.base_currency;
  const shown = results.every(Boolean) ? (results as NonNullable<(typeof results)[number]>[]) : null;
  const headers = [formatDate(asOf, { calendar: at.ctx.calendar, dateFormat: at.ctx.dateFormat ?? "DD/MM/YYYY" }), ...cmp.dates.map((d) => d.label)];
  // Show foreign currency: beside an account kept in another currency, its balance in that currency.
  const fx = q.fx === "1";
  // Each account with its parent, so a folded main account and a main account's total carry its sub-accounts' foreign balance too.
  const foreign = bs?.accounts ?? (bs ? [...bs.sections.assets, ...bs.sections.liabilities, ...bs.sections.equity] : [])
    .map((r) => ({ ...r, account_id: r.code, parent_id: null }));
  const params: Record<string, string | undefined> = { as_of: asOf, range: at.picked.preset, ...compareQuery(cmp.slots, diff), ...(fx ? { fx: "1" } : {}), ...dims,
    ...(show !== "all" ? { rows: show } : {}), ...(codes ? {} : { codes: "hide" }) };
  // Every line the sheet can show, folded or open: the ▸/▾ fold in place (components/Fold.tsx).
  const folding = shown ? foldUnion((c) => balanceSheetLines(shown, c), (l) => `${l.key}${l.fold?.folded ? ":folded" : ""}`, (l) => l.fold) : [];
  const lines = folding.map((f) => f.line);
  const folds = shown ? balanceSheetFolds(balanceSheetLines(shown)) : [];
  // The sheet as opened, for the way back from a ledger (its links then follow what is folded now).
  const here = `/reports/balance-sheet?${new URLSearchParams(Object.entries({ ...params, ...(collapseParam(collapse) ? { collapse: collapseParam(collapse) } : {}) }).filter(([, x]) => x) as [string, string][])}`;

  return (
    <>
      <PageTitle title="Balance sheet" actions={<ExportLink report="balance-sheet" params={{ ...params, collapse: collapseParam(collapse) }} />} />
      <AsOfFilter picked={at.picked} keep={q} fields={["compare", "pct", "fx", "rows", "codes", "collapse", ...COMPARE_FIELDS, ...DIM_FIELDS]}>
        <FoldInput initial={collapseParam(collapse)} />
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
        <CompareFilter slots={cmp.slots} diff={diff} asOf />
      </AsOfFilter>
      <div className="flex flex-wrap items-start gap-4">
        <ReportsNav current="/reports/balance-sheet" />
        {!bs || !shown ? <p className="text-[14px] text-muted">Not available in the demo, or for your role.</p> : (
          <Card className="min-w-0 flex-[4_1_560px]" label="Balance sheet">
            {/* The header across the whole card, the logo and names centred; the check and the folding under it. */}
            <ReportHeader title="Balance sheet" period={asOfLabel(asOf, at.ctx)}
              filters={[show === "active" ? "Accounts with activity" : show === "non_zero" ? "Accounts with a balance" : null,
                cmp.dates.length ? `Compared with ${cmp.dates.map((d) => asOfLabel(d.asOf, at.ctx).replace(/^As of /, "")).join(", ")}` : null, ...dimLabels]} />
            <div data-assist="balance-check" className="mb-3 flex flex-wrap items-center justify-center gap-3">
              <FilteredNote dims={dims} />
              {bs.equation.balanced ? <Pill tone="good">Assets = Liabilities + Equity</Pill> : <Pill tone="bad">Out by {formatAmount(bs.equation.difference, cur)}</Pill>}
              {folds.length > 0 && <FoldAll />}
            </div>
            <ExplainReport explanation={explainBalanceSheet({ sheet: bs, asOf, previous: shown[1] ?? null,
              previousLabel: cmp.dates[0] ? asOfLabel(cmp.dates[0].asOf, at.ctx).replace(/^As of /, "") : null,
              href: (code) => ledgerHref({ code, to: asOf, dims, back: here }) })} />
            <CompareTable lines={lines} headers={headers} diff={diff} codes={codes} folding={{ lines: folding, collapse }}
              href={(l, i) => l.code ? ledgerHref({ code: l.code, to: i === 0 ? asOf : cmp.dates[i - 1]?.asOf, dims, back: here, subs: l.subs }) : null}
              extra={fx ? { header: "Foreign balance", value: (l) => { const f = sheetForeign(foreign, l); return f ? <MoneyPair amount={f.amount} currency={f.currency} base={cur} /> : ""; } } : undefined} />
            <ReportFooter currency={cur} />
          </Card>
        )}
      </div>
    </>
  );
}
