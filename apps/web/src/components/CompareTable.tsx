import type { ReactNode } from "react";
import { amountChange, pctChange, shows, type Diff, type Line } from "@/lib/compare";
import Link from "@/components/Link";
import { formatAmount } from "@/lib/format";

/**
 * A statement with a column per period (the report's own first, then each comparison) and, when asked, "Change" and
 * "% change" against the first comparison. `extra` adds a column after the
 * report's own period (the profit and loss's % of income).
 */
export function CompareTable({ lines, headers, diff, extra, codes = false, first = "Account", href, foldHref }: {
  lines: Line[]; headers: string[]; diff: Diff; extra?: { header: string; value: (l: Line) => ReactNode }; codes?: boolean; first?: string;
  /** The drill-down: where an amount of a line, in a column, leads (its transactions); none for totals but a parent's. */
  href?: (l: Line, column: number) => string | null;
  /** The page with a group or parent account folded or opened (its key toggled in `collapse`). */
  foldHref?: (key: string) => string;
}) {
  const compared = headers.length > 1;
  const amount = compared && (diff === "amount" || diff === "both");
  const pct = compared && (diff === "pct" || diff === "both");
  const width = 1 + headers.length + (extra ? 1 : 0) + (amount ? 1 : 0) + (pct ? 1 : 0);
  const v = (x: string | null) => (x === null ? "—" : formatAmount(x));
  // A line under a group or a parent account is indented by its depth; other statements keep their own indent.
  const indent = (l: Line) => (l.depth === undefined ? undefined : { paddingInlineStart: `${12 + l.depth * 18}px` });
  // The ▸/▾ and the label sit side by side in their own box, as on the trial balance, so the toggle never reads as a
  // link inside a line of text told apart by colour alone.
  const toggle = (l: Line, label: ReactNode) => l.fold && foldHref ? (
    <span className="inline-flex items-baseline gap-1.5">
      <Link href={foldHref(l.fold.key)} className="text-muted hover:text-ink print:hidden" aria-label={`${l.fold.folded ? "Expand" : "Collapse"} ${l.label}`}
        title={l.fold.folded ? "Show what is in it" : "Fold into one line"}>{l.fold.folded ? "▸" : "▾"}</Link>
      <span>{label}</span>
    </span>
  ) : label;
  return (
    <div className="overflow-x-auto">
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            {headers.map((h, i) => <th key={i} scope="col" className="!text-right whitespace-nowrap">{h}</th>)}
            {extra && <th scope="col" className="!text-right">{extra.header}</th>}
            {amount && <th scope="col" className="!text-right">Change</th>}
            {pct && <th scope="col" className="!text-right">% change</th>}
          </tr>
        </thead>
        <tbody>
          {lines.filter(shows).map((l) => l.kind === "heading" ? (
            <tr key={l.key}><th scope="rowgroup" colSpan={width} className="!border-0 !pt-5 !text-[13px] !text-ink" style={indent(l)}>{toggle(l, l.label)}</th></tr>
          ) : (
            <tr key={l.key} className={l.kind === "grand" ? "bg-side font-extrabold text-white" : l.kind === "key" ? "bg-[#f0faf7] font-extrabold" : l.kind === "total" ? "font-bold" : ""}>
              <td className={l.depth === undefined && l.kind === "row" ? "pl-7" : ""} style={indent(l)}>{toggle(l, <>{codes && l.code && l.kind === "row" ? <><span className="num text-muted">{l.code}</span> </> : null}{l.label}</>)}</td>
              {l.values.map((x, i) => {
                const to = x !== null && (l.kind === "row" || l.drill) ? href?.(l, i) ?? null : null;
                return <td key={i} className="num text-right">{to ? <Link href={to} className="hover:underline" title="See the transactions">{v(x)}</Link> : v(x)}</td>;
              })}
              {extra && <td className="num text-right text-muted">{extra.value(l)}</td>}
              {amount && <td className="num text-right">{v(amountChange(l.values))}</td>}
              {pct && <td className="num text-right">{pctChange(l.values)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
