import type { FormContent, TrackedColumn } from "./api";

/**
 * The bank deposit and journal entry forms have no document behind them, so they are not a side of Customize forms:
 * each has its own three columns to show or hide on its lines, class, location and project (Settings › Forms,
 * 2 Jan 2027). Each is on until the company turns it off. A column turned off is not asked, and nothing is saved in
 * it: the API keeps none either (FormContent::tracked).
 */
export const TRACKED_FORMS = [{ key: "bank_deposit", label: "Bank deposit" }, { key: "journal", label: "Journal entry" }] as const;
export type TrackedForm = (typeof TRACKED_FORMS)[number]["key"];

export const TRACKED_COLUMNS: readonly { key: TrackedColumn; label: string }[] = [
  { key: "class", label: "Class" }, { key: "location", label: "Location" }, { key: "project", label: "Project" },
];

export type TrackedColumns = Record<TrackedColumn, boolean>;

/** Every column shown: what a form has until it is told otherwise. */
export const ALL_COLUMNS: TrackedColumns = { class: true, location: true, project: true };

/** The columns a form shows. An answer from before the setting, or without it, shows them all. */
export function trackedColumns(content: Pick<FormContent, TrackedForm> | undefined, form: TrackedForm): TrackedColumns {
  const kept = content?.[form];
  return { class: kept?.class !== false, location: kept?.location !== false, project: kept?.project !== false };
}

/** The columns turned off: what a save leaves out and an import does not read. */
export function columnsOff(columns: TrackedColumns): TrackedColumn[] {
  return TRACKED_COLUMNS.map((c) => c.key).filter((k) => !columns[k]);
}

/** A line without what its hidden columns held (`class_id`, `location_id`, `project_id`), so a save sends none of it. */
export function withoutColumns<T extends object>(line: T, off: readonly TrackedColumn[]): T {
  if (off.length === 0) return line;
  const out = { ...line } as Record<string, unknown>;
  for (const kind of off) delete out[`${kind}_id`];
  return out as T;
}
