"use client";

import type { ReactNode } from "react";

/**
 * Prints the page, or saves it as PDF from the browser's print dialog. While it prints, the page is titled as the
 * paper should be ("Tax invoice INV-0042"): the browser puts the title on the paper and makes the file name of it.
 * In a menu, the menu closes first.
 */
export function PrintPage({ title, className = "btn", children }: { title?: string; className?: string; children: ReactNode }) {
  return (
    <button type="button" className={className} onClick={(e) => {
      const menu = e.currentTarget.closest<HTMLDetailsElement>("details[data-menu]");
      if (menu) menu.open = false;
      const before = document.title;
      if (title) document.title = title;
      window.print();
      document.title = before;
    }}>{children}</button>
  );
}
