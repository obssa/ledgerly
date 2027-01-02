"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Icon } from "@/components/app-shell/Icon";
import { tourById } from "@/content/assist/tours";
import { bubbleAt, nextStep, onPage, pageOf, pathOfStart, startHolds, stepFor, type Tour, type TourStep } from "@/lib/assist/tours";
import { FROM_HERE, moveTour, stopTour, type TourAt } from "./tour";

/*
 * Plays a guided tour on the real page: a ring round the field or button a step is about, and beside it a bubble
 * that says what it is for, with Back, Next and Stop. The person does the typing; the player presses nothing and
 * changes nothing, save that it opens the toolbar panel a field stands in (a report's Period, View …) and shuts it
 * when the tour moves on, which only shows what is there. Ours, not a library's, because the app's pop-up windows are the browser's own modal dialogs: what
 * is drawn outside an open one lies under it and cannot be clicked, so the ring and the bubble are drawn inside it.
 *
 * A tour may go from one page to another (from a list to the record opened from it): each step knows the page it is
 * on, and the tour goes on by itself when the person opens that page.
 */

/** The first match that is on the screen: the app keeps the page before this one in the document, hidden. */
function seen(selector: string): HTMLElement | null {
  let found: NodeListOf<HTMLElement>;
  try {
    found = document.querySelectorAll<HTMLElement>(selector);
  } catch {
    return null;   // a selector this browser does not read: the step waits, and the browser test says so
  }
  for (const el of found) {
    if (el.getClientRects().length === 0 || el.closest("[hidden], [inert]")) continue;
    // What a closed menu holds is laid out but not drawn, so it still has a place on the page: ask the browser.
    if (typeof el.checkVisibility === "function" && !el.checkVisibility()) continue;
    if (getComputedStyle(el).visibility === "hidden") continue;
    return el;
  }
  return null;
}

/** The closed panel of a report's toolbar (components/report/BarPanel) that holds the target, on the page shown. */
function shutPanel(selector: string): HTMLDetailsElement | null {
  let found: NodeListOf<HTMLElement>;
  try {
    found = document.querySelectorAll<HTMLElement>(selector);
  } catch {
    return null;
  }
  for (const el of found) {
    const panel = el.closest<HTMLDetailsElement>("details[data-bar-panel]:not([open])");
    if (panel && panel.getClientRects().length > 0 && !el.closest("[hidden], [inert]")) return panel;
  }
  return null;
}

const missing = (step: TourStep) => !step.target || (seen(step.target) === null && shutPanel(step.target) === null);
const there = (selector: string) => seen(selector) !== null;

type Standing =
  | "found"     // what the step points at is on the screen (or it points at nothing)
  | "looking"   // not on the screen yet: the page may still be arriving
  | "late"      // still not there after a moment
  | "covered";  // there, but a pop-up window is open over the page

export function TourPlayer({ at, may }: { at: TourAt; may: readonly string[] }) {
  const pathname = usePathname();
  const tour = tourById(at.id);
  // A tour that is not there, or of a task the person's role cannot do (a link written by hand), is not played.
  const gone = !tour || at.step >= tour.steps.length || !(may.includes(tour.may) || may.includes("*"));
  // Asked for by a link: it begins with the first step that is on the page the link opened.
  const from = !gone && at.step === FROM_HERE ? Math.max(0, stepFor(tour, pathname)) : null;
  useEffect(() => {
    if (gone) stopTour();
    else if (from !== null) moveTour(from);
  }, [gone, from]);
  return gone || at.step < 0 ? null : <Playing tour={tour} index={at.step} />;
}

