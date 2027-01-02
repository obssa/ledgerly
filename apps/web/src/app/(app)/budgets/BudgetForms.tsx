"use client";

import { ActionForm } from "@/components/ActionForm";
import { useAssist } from "@/components/assist/store";
import { useStateDraft } from "@/components/FormDrafts";
import { useActionState, useMemo, useState } from "react";
import { groupAmount } from "@/lib/amountFormat";
import type { Account, Budget, BudgetSummary, FiscalYearOption } from "@/lib/api";
import type { FormState } from "@/lib/forms";
import { formatAmount } from "@/lib/format";
import { createBudget, deleteBudget, saveBudget } from "./actions";
import { Cur } from "@/components/CompanyCurrency";
import { MoneyInput } from "@/components/MoneyInput";

function Message({ state }: { state: FormState | undefined }) {
  if (state?.error) return <p role="alert" className="mb-2 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>;
  if (state?.notice) return <p role="status" className="mb-2 rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">{state.notice}</p>;
  return null;
}

/** The assistant's drafts (step 9): the API makes the amounts from the books; the person checks them in the grid. */
const DRAFTS = ["grow", "average", "target"];
const DRAFT_HINT: Record<string, string> = {
  grow: "Each amount of the year before, period for period, plus the percentage.",
  average: "Each account's total of the twelve months that have ended, spread evenly over the year.",
  target: "The year before, period for period, scaled so income comes to your target.",
};

const SUBDIVIDE: [string, string][] = [["none", "Not subdivided"], ["location", "Location"], ["class", "Class"], ["project", "Project"]];

/**
 * Add budget: a name, the fiscal year (this year by default), whether it is subdivided by location, class or
 * project, and what it starts from: nothing, last year's actual figures period for period, or another budget's amounts.
 */
export function NewBudget({ years, budgets }: { years: FiscalYearOption[]; budgets: BudgetSummary[] }) {
  const [state, action, pending] = useActionState(createBudget, undefined);
  const [prefill, setPrefill] = useState("none");
  const { offered } = useAssist();
  const [year, setYear] = useState(years[1]?.start ?? years[0]?.start ?? "");
  const bad = (n: string) => Boolean(state?.fields?.[n]);
  const before = years[years.findIndex((y) => y.start === year) - 1]?.label;

  return (
    <ActionForm action={action} state={state} pending={pending} className="grid gap-3">
      <Message state={state} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(200px,100%),1fr))] gap-3">
        <div>
          <label className="field-label" htmlFor="budget-name">Name</label>
          <input className={`field ${bad("name") ? "!border-bad" : ""}`} id="budget-name" name="name" maxLength={100} required placeholder={`Budget ${years[1]?.label ?? ""}`.trim()} />
        </div>
        <div>
          <label className="field-label" htmlFor="budget-year">Fiscal year</label>
          <select className={`field ${bad("fiscal_year_start") ? "!border-bad" : ""}`} id="budget-year" name="fiscal_year_start" value={year} onChange={(e) => setYear(e.target.value)} required>
            {years.map((y) => <option key={y.start} value={y.start}>{y.label}</option>)}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="budget-subdivide">Subdivide by</label>
          <select className={`field ${bad("subdivide") ? "!border-bad" : ""}`} id="budget-subdivide" name="subdivide" defaultValue="none" aria-describedby="budget-subdivide-hint">
            {SUBDIVIDE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
          <p id="budget-subdivide-hint" className="mt-1 text-[12px] text-muted">A budget for each location, class or project, entered one at a time.</p>
        </div>
        <div>
          <label className="field-label" htmlFor="budget-prefill">Start from</label>
          <select className="field" id="budget-prefill" name="prefill" value={prefill} onChange={(e) => setPrefill(e.target.value)}>
            <option value="none">Nothing (enter the amounts)</option>
            <option value="actuals">{before ? `Actual figures of ${before}` : "Last year's actual figures"}</option>
            {budgets.length > 0 && <option value="budget">A copy of another budget</option>}
            {offered && (
              <optgroup label="Draft it for me">
                <option value="grow">{before ? `${before} plus a percentage` : "Last year plus a percentage"}</option>
                <option value="average">The average of the last twelve months</option>
                <option value="target">{before ? `${before}'s shape, scaled to an income target` : "Last year's shape, scaled to an income target"}</option>
              </optgroup>
            )}
          </select>
          {DRAFTS.includes(prefill) && <p id="budget-draft-hint" className="mt-1 text-[12px] text-muted">{DRAFT_HINT[prefill]} Check the amounts on the next page and change any of them.</p>}
        </div>
        {prefill === "grow" && (
          <div>
            <label className="field-label" htmlFor="budget-change">Change, %</label>
            <input className={`field ${bad("change_percent") ? "!border-bad" : ""}`} id="budget-change" name="change_percent" inputMode="decimal" required
              pattern="-?\d{1,4}([.]\d{1,2})?%?" placeholder="10" aria-describedby="budget-change-hint" />
            <p id="budget-change-hint" className="mt-1 text-[12px] text-muted">On every account; a minus for less, such as -5.</p>
          </div>
        )}
        {prefill === "target" && (
          <div>
            <label className="field-label" htmlFor="budget-target">Income for the year</label>
            <MoneyInput className={bad("target_income") ? "!border-bad" : ""} id="budget-target" name="target_income" required
 pattern="[\d,]{1,19}([.]\d{1,2})?" aria-describedby="budget-target-hint" />
            <p id="budget-target-hint" className="mt-1 text-[12px] text-muted">Costs move by the same factor, so the margin stays as it was.</p>
          </div>
        )}
        {prefill === "budget" && (
          <div>
            <label className="field-label" htmlFor="budget-from">Budget to copy</label>
            <select className={`field ${bad("from_budget_id") ? "!border-bad" : ""}`} id="budget-from" name="from_budget_id" required>
              {budgets.map((b) => <option key={b.id} value={b.id}>{b.name.includes(b.year) ? b.name : `${b.name} (${b.year})`}</option>)}
            </select>
          </div>
        )}
      </div>
      <div><button type="submit" className="btn btn-primary" disabled={pending}>{pending ? "Creating…" : "Create budget"}</button></div>
    </ActionForm>
  );
}

