import Link from "@/components/Link";
import { periodQuery, type PickedRange } from "@/lib/periodParams";

/**
 * A list's search box (step 13): finds the list's records by their number, the customer's or supplier's own
 * reference, the name and, where the list has one, the payment reference; capitals or not, part of any of them. A
 * plain GET form, so the search lives in the address (?search=) with the period and the list's other choices, and
 * works without JavaScript. Show all clears the search alone.
 */
export function ListSearch({ path, picked, keep = {}, search, label, name }: {
  path: string; picked: PickedRange; keep?: Record<string, string | undefined>; search: string;
  /** The field's label, in the list's own words: "Number, reference or customer". */
  label: string;
  /** What the form finds, for a screen reader: "Find an invoice". */
  name: string;
}) {
  const kept = Object.entries(keep).filter((e): e is [string, string] => e[0] !== "search" && Boolean(e[1]));
  const period = Object.entries(periodQuery(picked));
  return (
    <form role="search" className="mb-4 flex flex-wrap items-end gap-2.5 print:hidden" aria-label={name}>
      {[...period, ...kept].map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
      <div className="min-w-[260px]">
        <label className="field-label" htmlFor="search">{label}</label>
        <input className="field" id="search" name="search" type="search" defaultValue={search} maxLength={60} />
      </div>
      <button type="submit" className="btn">Find</button>
      {search && <Link href={`${path}?${new URLSearchParams([...period, ...kept])}`} className="btn">Show all</Link>}
    </form>
  );
}
