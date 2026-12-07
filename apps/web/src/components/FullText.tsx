"use client";

import { useEffect } from "react";
import { shownWhenClosed } from "@/lib/closedSelect";
import { nextTip, tipsAllowed } from "@/lib/fullText";

/**
 * Long words in a narrow field can be read in full: every closed list and single-line text box whose text is wider
 * than its box shows the whole of it as a hover tip (its title), for a list the chosen choice's words. Mounted once in
 * the root layout, like LiveValidation and AmountFormat, so every form gets it without changing. The tip follows
 * typing, choosing, a list's choices changing and the window's width, and goes once the text fits.
 *
 * Fields LiveValidation explains with their title (a pattern, data-message), secrets and sign-in codes get no tip, and
 * a title the page gave a field itself is never replaced: the tips given here are marked data-fulltext.
 */

type Field = HTMLInputElement | HTMLSelectElement;

function fieldOf(t: EventTarget | null): Field | null {
  if (t instanceof HTMLSelectElement || t instanceof HTMLInputElement) return t;
  if (t instanceof HTMLOptionElement || t instanceof HTMLOptGroupElement) return t.closest("select");
  return null;
}

function allowed(el: Field): boolean {
  if (el.closest("[data-select-search]")) return false; // the search box of a dropdown list
  const select = el instanceof HTMLSelectElement;
  return tipsAllowed({
    kind: select ? "select" : el.type,
    name: el.name,
    id: el.id,
    autocomplete: el.getAttribute("autocomplete") ?? "",
    explained: (!select && el.pattern !== "") || el.dataset.message !== undefined,
    multiple: select && (el.multiple || el.size > 1),
  });
}

let ctx: CanvasRenderingContext2D | null = null;

/** The field's words, and whether they are wider than its box; null while it is not shown. */
function measure(el: Field): { text: string; overflows: boolean } | null {
  if (el.getClientRects().length === 0) return null;
  if (el instanceof HTMLInputElement) return { text: el.value, overflows: el.scrollWidth > el.clientWidth + 1 };
  // What the closed list shows: an account list's choice without its tree indentation (ClosedSelects).
  const chosen = el.options[el.selectedIndex];
  const text = chosen ? shownWhenClosed(chosen.text, chosen.dataset.depth !== undefined) : "";
  if (text.trim() === "") return { text: "", overflows: false };
  ctx ??= document.createElement("canvas").getContext("2d");
  if (!ctx) return null;
  const cs = getComputedStyle(el);
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  // A list drawn by the browser keeps room for its arrow inside the box (as the walkthrough's cut-off check measures).
  const room = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - (cs.appearance === "none" ? 0 : 20);
  return { text, overflows: ctx.measureText(text).width > room + 1 };
}

function refresh(el: Field) {
  if (!el.isConnected || !allowed(el)) return;
  const seen = measure(el);
  if (!seen) return;
  const next = nextTip({ title: el.getAttribute("title") ?? "", mine: el.dataset.fulltext ?? null }, seen.text, seen.overflows);
  if (!next) return;
  if (next.title === null) el.removeAttribute("title");
  else if (el.getAttribute("title") !== next.title) el.setAttribute("title", next.title);
  if (next.mine === null) delete el.dataset.fulltext;
  else el.dataset.fulltext = next.mine;
}

const FIELDS = "select, input";

export function FullText() {
  useEffect(() => {
    const waiting = new Set<Field>();
    let frame = 0;
    let everything = false;
    const flush = () => {
      frame = 0;
      const list = everything ? Array.from(document.querySelectorAll<Field>(FIELDS)) : Array.from(waiting);
      everything = false;
      waiting.clear();
      for (const el of list) refresh(el);
    };
    const later = (el: Field | null) => {
      if (!el) return;
      waiting.add(el);
      if (!frame) frame = requestAnimationFrame(flush);
    };
    const all = () => {
      everything = true;
      if (!frame) frame = requestAnimationFrame(flush);
    };

    // Pointing at a field: its tip is made right away, before the browser shows it.
    const onOver = (e: Event) => {
      const el = fieldOf(e.target);
      if (el) refresh(el);
    };
    const onChange = (e: Event) => later(fieldOf(e.target));

    const observer = new MutationObserver((records) => {
      for (const r of records) {
        const at = r.target instanceof Element ? r.target : r.target.parentElement;
        if (!at) continue;
        later(fieldOf(at) ?? at.closest("select"));
        if (r.type !== "childList") continue;
        for (const n of Array.from(r.addedNodes)) {
          if (n instanceof HTMLSelectElement || n instanceof HTMLInputElement) later(n);
          else if (n instanceof Element) for (const el of Array.from(n.querySelectorAll<Field>(FIELDS))) later(el);
        }
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["value", "selected", "class", "style"] });

    all();
    document.fonts?.ready.then(all, () => {});
    document.addEventListener("mouseover", onOver, true);
    document.addEventListener("focusin", onChange, true);
    document.addEventListener("input", onChange, true);
    document.addEventListener("change", onChange, true);
    window.addEventListener("resize", all);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("mouseover", onOver, true);
      document.removeEventListener("focusin", onChange, true);
      document.removeEventListener("input", onChange, true);
      document.removeEventListener("change", onChange, true);
      window.removeEventListener("resize", all);
    };
  }, []);
  return null;
}