/** Delete a budget, after a second click: it posts nothing, but its amounts are gone (the audit log keeps its totals). */
export function DeleteBudget({ id, name }: { id: string; name: string }) {
  const [state, action, pending] = useActionState(deleteBudget, undefined);
  const [asking, setAsking] = useState(false);
  if (!asking) return <button type="button" className="btn !px-2 !py-1 text-[13px]" onClick={() => setAsking(true)}>Delete</button>;
  return (
    <ActionForm action={action} state={state} pending={pending} draft={false} className="flex flex-wrap items-center gap-1">
      <input type="hidden" name="id" value={id} />
      <span className="text-[13px]">Delete {name}?</span>
      <button type="submit" className="btn !px-2 !py-1 text-[13px] !text-bad" disabled={pending}>{pending ? "Deleting…" : "Yes, delete"}</button>
      <button type="button" className="btn !px-2 !py-1 text-[13px]" onClick={() => setAsking(false)}>Cancel</button>
      {state?.error && <p role="alert" className="w-full text-[12px] text-bad">{state.error}</p>}
    </ActionForm>
  );
}

/** "1,200.5" → 120050 (cents); "" → 0; null when it is not an amount with at most two decimals. */
function cents(value: string): bigint | null {
  const v = value.replace(/[,\s]/g, "");
  if (v === "") return BigInt(0);
  if (!/^-?\d{1,15}(\.\d{0,2})?$/.test(v)) return null;
  const [whole, frac = ""] = v.replace("-", "").split(".");
  const n = BigInt(whole) * BigInt(100) + BigInt((frac + "00").slice(0, 2));
  return v.startsWith("-") ? -n : n;
}

const money = (n: bigint) => formatAmount(n);
const SECTIONS: [string, string][] = [["income", "Income"], ["cost_of_sales", "Cost of sales"], ["expenses", "Expenses"]];
const sectionOf = (a: Account) => (a.type === "income" ? "income" : a.subtype === "cogs" ? "cost_of_sales" : "expenses");
const twelve = () => Array.from({ length: 12 }, () => "");

