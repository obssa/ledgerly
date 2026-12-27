"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

/**
 * The box around a form's lines (a table with class line-cards): the lines never scroll sideways (28 Dec 2026). The
 * table fills the width it is given and its columns share it; where even their narrowest is wider than the box (many
 * columns on a laptop, or the assistant's panel open beside the form), each line is shown as a card of its labelled
 * fields instead, the fields wrapping downward, as a phone shows them (app/globals.css, [data-stacked]). It goes back
 * to a table as soon as the box is wide enough again. The table is the same either way, for screen readers and for
 * every field's name and id.
 */
export function LineTable({ children, className = "" }: { children: ReactNode; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [stacked, setStacked] = useState(false);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const check = () => {
      // A phone shows cards anyway (below 640px).
      if (window.innerWidth < 640) return;
      // Measured as a table every time, so a column taken away (Customize this form) brings the table back too. The
      // mark is put back before the browser paints, so nothing flickers.
      const was = el.hasAttribute("data-stacked");
      if (was) el.removeAttribute("data-stacked");
      const over = el.scrollWidth > el.clientWidth + 1;
      if (was) el.setAttribute("data-stacked", "");
      if (over !== was) setStacked(over);
    };
    check();
    const sizes = new ResizeObserver(check);
    sizes.observe(el);
    const table = el.querySelector(":scope > table");
    if (table) sizes.observe(table);
    // A column or a line added or taken away, which may not change the size of the cards.
    const parts = new MutationObserver(check);
    if (table) parts.observe(table, { childList: true, subtree: true });
    return () => {
      sizes.disconnect();
      parts.disconnect();
    };
  }, []);
  return (
    <div ref={box} data-line-table="" data-stacked={stacked ? "" : undefined} className={`overflow-x-auto ${className}`}>
      {children}
    </div>
  );
}
