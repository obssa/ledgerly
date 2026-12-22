"use client";

import { useId, useState } from "react";
import Link from "@/components/Link";
import { whyChanged } from "@/app/(app)/assist/actions";
import { useDates } from "@/components/DatePrefs";
import type { AssistExplained, ExplainQuery } from "@/lib/api";
import type { Explanation, Part } from "@/lib/assist/narrative/words";
import { parse } from "@/lib/decimal";
import { formatAmount } from "@/lib/format";
import { sourceHref } from "@/lib/journal";
import { useAssist } from "./store";

/*
 * Explain, on a report: the report's own figures said in plain words (lib/assist/narrative), written on the server
 * from what the page already read, so pressing it calls nothing. Each figure keeps its link to the lines behind it. On
 * the profit and loss, an account that moved the profit can be asked Why?: then, and only then, assist/explain is
 * asked for the customers, suppliers and entries behind it. Shown only while the assistant is offered.
 */

const money = (v: string, sign = false) => {
  const s = formatAmount(v);
  return sign && parse(v) > 0n ? `+${s}` : s;
};

export function ExplainReport({ explanation, why }: {
  explanation: Explanation;
  /** The period (and the one compared) and what narrows the report, for Why? on a profit and loss row. */
  why?: Omit<ExplainQuery, "account_code">;
}) {
  const { offered } = useAssist();
  const { date: written } = useDates();
  const [open, setOpen] = useState(false);
  const [asked, setAsked] = useState<{ code: string; got: AssistExplained | null | "asking" } | null>(null);
  const panel = useId();
  if (!offered || explanation.sentences.length === 0) return null;

  const ask = (code: string) => {
    if (!why) return;
    setAsked({ code, got: "asking" });
    whyChanged({ ...why, account_code: code }).then((got) => setAsked((a) => (a?.code === code ? { code, got } : a))).catch(() => setAsked({ code, got: null }));
  };
  const part = (p: Part, i: number) => {
    if (typeof p === "string") return <span key={i}>{p}</span>;
    if ("date" in p) return <span key={i}>{written(p.date)}</span>;
    if ("percent" in p) return <span key={i} className="num">{p.percent.replace("-", "−")}%</span>;
    const text = money(p.amount, p.signed);
    return (
      <span key={i}>
        {p.href ? <Link href={p.href} className="num font-semibold text-brand hover:underline">{text}</Link> : <span className="num font-semibold">{text}</span>}
        {p.why && why && (
          <button type="button" className="ml-1 text-[12px] font-semibold text-brand underline-offset-2 hover:underline" aria-expanded={asked?.code === p.why}
            onClick={() => (asked?.code === p.why ? setAsked(null) : ask(p.why!))}>Why?</button>
        )}
      </span>
    );
  };

  return (
    <div className="mb-3 print:hidden" data-assist="explain">
      <button type="button" className="btn min-h-8 px-3 text-[13px]" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
        {open ? "Hide the explanation" : "Explain"}
      </button>
      {open && (
        <section id={panel} aria-label={`${explanation.report} explained`} className="mt-2 rounded-lg border border-line bg-brand-tint/40 p-3 text-[13.5px] leading-relaxed">
          <ul className="space-y-1.5">
            {explanation.sentences.map((s, i) => <li key={i}>{s.map(part)}</li>)}
          </ul>
          {asked && <Why asked={asked.got} written={written} />}
          <p className="mt-2 text-[12px] text-muted">Written from the figures on this report. Each figure opens the lines behind it.</p>
        </section>
      )}
    </div>
  );
}

function Why({ asked, written }: { asked: AssistExplained | null | "asking"; written: (iso: string) => string }) {
  if (asked === "asking") return <p role="status" className="mt-2 text-[12.5px] text-muted">Looking at the lines…</p>;
  if (asked === null) return <p role="status" className="mt-2 text-[12.5px] text-muted">This could not be looked up. Open the figure to see its lines.</p>;
  const compared = asked.change !== null;
  return (
    <div role="status" className="mt-2 rounded-md border border-line bg-surface p-2.5 text-[12.5px]">
      <p className="font-semibold">{asked.account.code} {asked.account.name}: {money(asked.current)}{compared ? `, ${money(asked.change!, true)} on the period compared` : ""}</p>
      {asked.contacts.length > 0 && (
        <>
          <p className="mt-1.5 text-muted">{compared ? "Who moved it most" : "Who it is from"}</p>
          <ul className="mt-0.5 space-y-0.5">
            {asked.contacts.map((c) => (
              <li key={c.id ?? "none"}>{c.name ?? "No customer or supplier"}: <span className="num">{money(c.current)}</span>
                {compared && <span className="num text-muted"> ({money(c.change!, true)})</span>}</li>
            ))}
            {asked.others && <li className="text-muted">{asked.others.count} others: <span className="num">{money(asked.others.current)}</span>
              {compared && <span className="num"> ({money(asked.others.change!, true)})</span>}</li>}
          </ul>
        </>
      )}
      {asked.entries.length > 0 && (
        <>
          <p className="mt-1.5 text-muted">The largest entries in the period</p>
          <ul className="mt-0.5 space-y-0.5">
            {asked.entries.map((e) => {
              const href = sourceHref(e.source, e.entry_id);
              return (
                <li key={e.entry_id}>
                  {href ? <Link href={href} className="font-semibold text-brand hover:underline">{e.label}</Link> : e.label} · {written(e.date)}
                  {e.contact ? ` · ${e.contact}` : ""} · <span className="num">{money(e.amount)}</span>{e.memo ? <span className="text-muted"> · {e.memo}</span> : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
