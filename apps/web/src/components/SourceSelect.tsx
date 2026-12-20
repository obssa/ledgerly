import { SOURCE_FILTERS, SOURCE_GROUPS } from "@/lib/journalSources";

/**
 * "Transaction type": every kind of entry the books hold, in groups (lib/journalSources.ts), for a list or a report
 * that can be narrowed to one. Sent as `source`.
 */
export function SourceSelect({ value, id = "source", label = "Transaction type" }: { value?: string; id?: string; label?: string }) {
  return (
    <div className="min-w-[200px]">
      <label className="field-label" htmlFor={id}>{label}</label>
      <select className="field" id={id} name="source" defaultValue={value ?? ""}>
        <option value="">All types</option>
        {SOURCE_GROUPS.map((group) => (
          <optgroup key={group} label={group}>
            {SOURCE_FILTERS.filter(([, , g]) => g === group).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
          </optgroup>
        ))}
      </select>
    </div>
  );
}
