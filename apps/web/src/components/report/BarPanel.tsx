import type { ReactNode, Ref } from "react";
import { Icon } from "@/components/app-shell/Icon";

/** Fields side by side in a panel, each under its label. */
export const PANEL_ROW = "flex flex-wrap items-end gap-2.5";

/**
 * One button of a report's toolbar and the panel it opens under the row: Period, Compare, Filter, View, Columns
 * (1 Jan 2027: one slim toolbar, the report straight away). A <details>, so it opens without the page's JavaScript;
 * the panels of a bar share a name, so opening one closes the other, and a click anywhere else or Escape closes it
 * (components/app-shell/DismissMenus). The button says what is chosen now (`value`, `count`), so the row reads as the
 * report's settings with every panel closed.
 *
 * The panel hangs from the bar, not from its button (app/globals.css, .bar-panel): it is never wider than the bar, so
 * it cannot leave the screen, on a phone either. A narrow one is put under its button as it opens (DismissMenus). Inside the report's form `run` is the panel's own submit button: one
 * form, and whichever panel is open runs the report with everything chosen in all of them.
 */
export function BarPanel({ label, value, count, assist, summaryAssist, summaryLabel, filter = false, wide = false, run = "Run report", open, detailsRef, children }: {
  /** The button's word: Period, Compare, Filter, View, Columns. */
  label: string;
  /** What is chosen now, said after the word: "This year to date", "Previous period". */
  value?: ReactNode;
  /** How many choices are in use (the Filter), as a badge. */
  count?: number;
  /** The panel's name for the assistant's guided tours, on the <details>. */
  assist?: string;
  /** The button's own name for the tours, and what a screen reader calls it where the word alone is not enough. */
  summaryAssist?: string;
  summaryLabel?: string;
  /** The Filter's panel: marked as it always was (details[data-filter]). */
  filter?: boolean;
  /** As wide as the bar: for a panel of many fields. */
  wide?: boolean;
  /** The submit button's word; null for a panel with buttons of its own. */
  run?: string | null;
  open?: boolean;
  detailsRef?: Ref<HTMLDetailsElement>;
  children: ReactNode;
}) {
  return (
    <details ref={detailsRef} data-menu="" data-bar-panel="" name="report-bar" data-assist={assist} {...(filter ? { "data-filter": "" } : {})} className="group/bar" open={open}>
      <summary data-assist={summaryAssist} aria-label={summaryLabel} className="bar-button">
        <span className="bar-label">{label}</span>{" "}
        {value !== undefined && value !== null && value !== "" && <span className="bar-value">{value}</span>}
        {count ? <span className="bar-count">{count}</span> : null}
        <Icon name="chevron" className="size-3.5 shrink-0 rotate-90 text-muted group-open/bar:-rotate-90" />
      </summary>
      <div className={`bar-panel ${wide ? "bar-panel-wide" : ""}`}>
        {children}
        {run && <div className="bar-panel-foot"><button type="submit" className="btn btn-primary">{run}</button></div>}
      </div>
    </details>
  );
}
