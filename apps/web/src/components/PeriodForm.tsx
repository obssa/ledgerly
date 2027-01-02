"use client";

import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { DateInput } from "./DateInput";
import { BarPanel, PANEL_ROW } from "./report/BarPanel";
import { formatDay, rangeLabel, resolveAsOf, resolveRange, type AsOfPreset, type PeriodContext, type RangePreset } from "@/lib/periods";

type Option = { key: string; label: string; group?: string };

/**
 * A page's period. Picking a preset fills its dates at once (in the company's calendar); typing or picking a date
 * makes it Custom; a Custom period with no date, or ending before it starts, is not sent, and the form says why.
 * A plain GET form underneath (the server reads it the same way without JavaScript, lib/periodParams.ts).
 *
 * `bar`: the form stands in a report's toolbar (components/report/ReportBar). The period is the toolbar's first
 * button: it says the period the page shows ("Period · This fiscal year to date") and opens the panel where it is
 * changed; every child is a panel with a Run report of its own (Compare, Filter, View) or a list's search (BarSearch),
 * and a refused period opens
 * the period's panel whichever button was pressed. Without `bar` the fields stand in a row that ends with the form's
 * button, and the children are fields of that row.
 */
export function PeriodForm({ kind, options, picked, ctx, label, button, kept, bar = false, children }: {
  kind: "range" | "as_of";
  options: Option[];
  picked: { preset: string; from?: string | null; to?: string | null; asOf?: string };
  ctx: PeriodContext;
  label: string;
  button: string;
  /** The page's other choices, as hidden fields. */
  kept?: ReactNode;
  bar?: boolean;
  children?: ReactNode;
}) {
  const [preset, setPreset] = useState(picked.preset);
  const [from, setFrom] = useState(picked.from ?? "");
  const [to, setTo] = useState(kind === "as_of" ? picked.asOf ?? "" : picked.to ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const panel = useRef<HTMLDetailsElement>(null);
  const groups = [...new Set(options.map((o) => o.group ?? ""))];

  const choose = (p: string) => {
    setPreset(p);
    setProblem(null);
    if (p === "custom") return;   // the dates shown stay, to be changed
    if (kind === "as_of") {
      setTo(resolveAsOf(p as AsOfPreset, ctx) ?? "");
      return;
    }
    const r = resolveRange(p as RangePreset, ctx);
    setFrom(r?.from ?? "");
    setTo(r?.to ?? "");
  };
  const typed = (which: "from" | "to") => (iso: string) => {
    if (which === "from") setFrom(iso);
    else setTo(iso);
    setPreset("custom");
    setProblem(null);
  };
  const refuse = (e: FormEvent<HTMLFormElement>, why: string) => {
    e.preventDefault();
    setProblem(why);
    if (panel.current) panel.current.open = true;   // the reason is in the period's panel, whichever panel's button was pressed
  };
  const check = (e: FormEvent<HTMLFormElement>) => {
    const custom = preset === "custom";
    if (custom && kind === "range" && !from && !to) refuse(e, "Enter a From or To date for a custom period, or pick a period.");
    else if (custom && kind === "as_of" && !to) refuse(e, "Enter the date, or pick one of the dates in the list.");
    else if (kind === "range" && from && to && to < from) refuse(e, "The period ends before it starts: change From or To.");
  };

  // The button says the period the page shows now, not one chosen in the panel and not yet run.
  const named = options.find((o) => o.key === picked.preset)?.label;
  const said = picked.preset !== "custom" && named ? named
    : kind === "as_of" ? (picked.asOf ? formatDay(picked.asOf, ctx) : "Custom")
      : picked.from || picked.to ? rangeLabel({ from: picked.from ?? null, to: picked.to ?? null }, ctx) : "Custom";

  const fields = (
    <>
      <div>
        <label className="field-label" htmlFor="range">{label}</label>
        <select className="field" id="range" name="range" value={preset} onChange={(e) => choose(e.target.value)}>
          {groups.map((g) => {
            const list = options.filter((o) => (o.group ?? "") === g).map((o) => <option key={o.key} value={o.key}>{o.label}</option>);
            return g ? <optgroup key={g} label={g}>{list}</optgroup> : list;
          })}
        </select>
      </div>
      {kind === "range" ? (
        <>
          <div><label className="field-label" htmlFor="from">From</label><DateInput plain className="field !w-[150px]" id="from" name="from" value={from} onValue={typed("from")} /></div>
          <div><label className="field-label" htmlFor="to">To</label><DateInput plain className="field !w-[150px]" id="to" name="to" value={to} onValue={typed("to")} /></div>
        </>
      ) : (
        <div><label className="field-label" htmlFor="as_of">Date</label><DateInput plain className="field !w-[150px]" id="as_of" name="as_of" value={to} onValue={typed("to")} /></div>
      )}
    </>
  );

  if (!bar) {
    return (
      <form data-period-form="" aria-label={label} onSubmit={check} noValidate>
        {kept}
        <input type="hidden" name="shown" value={picked.preset} />
        {fields}
        {children}
        <button type="submit" className="btn">{button}</button>
        {problem && <p role="alert" className="basis-full text-[13px] font-semibold text-bad">{problem}</p>}
      </form>
    );
  }
  return (
    <form data-period-form="" aria-label={label} onSubmit={check} noValidate>
      {kept}
      <input type="hidden" name="shown" value={picked.preset} />
      <BarPanel label={kind === "range" ? "Period" : "As of"} value={said} assist="report-period" run={button} detailsRef={panel}>
        <div className={PANEL_ROW}>{fields}</div>
        {problem && <p role="alert" className="mt-2 text-[13px] font-semibold text-bad">{problem}</p>}
      </BarPanel>
      {children}
    </form>
  );
}
