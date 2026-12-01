"use client";

import { useEffect } from "react";

/**
 * The top bar's drop-down menus (the company switcher, the person's menu) are <details> elements, which stay open
 * until clicked again. This closes them as a menu should: a click anywhere else, or Escape (focus goes back to the
 * menu's button).
 */
export function DismissMenus() {
  useEffect(() => {
    const open = () => [...document.querySelectorAll<HTMLDetailsElement>("details[data-menu][open]")];
    const click = (e: MouseEvent) => {
      for (const d of open()) if (!d.contains(e.target as Node)) d.open = false;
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
