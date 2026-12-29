import { filterChips, isFilterReport, pickFilters, type FilterNames } from "./reportFilters";
import { DISPLAY_BY } from "./pnlColumns";
import { CUSTOM_COLUMNS, CUSTOM_MEASURES, CUSTOM_ROWS, CUSTOM_TYPES } from "./reports";
import { TB_ROWS } from "./trialTree";

/*
 * Step 12: what a saved report keeps, in words ("By customer, Location: Head office, Amounts 10,000.00 to
 * 20,000.00"), for the save form's "With the options shown on the report". The Filter's choices are said as its chips
 * say them (lib/reportFilters.ts), the other options by their names on the report's page. Never an id or a key.
 */

const word = (list: readonly (readonly [string, string])[], v: string) => list.find(([k]) => k === v)?.[1];
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Each option a report is saved with, said in words: the Filter's choices first, then the report's own options. */
export function optionWords(report: string | undefined, options: Record<string, string>, names: FilterNames = {}): string[] {
  const filtered = isFilterReport(report) ? filterChips(pickFilters(report, options), names).map((c) => c.label) : [];
  const said = new Set(isFilterReport(report) ? Object.keys(pickFilters(report, options)) : []);
  const out: string[] = [];
  const v = (k: string) => (said.has(k) ? undefined : options[k] || undefined);
  const custom = report === "custom";
  const group = v("group");
  if (group) {
    const by: Record<string, string> = { contact: report === "purchases" ? "By supplier" : "By customer", item: "By item", month: "By month", salesperson: "By salesperson",
      name: "Grouped by name", age: "Grouped by ageing period" };
    out.push(by[group] ?? `Grouped by ${group.replace(/_/g, " ")}`);
  }
  const kind = v("kind");
  if (kind) out.push(`By ${kind.replace(/_/g, " ")}`);
  const rows = v("rows");
  if (rows) out.push(custom ? `Rows: ${word(CUSTOM_ROWS, rows) ?? rows}` : word(TB_ROWS, rows) ?? `Rows: ${rows.replace(/_/g, " ")}`);
  const columns = v("columns");
  if (columns) out.push(`Columns: ${(word(CUSTOM_COLUMNS, columns) ?? columns).toLowerCase()}`);
  const measure = v("measure");
  if (measure) out.push(`Measure: ${(word(CUSTOM_MEASURES, measure) ?? measure).toLowerCase()}`);
  // An older saved custom report kept its kind of account among its options.
  const type = v("account_type");
  if (type) out.push(`Accounts: ${(word(CUSTOM_TYPES, type) ?? type).toLowerCase()}`);
  const by = v("by");
  if (by && by !== "total") out.push(`Columns by ${(word(DISPLAY_BY, by) ?? by).toLowerCase()}`);
  if (v("pct") === "1") out.push("% of income");
  if (v("fx") === "1") out.push("Foreign currency shown");
  const basis = v("basis");
  if (basis) out.push(basis === "cash" ? "Cash basis" : "Accrual basis");
  const method = v("method");
  if (method) out.push(method === "direct" ? "Direct method" : "Indirect method");
  if (v("codes") === "hide") out.push("Account codes hidden");
  const view = v("view");
  if (view) out.push(view === "detail" ? "Detail" : "Summary");
  const interval = v("interval"), periods = v("periods");
  if (interval || periods) out.push(`Ageing periods: ${[periods ? `${periods} of` : null, interval ? `${interval} days` : "the usual length"].filter(Boolean).join(" ")}`);
  if (v("cols")) out.push("Columns as chosen");
  const sort = v("sort");
  if (sort) out.push(`Sorted by ${sort.replace(/_/g, " ")}${v("dir") === "desc" ? ", highest first" : ""}`);
  const status = v("status");
  if (status) out.push(`Status: ${status.replace(/_/g, " ")}`);
  if (["c1", "c2", "c3"].some((c) => v(c))) out.push(`Compared with ${["c1", "c2", "c3"].filter((c) => v(c)).length === 1 ? "another period" : "other periods"}`);
  const diff = v("diff");
  if (diff && diff !== "none") out.push(diff === "pct" ? "Change in %" : diff === "both" ? "Change in amount and %" : "Change in amount");
  // What is left (an older saved report's location, class, project, warehouse or account): said, never as an id.
  for (const [k, label] of [["location_id", "Location"], ["class_id", "Class"], ["project_id", "Project"], ["warehouse_id", "Warehouse"], ["account_id", "Account"]] as const) {
    const x = v(k);
    if (x) out.push(`${label}: ${(k === "account_id" ? names.accounts : k === "warehouse_id" ? names.warehouses : names.dimensions)?.get(x) ?? (ID.test(x) ? "one chosen" : x)}`);
  }
  return [...filtered, ...out];
}
