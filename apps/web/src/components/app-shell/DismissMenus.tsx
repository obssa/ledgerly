"use client";

import { useEffect } from "react";

/**
 * The drop-down menus (the company switcher, the person's menu, a document's More, a report's toolbar panels) are
 * <details> elements, which stay open until clicked again. This closes them as a menu should: a click anywhere else,
 * a link chosen in the menu (the page it opens may be this one, drawn again under the menu), or Escape (focus goes
 * back to the menu's button).
 *
 * Not closed by: the buttons of a guided tour, which point at what an open panel holds ([data-tour-layer]); a link
 * inside [data-stay-open], which changes what the open panel itself shows (a report's column order).
 */
export function DismissMenus() {
  useEffect(() => {
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details[data-menu][open]")];
    const click = (e: MouseEvent) => {
      const on = e.target instanceof Element ? e.target : null;
      if (on?.closest("[data-tour-layer]")) return;
      const link = on?.closest("a[href]");
      const chosen = link && !link.closest("[data-stay-open]") ? link : null;
      for (const d of open()) if (!d.contains(on) || (chosen && d.contains(chosen))) d.open = false;
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      for (const d of open()) {
        d.open = false;
        if (d.contains(document.activeElement)) d.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);
  return null;
}
