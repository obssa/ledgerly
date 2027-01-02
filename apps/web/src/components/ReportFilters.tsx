import Link from "@/components/Link";
import { AccountOptions } from "@/components/AccountOptions";
import { BarPanel } from "@/components/report/BarPanel";
import { getFilterChoices, type ReportFilterChoices } from "@/lib/data";
import { ACCOUNT_TYPE_WORDS, LEDGER_ACCOUNT_TYPES, NONE } from "@/lib/drill";
import { SOURCE_FILTERS, SOURCE_GROUPS } from "@/lib/journalSources";
import { apiQuery, filterChips, filterNames, filterQuery, filterReport, pickFilters, takes, type AnyFilterKey, type FilterChip, type FilterNames, type FilterReport,
  type Filters } from "@/lib/reportFilters";

/** The names behind the ids of the Filter's choices, for its chips (lib/reportFilters.ts: the export's file header uses them too). */
export { filterNames };

/** A report's Filter as its page reads it (step 12): the filters of the address, the choices, the chips, the API's query. */
export interface PageFilter {
  report: FilterReport;
  filters: Filters;
  choices: ReportFilterChoices;
  chips: FilterChip[];
  /** What the report's API call is sent with. */
  api: Record<string, string>;
  /** The filters as the page's address, its export link and its way back carry them. */
  query: Record<string, string>;
  /** In words, for the report's header (on screen and printed). */
  labels: string[];
}

type Query = Record<string, string | string[] | undefined>;

/** Reads a report's Filter from its address, with what its chips name (a tax worksheet's rates). */
export async function readFilter(report: FilterReport, q: Query, more: Pick<FilterNames, "rates" | "contact"> = {}): Promise<PageFilter> {
  const choices = await getFilterChoices();
  const filters = pickFilters(report, q);
  const chips = filterChips(filters, { ...filterNames(choices), ...more });
  return { report, filters, choices, chips, api: apiQuery(report, filters), query: filterQuery(filters), labels: chips.map((c) => c.label) };
}

/**
 * Under a statement the Filter narrowed (the API says `filtered`): what was counted and why it may not balance. A
 * statement is never cut down to one document: Find a number opens the general ledger on it.
 */
export function NarrowedNote({ filters, filtered }: { filters: Filters; filtered?: boolean }) {
  const lines = Boolean(filters.source || filters.location_id || filters.class_id || filters.project_id);
  const accounts = Boolean(filters.account_type || filters.account_from || filters.account_to || filters.account_ids);
  if (!filtered || (!lines && !accounts)) return null;
  const said = [lines ? "only the lines of the type, location, class or project chosen are counted, and lines without one (the receivable, payable and bank sides, tax) are left out" : null,
    accounts ? "only the accounts chosen are shown, and the totals are theirs" : null].filter(Boolean).join("; ");
  return <p role="note" className="mb-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">Filtered: {said}, so the statement may not balance.</p>;
}

/**
 * A statement is never filtered down to one document: Find a number opens the general ledger on that number, any
 * date. A small field at the right end of the report's toolbar (components/report/ReportBar).
 */
export function FindNumber() {
  return (
    <form action="/reports/general-ledger" method="get" className="ml-auto flex items-center gap-1.5 print:hidden" role="search" aria-label="Find a number in the general ledger">
      <input type="hidden" name="range" value="all" />
      <label className="sr-only" htmlFor="find-number">Find a number</label>
      <input className="field !min-h-10 !w-[11.5rem] !py-1.5 text-[13.5px]" id="find-number" name="number" maxLength={100} placeholder="Find a number" required
        title="Opens the general ledger on a number, any date: INV-0012, JE-14" />
      <button type="submit" className="bar-button font-semibold" aria-label="Open in the general ledger">Find</button>
    </form>
  );
}

const SEVERAL = "Hold Ctrl (⌘ on a Mac) to choose several.";
const split = (v?: string) => (v ?? "").split(",").filter(Boolean);
const DIMS = [["location_id", "location", "Location"], ["class_id", "class", "Class"], ["project_id", "project", "Project"]] as const;

/**
 * The Filter's fields: **Filter**, a button of the report's toolbar with the number in use, opens the ones this report
 * takes (lib/reportFilters.ts) in a panel under the row, inside the report's form, so one Run report applies the
 * period and the filter together. A plain GET form: lists of several are
 * multiple selects, so it works without JavaScript. The drill-down's own fields, which have no field here, ride along.
 */
