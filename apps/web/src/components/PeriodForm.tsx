"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { DateInput } from "./DateInput";
import { resolveAsOf, resolveRange, type AsOfPreset, type PeriodContext, type RangePreset } from "@/lib/periods";

type Option = { key: string; label: string; group?: string };

/**
 * A report's period as QuickBooks' works: picking a preset fills its dates at once (in the company's calendar);
 * typing or picking a date makes it Custom; a Custom period with no date, or ending before it starts, is not sent.
 * Still a plain GET form underneath (the server reads it the same way without JavaScript, lib/periodParams.ts).
 */
export function PeriodForm({ kind, options, picked, ctx, label, button, kept, children }: {
  kind: "range" | "as_of";
  options: Option[];
  picked: { preset: string; from?: string | null; to?: string | null; asOf?: string };
  ctx: PeriodContext;
  label: string;
  button: string;
  /** The page's other choices, as hidden fields. */
  kept?: ReactNode;
  children?: ReactNode;
}) {
  const [preset, setPreset] = useState(picked.preset);
  const [from, setFrom] = useState(picked.from ?? "");
  const [to, setTo] = useState(kind === "as_of" ? picked.asOf ?? "" : picked.to ?? "");
  const [problem, setProblem] = useState<string | null>(null);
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
  const check = (e: FormEvent<HTMLFormElement>) => {
    const custom = preset === "custom";
    if (custom && kind === "range" && !from && !to) {
      e.preventDefault();
      setProblem("Enter a From or To date for a custom period, or pick a period.");
    } else if (custom && kind === "as_of" && !to) {
      e.preventDefault();
      setProblem("Enter the date, or pick one of the dates in the list.");
    } else if (kind === "range" && from && to && to < from) {
      e.preventDefault();
      setProblem("The period ends before it starts: change From or To.");
    }
  };

  return (
    <form className="mb-4 flex flex-wrap items-end gap-2.5 print:hidden" aria-label={label} onSubmit={check} noValidate>
      {kept}
      <input type="hidden" name="shown" value={picked.preset} />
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
      {children}
      <button type="submit" className="btn">{button}</button>
      {problem && <p role="alert" className="basis-full text-[13px] font-semibold text-bad">{problem}</p>}
    </form>
  );
}