/**
 * The budget grid: a row per income and expense account, a column per period of the fiscal year, totals per
 * row, per section and net income as amounts are typed. "Copy across" copies the amount last typed in a row (or, if none
 * was typed since the page opened, its first amount) into every later period of the row.
 * What is typed is kept in this browser until it is saved; saving replaces the amounts of this budget (or of the
 * location, class or project being edited).
 */
export function BudgetGrid({ budget, accounts, dimensionId, dimensionName }: { budget: Budget; accounts: Account[]; dimensionId: string | null; dimensionName?: string }) {
  const [state, action, pending] = useActionState(saveBudget, undefined);
  const start = useMemo(() => {
    const out: Record<string, string[]> = {};
    for (const l of budget.lines) {
      if ((l.dimension_id ?? null) !== dimensionId) continue;
      out[l.account_id] = l.amounts.map((v) => groupAmount(v));   // "1,200.00", as typed amounts show
    }
    return out;
  }, [budget.lines, dimensionId]);
  const [rows, setRows] = useState<Record<string, string[]>>(start);
  const kept = useStateDraft(`budget-${budget.id}-${dimensionId ?? "all"}`, rows, setRows, budget.can.manage);
  const [onlyFilled, setOnlyFilled] = useState(false);
  const [lastEdited, setLastEdited] = useState<Record<string, number>>({});
  const manage = budget.can.manage;

  const set = (accountId: string, i: number, value: string) => {
    setLastEdited((e) => ({ ...e, [accountId]: i }));
    setRows((r) => {
      const next = [...(r[accountId] ?? twelve())];
      next[i] = value;
      return { ...r, [accountId]: next };
    });
  };
  // Copy across: the amount last typed in the row (else its first) into every later period.
  const copyAcross = (accountId: string) => setRows((r) => {
    const cur = r[accountId] ?? twelve();
    const from = lastEdited[accountId] ?? cur.findIndex((v) => v.trim() !== "");
    if (from < 0 || cur[from].trim() === "") return r;
    return { ...r, [accountId]: cur.map((v, i) => (i > from ? cur[from] : v)) };
  });

  const bySection = SECTIONS.map(([key, label]) => ({
    key, label,
    accounts: accounts.filter((a) => sectionOf(a) === key && (!onlyFilled || (rows[a.id] ?? []).some((v) => v.trim() !== ""))),
  }));
  const sum = (ids: string[], i: number | null) => ids.reduce((t, id) => {
    const vals = rows[id] ?? [];
    const pick = i === null ? vals : [vals[i] ?? ""];
    return t + pick.reduce((s, v) => s + (cents(v ?? "") ?? BigInt(0)), BigInt(0));
  }, BigInt(0));
  const ids = (key: string) => accounts.filter((a) => sectionOf(a) === key).map((a) => a.id);
  const net = (i: number | null) => sum(ids("income"), i) - sum(ids("cost_of_sales"), i) - sum(ids("expenses"), i);
  const invalid = Object.values(rows).some((vals) => vals.some((v) => cents(v) === null));
  const lines = Object.entries(rows).filter(([, vals]) => vals.some((v) => v.trim() !== "")).map(([account_id, amounts]) => ({ account_id, amounts }));
  const short = (label: string) => label.replace(/ and Pagume/, "+P").replace(/^(\S{3})\S*\s(\d{2})?(\d{2})$/, "$1 $3");

  return (
    <ActionForm action={action} state={state} pending={pending} drafts={[kept]} resetOnSuccess={false} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <Message state={state?.error ? state : undefined} />
      <input type="hidden" name="id" value={budget.id} />
      {dimensionId && <input type="hidden" name="dimension_id" value={dimensionId} />}
      <input type="hidden" name="lines" value={JSON.stringify(lines)} />
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[240px]">
          <label className="field-label" htmlFor="budget-name">Name</label>
          <input className={`field ${state?.fields?.name ? "!border-bad" : ""}`} id="budget-name" name="name" maxLength={100} required defaultValue={budget.name} readOnly={!manage} />
        </div>
        <label className="flex items-center gap-2 pb-2 text-[13px]">
          <input type="checkbox" checked={onlyFilled} onChange={(e) => setOnlyFilled(e.target.checked)} /> Only accounts with amounts
        </label>
      </div>
      <div className="relative overflow-x-auto rounded-[10px] border border-line">
        <table className="tbl min-w-[1720px] text-[13px]" aria-label={`Budget amounts${dimensionName ? ` for ${dimensionName}` : ""}`}>
          <thead>
            <tr>
              <th scope="col" className="min-w-[220px]">Account</th>
              {budget.periods.map((p) => <th key={p.number} scope="col" className="!text-right" title={p.label}>{short(p.label)}</th>)}
              <th scope="col" className="!text-right">Total<Cur /></th>
              {manage && <th scope="col"><span className="sr-only">Row tools</span></th>}
            </tr>
          </thead>
          {bySection.map((s) => (
            <tbody key={s.key}>
              <tr><td colSpan={15} className="pt-3 font-bold"><span className="sticky left-3">{s.label}</span></td></tr>
              {s.accounts.length === 0 && <tr><td colSpan={15} className="text-muted">{onlyFilled ? "No amounts." : "No accounts of this kind in the chart."}</td></tr>}
              {s.accounts.map((a) => {
                const vals = rows[a.id] ?? twelve();
                return (
                  <tr key={a.id}>
                    <td className="sticky left-0 z-10 bg-surface"><span className="num text-muted">{a.code}</span> {a.name}{!a.is_active && <span className="text-muted"> (archived)</span>}</td>
                    {vals.map((v, i) => (
                      <td key={i} className="!px-1">
                        <input className={`field !min-h-0 !px-2 !py-1 text-right num ${cents(v) === null ? "!border-bad" : ""}`} inputMode="decimal" value={v} readOnly={!manage}
                          aria-label={`${a.name}, ${budget.periods[i]?.label ?? ""}`} aria-invalid={cents(v) === null || undefined}
                          onChange={(e) => set(a.id, i, e.target.value)} />
                      </td>
                    ))}
                    <td className="num text-right font-semibold">{money(sum([a.id], null))}</td>
                    {manage && <td><button type="button" className="btn !px-2 !py-0.5 text-[12px]" onClick={() => copyAcross(a.id)}
                      title="Copy the amount you last typed in this row into every later period (if you have typed none, the row's first amount)"
                      aria-label={`Copy across, ${a.name}`}>Copy across</button></td>}
                  </tr>
                );
              })}
              <tr className="border-t-2 border-ink font-semibold">
                <td className="sticky left-0 z-10 bg-surface">Total {s.label.toLowerCase()}</td>
                {budget.periods.map((p, i) => <td key={p.number} className="num text-right">{money(sum(ids(s.key), i))}</td>)}
                <td className="num text-right">{money(sum(ids(s.key), null))}</td>
                {manage && <td />}
              </tr>
            </tbody>
          ))}
          <tfoot>
            <tr className="border-t-2 border-ink font-bold">
              <td className="sticky left-0 z-10 bg-surface">Net income</td>
              {budget.periods.map((p, i) => <td key={p.number} className={`num text-right ${net(i) < BigInt(0) ? "text-bad" : ""}`}>{money(net(i))}</td>)}
              <td className={`num text-right ${net(null) < BigInt(0) ? "text-bad" : ""}`}>{money(net(null))}</td>
              {manage && <td />}
            </tr>
          </tfoot>
        </table>
      </div>
      {manage && (
        <div data-sticky-actions className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-line bg-surface py-3">
          <button type="submit" className="btn btn-primary" disabled={pending || invalid}>{pending ? "Saving…" : "Save budget"}</button>
          {invalid && <span role="alert" className="text-[13px] text-bad">An amount is not a number with at most two decimals.</span>}
          {state?.notice && <span role="status" className="text-[13px] font-semibold text-good">{state.notice}</span>}
          <span className="text-[13px] text-muted">Income and expenses as positive amounts. A budget posts nothing to the books.</span>
        </div>
      )}
    </ActionForm>
  );
}
