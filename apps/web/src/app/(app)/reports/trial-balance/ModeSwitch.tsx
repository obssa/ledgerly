import { Segmented } from "@/components/ui";

/**
 * The trial balance at a date or for a period. Each link keeps what the page shows (rows, codes, folded parents, foreign
 * currency, class and location) and drops the dates and comparisons, which mean something else in the other view.
 */
export function ModeSwitch({ mode, keep }: { mode: "date" | "period"; keep: Record<string, string | undefined> }) {
  const href = (to: "date" | "period") =>
    `/reports/trial-balance?${new URLSearchParams(Object.entries({ ...(to === "period" ? { mode: "period" } : {}), ...keep }).filter(([, v]) => v) as [string, string][])}`;
  return (
    <Segmented label="Trial balance at a date or for a period" size="sm" className="!mb-0" items={[
      { key: "date", href: href("date"), label: "As of a date", active: mode === "date" },
      { key: "period", href: href("period"), label: "For a period", active: mode === "period" },
    ]} />
  );
}
