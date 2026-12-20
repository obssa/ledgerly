import type { ReactNode } from "react";
import { formatAmount, formatMoney } from "@/lib/format";
import type { Summary } from "@/lib/documentActions";
import { RailTabs, type RailTab } from "./RailTabs";

/**
 * The panel beside a document: the few figures a person looks for first, then one card of tabs for everything else
 * that belongs to it (its history, files, tags, what settles it). It replaces a column of cards as long as the page.
 * From a laptop's width up it stays beside the document while the page scrolls and is never taller than the screen:
 * a long history scrolls inside its tab. Below that it folds under the document. Not printed.
 */
export function DocumentRail({ summary, tabs, open, label = "More about this document" }: {
  /** The summary card (DocumentSummary), or nothing. */
  summary?: ReactNode;
  tabs: RailTab[];
  /** The tab open when the page loads (the first one otherwise). */
  open?: string;
  label?: string;
}) {
  return (
    <aside className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-[calc(var(--topbar-h,0px)+var(--docbar-h,0px)+12px)] lg:max-h-[calc(100dvh-var(--topbar-h,0px)-var(--docbar-h,0px)-28px)] print:hidden">
      {summary}
      <RailTabs tabs={tabs} initial={open} label={label} />
    </aside>
  );
}

/** The document and, beside it from a laptop's width up, its panel. */
export function DocumentColumns({ children, rail }: { children: ReactNode; rail: ReactNode }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] print:block">
      <div className="flex min-w-0 flex-col gap-4">{children}</div>
      {rail}
    </div>
  );
}

const IDLE = {
  draft: "Not posted yet: nothing is in the books.",
  void: "Void: it no longer counts in the books.",
  reversed: "Reversed: it no longer counts in the books.",
} as const;

/**
 * The summary card: what is still owed, large, then the total and what came off it (lib/documentActions summaryOf).
 * `facts` are the lines under the figure (the due date); `children` what else belongs with the money (where a supplier
 * is paid, a payment already scheduled).
 */
export function DocumentSummary({ summary, currency, facts, children }: { summary: Summary; currency: string; facts?: ReactNode; children?: ReactNode }) {
  return (
    <section aria-label="Summary" className="shrink-0 rounded-[14px] border border-line bg-surface p-4 shadow-card">
      {summary.idle ? (
        <>
          <p className="text-[13px] font-medium text-muted">Total</p>
          <p className="figure mt-0.5 text-[24px] font-bold leading-tight">{formatMoney(summary.total ?? summary.rows[0]?.amount ?? "0", currency)}</p>
          <p className="mt-1 text-[13px] text-muted">{IDLE[summary.idle]}</p>
        </>
      ) : (
        <>
          <p className="text-[13px] font-medium text-muted">{summary.open.label}</p>
          <p className="figure mt-0.5 text-[24px] font-bold leading-tight">{formatMoney(summary.open.amount, currency)}</p>
          {facts && <div className="mt-1 text-[13px] text-muted">{facts}</div>}
          {summary.rows.length > 0 && (
            <ul className="mt-3 border-t border-line-soft pt-2 text-[13.5px]">
              {summary.rows.map((r) => (
                <li key={r.label} className="flex justify-between gap-3 py-0.5"><span className="text-muted">{r.label}</span><span className="num">{formatAmount(r.amount)}</span></li>
              ))}
            </ul>
          )}
        </>
      )}
      {children}
    </section>
  );
}