export function FilterFields({ report, filters, choices, accounts, rates, hide = [] }: {
  report: FilterReport;
  filters: Filters;
  choices: ReportFilterChoices;
  /** The accounts the Account list offers (the general ledger: archived ones too), the chosen ones among them. */
  accounts?: { id: string; code: string; name: string; parent_id: string | null }[];
  /** A tax worksheet's rates, by side. */
  rates?: { sales: { code: string; name: string }[]; purchases: { code: string; name: string }[] };
  /** Fields the page shows itself (the custom report's own Accounts). */
  hide?: readonly AnyFilterKey[];
}) {
  const has = (k: AnyFilterKey) => takes(report, k) && !hide.includes(k);
  // "None" is offered where the report takes it (not on the statements, the ageing, the sales and purchases).
  const none = filterReport(report).none;
  const words = report === "audit-log" || report === "changes" ? "Words in the record (reason, before, after, document number)" : "Words in the memo or description";
  const count = filterChips(filters).length;
  const chosenAccounts = split(filters.account_ids ?? filters.account_id);
  const names = split(filters.names);
  const sources = split(filters.source);
  const list = accounts ?? choices.accounts;
  const currencies = [...new Set([...choices.currencies, ...(filters.currency ? [filters.currency] : [])])];
  const customers = choices.names.filter((n) => n.customer);
  const suppliers = choices.names.filter((n) => !n.customer && n.supplier);
  const nameOption = (n: ReportFilterChoices["names"][number]) => <option key={n.id} value={n.id}>{n.name}{n.active ? "" : " (inactive)"}</option>;
  return (
    <BarPanel label="Filter" count={count} filter wide summaryAssist="show-filter" summaryLabel={count ? `Filter, ${count} in use` : "Filter"}>
      {/* What an amount's drill-down set and the fields here do not show: kept as they were. */}
      {(["contact_id", "leave_out", "moved_cash"] as const).filter((k) => has(k) && filters[k]).map((k) => <input key={k} type="hidden" name={k} value={filters[k]} />)}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
        {has("party") && (
          <div><label className="field-label" htmlFor="filter-party">Name or TIN</label>
            <input className="field" id="filter-party" name="party" maxLength={100} defaultValue={filters.party ?? ""} /></div>
        )}
        {has("side") && (
          <div><label className="field-label" htmlFor="filter-side">Documents</label>
            <select className="field" id="filter-side" name="side" defaultValue={filters.side ?? ""}>
              <option value="">Sales and purchases</option>
              <option value="sales">Sales only</option>
              <option value="purchases">Purchases only</option>
            </select></div>
        )}
        {has("rate") && rates && (rates.sales.length > 0 || rates.purchases.length > 0) && (
          <div><label className="field-label" htmlFor="filter-rate">Rate</label>
            <select className="field" id="filter-rate" name="rate" defaultValue={filters.rate ?? ""} aria-describedby="filter-rate-note">
              <option value="">Any rate</option>
              {([["sales", "Sales"], ["purchases", "Purchases"]] as const).filter(([s]) => rates[s].length > 0).map(([s, label]) => (
                <optgroup key={s} label={label}>{rates[s].map((r) => <option key={`${s}-${r.code}`} value={r.code}>{r.name}</option>)}</optgroup>
              ))}
            </select>
            <p id="filter-rate-note" className="mt-1 text-[12px] text-muted">With Documents on both, the rate on both sides.</p></div>
        )}
        {has("number") && (
          <div><label className="field-label" htmlFor="filter-number">Number</label>
            <input className="field" id="filter-number" name="number" maxLength={100} defaultValue={filters.number ?? ""} placeholder="INV-0012, TT-5521, JE-14" /></div>
        )}
        {has("ref") && (
          <div><label className="field-label" htmlFor="filter-ref">Their reference</label>
            <input className="field" id="filter-ref" name="ref" maxLength={100} defaultValue={filters.ref ?? ""} /></div>
        )}
        {has("words") && (
          <div><label className="field-label" htmlFor="filter-words">{words}</label>
            <input className="field" id="filter-words" name="words" maxLength={100} defaultValue={filters.words ?? ""} /></div>
        )}
        {has("amount_min") && (
          <div className="flex gap-2">
            <div className="min-w-0 flex-1"><label className="field-label" htmlFor="filter-amount_min">Amount from</label>
              <input className="field num" id="filter-amount_min" name="amount_min" inputMode="decimal" defaultValue={filters.amount_min ?? ""} placeholder="0.00" /></div>
            <div className="min-w-0 flex-1"><label className="field-label" htmlFor="filter-amount_max">to</label>
              <input className="field num" id="filter-amount_max" name="amount_max" inputMode="decimal" defaultValue={filters.amount_max ?? ""} /></div>
          </div>
        )}
        {has("account_ids") && (
          <div className="row-span-2">
            <label className="field-label" htmlFor="filter-account_ids">Account</label>
            <select className="field !h-auto" id="filter-account_ids" name="account_ids" multiple size={6} defaultValue={chosenAccounts} aria-describedby="filter-several">
              <AccountOptions accounts={list} note={() => undefined} />
            </select>
            {has("subs") && <label className="mt-1 flex items-center gap-2 text-[13px]"><input type="checkbox" name="subs" value="1" defaultChecked={filters.subs === "1"} className="size-4" /> With their sub-accounts</label>}
          </div>
        )}
        {has("names") && (
          <div className="row-span-2">
            <label className="field-label" htmlFor="filter-names">Name</label>
            <select className="field !h-auto" id="filter-names" name="names" multiple size={6} defaultValue={names} aria-describedby="filter-several">
              {none && <option value={NONE}>No name</option>}
              {customers.length > 0 && <optgroup label="Customers">{customers.map(nameOption)}</optgroup>}
              {suppliers.length > 0 && <optgroup label="Suppliers">{suppliers.map(nameOption)}</optgroup>}
            </select>
            {choices.namesTruncated && <p className="mt-1 text-[12px] text-muted">The first 5,000 names are listed.</p>}
          </div>
        )}
        {has("source") && (
          <div className="row-span-2">
            <label className="field-label" htmlFor="filter-source">Transaction type</label>
            <select className="field !h-auto" id="filter-source" name="source" multiple size={6} defaultValue={sources} aria-describedby="filter-several">
              {SOURCE_GROUPS.map((group) => (
                <optgroup key={group} label={group}>
                  {SOURCE_FILTERS.filter(([, , g]) => g === group).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </optgroup>
              ))}
            </select>
          </div>
        )}
        {has("account_from") && (
          <div className="flex gap-2">
            <div className="min-w-0 flex-1"><label className="field-label" htmlFor="filter-account_from">Account codes from</label>
              <input className="field num" id="filter-account_from" name="account_from" maxLength={20} pattern="[A-Za-z0-9._\-]+" defaultValue={filters.account_from ?? ""} placeholder="6000" /></div>
            <div className="min-w-0 flex-1"><label className="field-label" htmlFor="filter-account_to">to</label>
              <input className="field num" id="filter-account_to" name="account_to" maxLength={20} pattern="[A-Za-z0-9._\-]+" defaultValue={filters.account_to ?? ""} placeholder="6999" /></div>
          </div>
        )}
        {has("item_id") && (choices.items.length > 0 || filters.item_id) && (
          <div><label className="field-label" htmlFor="filter-item_id">Item</label>
            <select className="field" id="filter-item_id" name="item_id" defaultValue={filters.item_id ?? ""}>
              <option value="">Any item</option>
              {choices.items.filter((i) => i.active || i.id === filters.item_id).map((i) => <option key={i.id} value={i.id}>{i.name}{i.sku ? ` (${i.sku})` : ""}</option>)}
            </select></div>
        )}
        {has("warehouse_id") && (choices.warehouses.length > 0 || filters.warehouse_id) && (
          <div><label className="field-label" htmlFor="filter-warehouse_id">Warehouse</label>
            <select className="field" id="filter-warehouse_id" name="warehouse_id" defaultValue={filters.warehouse_id ?? ""}>
              <option value="">Every warehouse</option>
              {choices.warehouses.filter((w) => w.active || w.id === filters.warehouse_id).map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select></div>
        )}
        {has("salesperson_id") && (choices.people.length > 0 || filters.salesperson_id) && (
          <div><label className="field-label" htmlFor="filter-salesperson_id">Salesperson</label>
            <select className="field" id="filter-salesperson_id" name="salesperson_id" defaultValue={filters.salesperson_id ?? ""}>
              <option value="">Anyone</option>
              {choices.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
        )}
        {has("account_type") && (
          <div><label className="field-label" htmlFor="filter-account_type">Kind of account</label>
            <select className="field" id="filter-account_type" name="account_type" defaultValue={filters.account_type ?? ""}>
              <option value="">Any kind</option>
              {LEDGER_ACCOUNT_TYPES.map((t) => <option key={t} value={t}>{ACCOUNT_TYPE_WORDS[t]}</option>)}
            </select></div>
        )}
        {has("currency") && (
          <div><label className="field-label" htmlFor="filter-currency">Currency</label>
            <select className="field" id="filter-currency" name="currency" defaultValue={filters.currency ?? ""}>
              <option value="">Any currency</option>
              {currencies.map((c) => <option key={c} value={c}>{c}</option>)}
            </select></div>
        )}
        {/* 173: the company's methods, its own too; one switched off is still there, for the payments made with it. */}
        {has("payment_method_id") && choices.paymentMethods.length > 0 && (
          <div><label className="field-label" htmlFor="filter-payment_method_id">Payment method</label>
            <select className="field" id="filter-payment_method_id" name="payment_method_id" defaultValue={filters.payment_method_id ?? ""}>
              <option value="">Any method</option>
              {choices.paymentMethods.map((m) => <option key={m.id} value={m.id}>{m.name}{m.active ? "" : " (switched off)"}</option>)}
            </select></div>
        )}
        {DIMS.filter(([k, kind]) => has(k) && (choices.dimensions.some((d) => d.kind === kind) || filters[k])).map(([k, kind, label]) => (
          <div key={k}><label className="field-label" htmlFor={`filter-${k}`}>{label}</label>
            <select className="field" id={`filter-${k}`} name={k} defaultValue={filters[k] ?? ""}>
              <option value="">Any {label.toLowerCase()}</option>
              {none && <option value={NONE}>With no {label.toLowerCase()}</option>}
              {choices.dimensions.filter((d) => d.kind === kind && (d.active || d.id === filters[k])).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></div>
        ))}
        {has("tag_id") && (choices.tags.length > 0 || filters.tag_id) && (
          <div><label className="field-label" htmlFor="filter-tag_id">Tag</label>
            <select className="field" id="filter-tag_id" name="tag_id" defaultValue={filters.tag_id ?? ""}>
              <option value="">Any tag</option>
              {choices.tags.map((t) => <option key={t.id} value={t.id}>{t.name}{t.active ? "" : " (turned off)"}</option>)}
            </select></div>
        )}
        {has("created_by") && (choices.people.length > 0 || filters.created_by) && (
          <div><label className="field-label" htmlFor="filter-created_by">Entered by</label>
            <select className="field" id="filter-created_by" name="created_by" defaultValue={filters.created_by ?? ""}>
              <option value="">Anyone</option>
              {choices.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select></div>
        )}
      </div>
      <p id="filter-several" className="mt-2 text-[12px] text-muted">{SEVERAL} Number finds the whole number in any case, ours or theirs (the number on a supplier invoice, a receipt or a cheque); their reference and words are found anywhere.</p>
    </BarPanel>
  );
}

/** Each filter in use as a chip with a cross that takes it away, and Clear all. Plain links: no JavaScript needed. */
export function FilterChips({ chips, href, clear }: { chips: FilterChip[]; href: (f: Filters) => string; clear: string }) {
  if (chips.length === 0) return null;
  return (
    <ul className="mb-3 flex flex-wrap items-center gap-2 print:hidden" aria-label="Filters on this report">
      {chips.map((chip) => (
        <li key={chip.key} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px]">
          <span>{chip.label}</span>
          <Link href={href(chip.without)} className="font-bold text-muted hover:text-ink" aria-label={`Remove the filter: ${chip.label}`} title="Remove this filter">×</Link>
        </li>
      ))}
      <li><Link href={clear} className="text-[13px] font-semibold text-brand hover:underline">Clear all</Link></li>
    </ul>
  );
}
