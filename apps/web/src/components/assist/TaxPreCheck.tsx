"use client";

import Link from "@/components/Link";
import { useDates } from "@/components/DatePrefs";
import type { TaxPreFinding } from "@/lib/api";
import { readable } from "@/lib/assist/wording";

/**
 * Before filing, above the worksheet: what the assistant found worth a look in the period's documents (VAT claimed
 * without the supplier's TIN, sales at 0% or exempt, drafts dated in the period, payments with nothing withheld).
 * Read with the worksheet, so it costs no call; it blocks nothing. A finding that rests on a country rule says so.
 */
export function TaxPreCheck({ check }: { check: { findings: TaxPreFinding[]; adviser: string } }) {
  const { date } = useDates();
  if (check.findings.length === 0) return null;
  return (
    <section aria-label="Before you file" data-assist="tax-pre-check" className="mb-4 max-w-[900px] rounded-lg border border-warn/40 bg-warn-tint/40 p-3 text-[13px]">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-muted">Before you file</p>
      <ul className="mt-1.5 space-y-2.5">
        {check.findings.map((f) => (
          <li key={f.key}>
            <span className="font-semibold">{readable(f.message, date)}</span>
            <span className="block text-[12.5px] text-muted">{readable(f.reason, date)}{f.adviser ? ` ${check.adviser}` : ""}</span>
            {f.items.length > 0 && (
              <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                {f.items.map((i) => (
                  <li key={`${i.link}-${i.label}`}>
                    <Link href={i.link} className="font-semibold text-brand hover:underline">{i.label}</Link>
                    <span className="text-muted"> · {readable(i.note, date)}</span>
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-[12px] text-muted">From your books. Nothing here stops you filing.</p>
    </section>
  );
}
