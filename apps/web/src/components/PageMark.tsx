"use client";

import { useHtmlMark } from "@/lib/htmlMarks";

/** Marks <html> with `attr` while the page it is in is on the screen (lib/htmlMarks.ts). Draws nothing. */
export function PageMark({ attr }: { attr: string }) {
  useHtmlMark(attr);
  return null;
}
