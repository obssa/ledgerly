import type { DimChoice, Dims } from "@/lib/dims";

/**
 * QuickBooks' report filter: a class and a location, inside a report's period form (its fields ride along with the
 * rest of the form). Shown only for what the company has.
 */
export function DimensionFilter({ choices, dims }: { choices: { classes: DimChoice[]; locations: DimChoice[] }; dims: Dims }) {
  return (
    <>
      {choices.classes.length > 0 && (
        <div>
          <label className="field-label" htmlFor="filter-class">Class</label>
          <select className="field" id="filter-class" name="class_id" defaultValue={dims.class_id ?? ""}>
            <option value="">All classes</option>
            {choices.classes.map((c) => <option key={c.id} value={c.id}>{c.code} {c.name}</option>)}
          </select>
        </div>
      )}
      {choices.locations.length > 0 && (
        <div>
          <label className="field-label" htmlFor="filter-location">Location</label>
          <select className="field" id="filter-location" name="location_id" defaultValue={dims.location_id ?? ""}>
            <option value="">All locations</option>
            {choices.locations.map((l) => <option key={l.id} value={l.id}>{l.code} {l.name}</option>)}
          </select>
        </div>
      )}
    </>
  );
}

/** Under a balance sheet, trial balance or cash flow filtered by class or location: why it may not balance. */
export function FilteredNote({ dims }: { dims: Dims }) {
  if (!dims.class_id && !dims.location_id) return null;
  return (
    <p role="note" className="mb-3 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
      Filtered by class or location: only the lines that carry it are counted, as QuickBooks does. Lines without one (the
      receivable, payable and bank sides, tax) are left out, so the statement may not balance.
    </p>
  );
}
