import type { ReactNode } from "react";

/**
 * A report's toolbar: one row over the report, where three forms and a row of boxes used to stand. Each button opens
 * its panel under the row (BarPanel): Period, Compare, Filter and View belong to the report's one form (DateRangeFilter
 * or AsOfFilter with `bar`), Columns is a form of its own beside them, and Find a number stands at the right. The
 * filters in use stay as tags under the row (FilterChips). Not printed.
 */
export function ReportBar({ children }: { children: ReactNode }) {
  return (
    <div data-report-bar="" className="report-bar">
      <div className="report-bar-row">{children}</div>
    </div>
  );
}
