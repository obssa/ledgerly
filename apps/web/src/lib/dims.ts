/* QuickBooks' report filter by class and location: what the URL asks for, checked against the company's own. */

export type Dims = { class_id?: string; location_id?: string };
export type DimChoice = { id: string; code: string; name: string };

type Query = Record<string, string | string[] | undefined>;
const one = (q: Query, k: string) => (typeof q[k] === "string" ? (q[k] as string) : undefined);

/**
 * The class and location a report is filtered by: only one of the company's active ones (anything else in the URL is
 * left out), with the words the report's header says ("Class: Retail").
 */
export function pickDims(q: Query, choices: { classes: DimChoice[]; locations: DimChoice[] }): { dims: Dims; labels: string[] } {
  const cls = choices.classes.find((c) => c.id === one(q, "class_id"));
  const loc = choices.locations.find((l) => l.id === one(q, "location_id"));
  return {
    dims: { ...(cls ? { class_id: cls.id } : {}), ...(loc ? { location_id: loc.id } : {}) },
    labels: [...(cls ? [`Class: ${cls.name}`] : []), ...(loc ? [`Location: ${loc.name}`] : [])],
  };
}

/** The filter's own fields, so a period form does not repeat them as hidden fields. */
export const DIM_FIELDS = ["class_id", "location_id"];
