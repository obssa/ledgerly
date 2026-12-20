"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * The bar a document's title and buttons sit in. From a laptop's width up it stays under the app's top bar while the
 * page scrolls, so the main button is always within reach on a long invoice. The top bar's height is not fixed (its
 * tabs come and go), so it is measured, and this bar's own with it: the panel beside the document stops under both
 * (`--topbar-h`, `--docbar-h`). On a phone neither bar sticks: the buttons are in a bar at the foot of the screen.
 */
export function StickyBar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = document.documentElement;
    const top = document.querySelector<HTMLElement>("[data-topbar]");
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const el = bar.current;
        if (!el) return;
        const sticks = getComputedStyle(el).position === "sticky";
        const above = sticks && top && getComputedStyle(top).position === "sticky" ? Math.round(top.getBoundingClientRect().height) : 0;
        root.style.setProperty("--topbar-h", `${above}px`);
        root.style.setProperty("--docbar-h", `${sticks ? Math.round(el.getBoundingClientRect().height) : 0}px`);
        // Resting in its own place it has no edge; held under the top bar, a line shows where the page goes under it.
        el.toggleAttribute("data-stuck", sticks && window.scrollY > 0 && el.getBoundingClientRect().top <= above + 1);
      });
    };
    measure();
    const sizes = new ResizeObserver(measure);
    if (top) sizes.observe(top);
    if (bar.current) sizes.observe(bar.current);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
      root.style.removeProperty("--topbar-h");
      root.style.removeProperty("--docbar-h");
    };
  }, []);

  return (
    <div ref={bar}
      className="z-20 -mx-4 mb-2 border-b border-transparent bg-canvas px-4 py-2.5 transition-shadow data-[stuck]:border-line/70 data-[stuck]:shadow-[0_10px_16px_-16px_rgba(12,36,32,0.5)] sm:-mx-6 sm:px-6 md:sticky md:top-[var(--topbar-h,0px)] lg:-mx-8 lg:px-8 print:static print:m-0 print:mb-3 print:border-0 print:bg-transparent print:p-0 print:shadow-none">
      {children}
    </div>
  );
}
