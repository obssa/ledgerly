import type { Dimension } from "./api";

type Tracked = { class_id?: string | null; location_id?: string | null };

/**
 * What a line of a document says about where it belongs (step 8): "Class Retail · Location Bole". A line without its
 * own class or location takes its document's (one for the whole transaction, or saved before lines had their own).
 * Empty when neither is set. Names come from the company's dimensions; an unknown id is left out.
 */
export function lineTracking(dimensions: Dimension[], line: Tracked, doc: Tracked = {}): string {
  const name = (id: string | null | undefined) => (id ? dimensions.find((d) => d.id === id)?.name : undefined);
  const cls = name(line.class_id ?? doc.class_id);
  const loc = name(line.location_id ?? doc.location_id);
  return [cls && `Class ${cls}`, loc && `Location ${loc}`].filter(Boolean).join(" · ");
}
