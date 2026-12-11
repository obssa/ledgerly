import type { ReactNode } from "react";
import Link from "@/components/Link";
import { FoldLink } from "@/components/Fold";
import { safeBack, backLabel } from "@/lib/drill";
import { formatAmount } from "@/lib/format";

/** The link looks like the amount it is: the cell's own colour and weight, underlined under the pointer or the keyboard. */
const LOOK = "rounded-sm text-inherit hover:underline focus-visible:underline print:no-underline";

/**
 * An amount that opens the lines it is made of. The figure is shown exactly as a plain amount is (formatAmount, or
 * `children` for a cell with its own look); with an `href` it is a link, named for a screen reader by what it does
 * ("Open the lines behind 1,250.00"). In print it is the figure alone; files never come through here.
 *
 * `fold`: on a report that folds in place, the way back keeps what is folded now (components/Fold).
 */
export function DrillAmount({ value, href, children, fold = false, what = "the lines behind" }: {
  value: string; href?: string | null; children?: ReactNode; fold?: boolean;
  /** What opens, for the label: "the lines behind" (a list), or "the transaction of" (a line's own amount). */
  what?: string;
}) {
  const shown = children ?? formatAmount(value);
  if (!href) return <>{shown}</>;
  const label = `Open ${what} ${formatAmount(value)}`;
  return fold
    ? <FoldLink where="back" href={href} className={LOOK} aria-label={label} title={label}>{shown}</FoldLink>
    : <Link href={href} className={LOOK} aria-label={label} title={label}>{shown}</Link>;
}

/** "‹ Back to the balance sheet": on a page an amount opened, the way back to the report with its filters. */
export function BackToReport({ back }: { back: unknown }) {
  const to = safeBack(back);
  return to ? <p className="mb-3 print:hidden"><Link href={to} className="text-[13px] font-semibold text-primary hover:underline">‹ {backLabel(to)}</Link></p> : null;
}
