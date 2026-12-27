import Link from "@/components/Link";
import { AccountOptions } from "@/components/AccountOptions";
import type { ReportFilterChoices } from "@/lib/data";
import { methodLabel } from "@/lib/docStatus";
import { ACCOUNT_TYPE_WORDS, LEDGER_ACCOUNT_TYPES, NONE } from "@/lib/drill";
import { SOURCE_FILTERS, SOURCE_GROUPS } from "@/lib/journalSources";
import { PAYMENT_METHODS, filterChips, takes, type AnyFilterKey, type FilterChip, type FilterNames, type FilterReport, type Filters } from "@/lib/reportFilters";

/** The names behind the ids of the Filter's choices, for its chips. */
export function filterNames(choices: ReportFilterChoices, more: Pick<FilterNames, "contact"> & { tag?: { id: string; name: string } | null } = {}): FilterNames {
  const tags = new Map(choices.tags.map((t) => [t.id, t.name]));
  if (more.tag) tags.set(more.tag.id, more.tag.name);
  return {
    accounts: new Map(choices.accounts.map((a) => [a.id, `${a.code} ${a.name}`])),
    names: new Map(choices.names.map((n) => [n.id, n.name])),
    tags, people: new Map(choices.people.map((p) => [p.id, p.name])),
    dimensions: new Map(choices.dimensions.map((d) => [d.id, d.name])),
    contact: more.contact,
  };
}

const SEVERAL = "Hold Ctrl (⌘ on a Mac) to choose several.";
const split = (v?: string) => (v ?? "").split(",").filter(Boolean);
const DIMS = [["location_id", "location", "Location"], ["class_id", "class", "Class"], ["project_id", "project", "Project"]] as const;

/**
 * The Filter bar's fields: **Filter** opens the ones this report takes (lib/reportFilters.ts), inside the report's
 * period form, so one Run report applies the period and the filter together. A plain GET form: lists of several are
 * multiple selects, so it works without JavaScript. The drill-down's own fields, which have no field here, ride along.
 */
export function FilterFields({ report, filters, choices, accounts }: {
  report: FilterReport;
  filters: Filters;
  choices: ReportFilterChoices;
  /** The accounts the Account list offers (the general ledger: archived ones too), the chosen ones among them. */
  accounts?: { id: string; code: string; name: string; parent_id: string | null }[];
}) {
  const has = (k: AnyFilterKey) => takes(report, k);
  const count = filterChips(filters).length;
  const chosenAccounts = split(filters.account_ids ?? filters.account_id);
  const names = split(filters.names);
  const sources = split(filters.source);
  const list = accounts ?? choices.accounts;
  const currencies = [...new Set([...choices.currencies, ...(filters.currency ? [filters.currency] : [])])];
  const methods = [...new Set([...PAYMENT_METHODS, ...choices.methods, ...(filters.payment_method ? [filters.payment_method] : [])])];
  const customers = choices.names.filter((n) => n.customer);
  const suppliers = choices.names.filter((n) => !n.customer && n.supplier);
  const nameOption = (n: ReportFilterChoices["names"][number]) => <option key={n.id} value={n.id}>{n.name}{n.active ? "" : " (inactive)"}</option>;
  return (
    <details data-filter className="open:basis-full">
      <summary data-assist="show-filter" className="btn cursor-pointer select-none" aria-label={count ? `Filter, ${count} in use` : "Filter"}>Filter{count ? ` (${count})` : ""}</summary>
      {/* What an amount's drill-down set and the fields here do not show: kept as they were. */}
      {(["contact_id", "leave_out", "moved_cash"] as const).filter((k) => has(k) && filters[k]).map((k) => <input key={k} type="hidden" name={k} value={filters[k]} />)}
      <div className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-3">
        {has("number") && (
          <div><label className="field-label" htmlFor="filter-number">Number</label>
            <input className="field" id="filter-number" name="number" maxLength={100} defaultValue={filters.number ?? ""} placeholder="INV-0012, TT-5521, JE-14" /></div>
        )}
        {has("ref") && (
          <div><label className="field-label" htmlFor="filter-ref">Their reference</label>
            <input className="field" id="filter-ref" name="ref" maxLength={100} defaultValue={filters.ref ?? ""} /></div>
        )}
        {has("words") && (
          <div><label className="field-label" htmlFor="filter-words">Words in the memo or description</label>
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
              <option value={NONE}>No name</option>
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
        {has("payment_method") && (
          <div><label className="field-label" htmlFor="filter-payment_method">Payment method</label>
            <select className="field" id="filter-payment_method" name="payment_method" defaultValue={filters.payment_method ?? ""}>
              <option value="">Any method</option>
              {methods.map((m) => <option key={m} value={m}>{methodLabel(m)}</option>)}
            </select></div>
        )}
        {DIMS.filter(([k, kind]) => has(k) && (choices.dimensions.some((d) => d.kind === kind) || filters[k])).map(([k, kind, label]) => (
          <div key={k}><label className="field-label" htmlFor={`filter-${k}`}>{label}</label>
            <select className="field" id={`filter-${k}`} name={k} defaultValue={filters[k] ?? ""}>
              <option value="">Any {label.toLowerCase()}</option>
              <option value={NONE}>With no {label.toLowerCase()}</option>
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
      <p id="filter-several" className="mt-2 text-[12px] text-muted">{SEVERAL} Number finds the whole number in any case; their reference and words are found anywhere.</p>
    </details>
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
