"use client";

import { useEffect } from "react";

/**
 * How far down the bars at the top of the window reach, for an entry page's title to stay under them (28 Dec 2026).
 *
 * From a tablet up the header bar stays at the top while the page scrolls, and on an entry page the page's title (the
 * document and its number, PageTitle) stays under it (app/globals.css). Neither has a fixed height: the header bar
 * wraps on a narrow window and the title can take two lines, so both are measured, on every page and as they change:
 *   --shell-top  the header bar's height while it stays in place, else 0;
 *   --title-h    the entry page's title bar's height while it stays in place, else 0.
 * The page reads them to keep a field brought into view (Tab, a check pointing at it) clear of both bars.
 */
export function EntryFrame() {
  useEffect(() => {
    const root = document.documentElement;
    let frame = 0;
    let watched: Element | null = null;
    const sizes = new ResizeObserver(() => measure());
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const top = document.querySelector<HTMLElement>("[data-topbar]");
        const sticks = (el: HTMLElement | null) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).position === "sticky";
        root.style.setProperty("--shell-top", `${sticks(top) ? Math.round(top!.getBoundingClientRect().height) : 0}px`);
        // The title shown (pages kept hidden by the router have one too, with no box).
        const title = Array.from(document.querySelectorAll<HTMLElement>("[data-page-title]")).find((t) => t.getClientRects().length > 0) ?? null;
        root.style.setProperty("--title-h", `${sticks(title) ? Math.round(title!.getBoundingClientRect().height) : 0}px`);
        if (title !== watched) {
          if (watched) sizes.unobserve(watched);
          if (title) sizes.observe(title);
          watched = title;
        }
      });
    };
    measure();
    const top = document.querySelector("[data-topbar]");
    if (top) sizes.observe(top);
    // A new page brings its own title; the entry mark on <html> changes whether it stays in place.
    const pages = new MutationObserver(measure);
    pages.observe(root, { attributes: true, attributeFilter: ["data-entry-page", "data-marks-ready"] });
    const content = document.getElementById("content");
    if (content) pages.observe(content, { childList: true });
    window.addEventListener("resize", measure);
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      pages.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  return null;
}