function Playing({ tour, index }: { tour: Tour; index: number }) {
  const step = tour.steps[index];
  const last = index === tour.steps.length - 1;
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams().toString();
  // The page this step is on, and whether the person is somewhere else (another page, or another tab of the first).
  const page = pageOf(tour, index);
  const home = page === pathOfStart(tour.start);
  const elsewhere = !onPage(page, pathname) || (home && !startHolds(tour.start, search));
  const away = useRef(elsewhere);
  const held = useRef<string | null>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [standing, setStanding] = useState<Standing>("looking");
  const ring = useRef<HTMLDivElement>(null);
  const bubble = useRef<HTMLElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const direction = useRef<1 | -1>(1);
  const focusedOn = useRef<string | null>(null);
  const wantsCursor = useRef(false);
  const look = useRef<() => void>(() => {});

  useEffect(() => {
    const began = performance.now();
    let brought = false;
    let tidied = false;
    let bound: HTMLElement | null = null;
    let onward = 0;

    const done = () => moveTour(nextStep(tour, index, 1, missing, there));
    const onPress = () => done();
    const onChoice = (e: Event) => {
      const value = (e.target as HTMLSelectElement).value;
      // "+ Add new" opens a window to add one: the choice is made when that is saved.
      if (value && !value.startsWith("__")) onward = window.setTimeout(done, 400);
    };
    const bind = (el: HTMLElement | null) => {
      if (el === bound) return;
      bound?.removeEventListener("click", onPress);
      bound?.removeEventListener("change", onChoice);
      bound = el;
      if (step.needs === "press") el?.addEventListener("click", onPress);
      if (step.needs === "choice") el?.addEventListener("change", onChoice);
    };

    const measure = () => {
      const dialog = document.querySelector<HTMLElement>("dialog[open]");
      setHost(dialog ?? document.body);
      // A menu's step, when what it holds already stands on the page: on to the next.
      if (step.unless && there(step.unless) && index > 0 && index < tour.steps.length - 1) {
        moveTour(nextStep(tour, index, direction.current, missing, there));
        return;
      }
      let el = step.target ? seen(step.target) : null;
      if (step.target && !el) {
        const panel = shutPanel(step.target);
        if (panel) {
          panel.open = true;
          el = seen(step.target);
        }
      }
      // A panel the step is not about would lie over what it is about.
      if (!tidied && (el || !step.target)) {
        tidied = true;
        for (const p of document.querySelectorAll<HTMLDetailsElement>("details[data-bar-panel][open]")) if (!p.contains(el)) p.open = false;
      }
      bind(el);
      let now: Standing = "found";
      if (step.target && !el) {
        if (step.optional) {
          // Left out once the page is plainly there: the next thing the tour always shows is on the screen.
          const ahead = direction.current === 1 ? tour.steps.slice(index + 1) : tour.steps.slice(0, index).reverse();
          const sure = ahead.find((s) => s.target && !s.optional);
          if (sure?.target ? seen(sure.target) !== null : performance.now() - began > 600) {
            moveTour(nextStep(tour, index, direction.current, missing, there));
            return;
          }
        }
        // On another page there is nothing to wait for; on the right one the page may still be arriving.
        now = performance.now() - began > (away.current ? 300 : 1200) ? "late" : "looking";
      } else if (el && dialog && !dialog.contains(el)) {
        now = "covered";
      }
      setStanding(now);

      // The bar at the top of the window stays in place from a tablet up, and the page moves under it: how far down
      // it reaches. On a form, the form's title bar stays under it too (PageTitle on an entry page). Not under a pop-up
      // window, which lies over both.
      const bar = dialog ? null : document.querySelector<HTMLElement>("[data-topbar]");
      const title = dialog ? null : Array.from(document.querySelectorAll<HTMLElement>("[data-page-title]")).find((t) => t.getClientRects().length > 0 && getComputedStyle(t).position === "sticky");
      const under = Math.max(0, bar && getComputedStyle(bar).position === "sticky" ? bar.getBoundingClientRect().bottom : 0, title && !(el && title.contains(el)) ? title.getBoundingClientRect().bottom : 0);

      const shown = now === "found" && el ? el : null;
      if (shown && !brought) {
        brought = true;
        const r = shown.getBoundingClientRect();
        // A toolbar's button may stand past the side of a phone's screen: its row scrolls sideways.
        const aside = r.width <= window.innerWidth && (r.left < 0 || r.right > window.innerWidth);
        if (r.top < under + 12 || r.bottom > window.innerHeight - 96 || aside) {
          const margin = shown.style.scrollMarginTop;
          shown.style.scrollMarginTop = `${Math.round(under) + 20}px`;
          shown.scrollIntoView({
            block: r.height > window.innerHeight * 0.6 ? "start" : "center", inline: "nearest",
            behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
          });
          shown.style.scrollMarginTop = margin;
        }
      }

      // Inside a pop-up window "fixed" may be measured from the window's own corner: the probe says from where.
      const from = probe.current?.getBoundingClientRect();
      const [dx, dy] = [from?.left ?? 0, from?.top ?? 0];
      const box = shown?.getBoundingClientRect() ?? null;
      if (ring.current) {
        // Never drawn over the bar at the top: of something that reaches under it, the part below it is ringed.
        const top = box ? Math.max(box.top - 5, under ? under + 4 : -Infinity) : 0;
        const height = box ? box.top + box.height + 5 - top : 0;
        ring.current.style.display = box && height >= 14 ? "block" : "none";
        if (box) {
          ring.current.style.top = `${top - dy}px`;
          ring.current.style.left = `${box.left - 5 - dx}px`;
          ring.current.style.width = `${box.width + 10}px`;
          ring.current.style.height = `${height}px`;
        }
      }
      if (bubble.current) {
        const phone = window.innerWidth < 640;
        // The Help panel, when open on a wider window, takes the right 400 px: the bubble stays clear of it.
        const panel = !phone && document.documentElement.hasAttribute("data-assist-open") ? 400 : 0;
        const at = bubbleAt(box, { width: bubble.current.offsetWidth, height: bubble.current.offsetHeight },
          { width: document.documentElement.clientWidth - panel, height: window.innerHeight }, { phone, alone: !step.target });
        bubble.current.style.top = `${at.top - dy}px`;
        bubble.current.style.left = `${at.left - dx}px`;
        bubble.current.style.visibility = "visible";
        // Only now can the cursor be put on Next: a button that is not shown yet does not take it.
        if (wantsCursor.current && !dialog) {
          wantsCursor.current = false;
          next.current?.focus({ preventScroll: true });
        }
      }
    };
    look.current = measure;

    let queued = false;
    const soon = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        measure();
      });
    };
    const first = window.setTimeout(measure, 0);
    const again = window.setInterval(measure, 250);
    window.addEventListener("scroll", soon, true);
    window.addEventListener("resize", soon);
    return () => {
      look.current = () => {};
      window.clearTimeout(first);
      window.clearTimeout(onward);
      window.clearInterval(again);
      window.removeEventListener("scroll", soon, true);
      window.removeEventListener("resize", soon);
      bind(null);
    };
  }, [tour, index, step]);

  useEffect(() => {
    away.current = elsewhere;
  }, [elsewhere]);

  // A step that says "open this" is done when the person has: the page the next step is on is the one now open. Not
  // straight after Back from that page, where they are still on it and have asked to see this step again.
  useEffect(() => {
    if (held.current !== null && held.current !== pathname) held.current = null;
    if (step.needs !== "open" || index >= tour.steps.length - 1 || held.current === pathname) return;
    if (onPage(pageOf(tour, index + 1), pathname) && !onPage(pageOf(tour, index), pathname)) moveTour(index + 1);
  }, [tour, index, step, pathname]);

  // The cursor starts on Next, so Enter walks through the tour; after that it stays wherever the person puts it.
  // Again on each page the tour comes to, where the app has just moved the cursor to the top of the new page; never
  // inside a pop-up window, whose first field the cursor belongs in.
  useEffect(() => {
    if (!host) return;
    if (host === document.body && focusedOn.current !== pathname) {
      focusedOn.current = pathname;
      wantsCursor.current = true;
    }
    // The bubble has just been drawn into the page (or into a pop-up window): placed and shown at once.
    look.current();
  }, [host, pathname]);

  const stop = () => {
    stopTour();
    document.querySelector<HTMLElement>("[data-assist-button]")?.focus();
  };
  const go = (way: 1 | -1) => {
    direction.current = way;
    if (way === 1 && last) return stop();
    const to = nextStep(tour, index, way, missing, there);
    if (way === -1 && tour.steps[to].needs === "open") held.current = pathname;
    moveTour(to);
  };

  if (!host) return null;
  return createPortal(
    <div data-tour-layer="" className="print:hidden">
      <div ref={probe} aria-hidden="true" className="pointer-events-none fixed left-0 top-0 size-0" />
      <div ref={ring} data-tour-ring="" aria-hidden="true" style={{ display: "none" }}
        className="pointer-events-none fixed z-[57] rounded-[10px] shadow-[0_0_0_3px_var(--color-brand),0_0_0_9px_color-mix(in_srgb,var(--color-brand)_22%,transparent)] motion-safe:transition-[top,left,width,height] motion-safe:duration-150" />
      <section ref={bubble} role="region" aria-label={`Guided tour: ${tour.title}`} data-tour={tour.id} data-tour-step={index}
        data-tour-standing={standing} style={{ visibility: "hidden" }}
        // Esc stops the tour, except inside a pop-up window, where Esc is the window's own way to close.
        onKeyDown={(e) => { if (e.key === "Escape" && host === document.body) { e.stopPropagation(); stop(); } }}
        className="fixed z-[58] w-[calc(100vw-16px)] rounded-xl border border-line bg-surface p-4 shadow-[0_18px_50px_-18px_rgba(12,36,32,0.55)] sm:w-[340px]">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-[11px] font-bold uppercase tracking-[0.08em] text-muted">{tour.title}</p>
          <button type="button" data-tour-stop="" onClick={stop} aria-label="Stop the tour" title="Stop the tour (Esc)"
            className="-mr-1.5 -mt-1 grid size-8 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
            <Icon name="close" className="size-4" />
          </button>
        </div>
        <div role="progressbar" aria-label="How far through the tour" aria-valuemin={1} aria-valuemax={tour.steps.length} aria-valuenow={index + 1}
          className="mt-1 h-1 overflow-hidden rounded-full bg-line-soft">
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round(((index + 1) / tour.steps.length) * 100)}%` }} />
        </div>
        <div aria-live="polite" aria-atomic="true">
          <p className="mt-3 text-[15px] font-bold leading-snug">{step.title}</p>
          <p className="mt-1 text-sm leading-relaxed">{step.text}</p>
          {standing === "covered" && (
            <p className="mt-2 rounded-lg bg-canvas px-2.5 py-2 text-[13px] leading-relaxed">A window is open over the page. Finish or close it, and the tour goes on.</p>
          )}
          {standing === "late" && (
            <p className="mt-2 rounded-lg bg-canvas px-2.5 py-2 text-[13px] leading-relaxed">
              {!elsewhere ? "This is not on the page yet. It shows once the step before is done."
                : page.includes("*") ? "This is on another page: the one the step before opens." : "This is on another page."}
            </p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="button" data-tour-back="" className="btn" disabled={index === 0} onClick={() => go(-1)}>Back</button>
          <button ref={next} type="button" data-tour-next="" className="btn btn-primary" onClick={() => go(1)}>{last ? "Done" : "Next"}</button>
          {standing === "late" && elsewhere && !page.includes("*") && (
            <button type="button" className="btn" onClick={() => router.push(home ? tour.start : page)}>Go to the page</button>
          )}
        </div>
      </section>
    </div>,
    host,
  );
}
