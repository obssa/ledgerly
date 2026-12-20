import type { Dimension } from "@/lib/api";
import { lineTracking } from "@/lib/lineTracking";

type Tracked = { class_id?: string | null; location_id?: string | null };

/** Under a line's description on a read-only page: its class and location (or its document's), when any is set. */
export function LineTracking({ dimensions, line, doc }: { dimensions: Dimension[]; line: Tracked; doc?: Tracked }) {
  const text = lineTracking(dimensions, line, doc);
  return text ? <span className="mt-0.5 block text-xs text-muted">{text}</span> : null;
}
