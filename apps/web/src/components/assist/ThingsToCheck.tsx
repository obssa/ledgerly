"use client";

import { useEffect, useState } from "react";
import { checkBeforeSaving, type CheckedForm } from "@/app/(app)/assist/actions";
import { useDates } from "@/components/DatePrefs";
import type { CheckFinding, CheckValues } from "@/lib/api";
import { useAssist } from "./store";
import { groupAmount } from "@/lib/amountFormat";

/*
 * Things to check, above a form's save buttons: what the company's own books say looks out of the ordinary in it (the
 * same bill twice, a date in a closed period, an amount far from this supplier's usual...), each with why it is said.
 * Asked for once the form has settled (WAIT after the last change) and only after the person changed something, so
 * opening a form asks nothing. It never stops a save, and saving checks everything again as always.
 */

const WAIT = 900;
const ISO = /\b(\d{4}-\d{2}-\d{2})\b/g;
/** An amount the API writes plainly ("45000.00"), shown grouped as the forms show it ("45,000.00"). */
const AMOUNT = /(?<![\d.,])\d{4,}\.\d{2}(?!\d)/g;

export function ThingsToCheck({ form, values }: {
  form: CheckedForm;
  /** What the form holds, or null while there is nothing to check yet (nothing changed, no date). */
  values: CheckValues | null;
}) {
  const { offered } = useAssist();
  const { date: written } = useDates();
  const key = values ? JSON.stringify(values) : "";
  const [got, setGot] = useState<{ key: string; found: CheckFinding[] } | null>(null);

  useEffect(() => {
    if (!offered || key === "") return;
    let gone = false;
    const timer = setTimeout(() => {
      checkBeforeSaving(form, JSON.parse(key) as CheckValues).then((found) => {
        if (!gone && found) setGot({ key, found });
      }).catch(() => undefined);
    }, WAIT);
    return () => { gone = true; clearTimeout(timer); };
  }, [offered, form, key]);

  // What was found for the form as it stood a moment ago stays shown until the new answer comes, so it does not flicker.
  const found = got?.found ?? [];
  if (!offered || key === "" || found.length === 0) return null;
  const dated = (text: string) => text.replace(ISO, (iso) => written(iso)).replace(AMOUNT, (n) => groupAmount(n));

  return (
    <section aria-label="Things to check" data-assist="checks" aria-live="polite" className="mb-3 rounded-lg border border-warn/40 bg-warn-tint/40 p-3 text-[13px]">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Things to check</p>
      <ul className="mt-1.5 space-y-1.5">
        {found.map((f, i) => (
          <li key={`${f.check}-${i}`}>
            <span>{dated(f.message)}</span>
            <span className="block text-[12.5px] text-muted">{dated(f.reason)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-1.5 text-[12px] text-muted">From your books. You can still save.</p>
    </section>
  );
}
