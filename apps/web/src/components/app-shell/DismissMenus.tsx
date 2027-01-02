"use client";

import { useEffect } from "react";

/**
 * A toolbar's panel (components/report/BarPanel) is put under its own button as it opens, or as near to it as the
 * bar's width lets it. Without JavaScript it opens at the bar's left end.
 */
function place(details: HTMLDetailsElement) {
  const panel = details.querySelector<HTMLElement>(":scope > .bar-panel:not(.bar-panel-wide)");
  const bar = panel?.offsetParent;
  const button = details.querySelector("summary");
  if (!panel || !bar || !button || !details.open) return;
  const left = button.getBoundingClientRect().left - bar.getBoundingClientRect().left;
  panel.style.left = `${Math.round(Math.max(0, Math.min(left, bar.clientWidth - panel.offsetWidth)))}px`;
}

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
      // The button pressed opens its panel right after this: put in its place before it is drawn.
      const pressed = on?.closest("details[data-bar-panel] > summary")?.parentElement;
      if (pressed instanceof HTMLDetailsElement) requestAnimationFrame(() => place(pressed));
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
    // Opened some other way: a refused period, a guided tour, the keyboard. ("toggle" does not bubble.)
    const toggled = (e: Event) => {
      if (e.target instanceof HTMLDetailsElement && e.target.matches("details[data-bar-panel][open]")) place(e.target);
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    document.addEventListener("toggle", toggled, true);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
      document.removeEventListener("toggle", toggled, true);
    };
  }, []);
  return null;
}
