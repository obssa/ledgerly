"use client";

import { useEffect } from "react";
import { closedLabel, opensList } from "@/lib/closedSelect";

/**
 * An account list (AccountOptions: its options carry data-depth) is indented as a tree, a step in per level. Open, that
 * shows where each account sits; closed, the chosen account's indentation is only a gap before its words. Mounted once
 * in the root layout, like SearchableSelects and FullText, so every account list gets it without changing.
 *
 * While a list is closed, each indented option is given a label attribute with its words without the indentation (a
 * closed list shows the chosen option's label); data-closed-label marks the labels given here. When the list may open
 * (a press on it, or a key that opens it) they are taken off again, so the open list is indented; they come back when
 * it closes (a choice, or the focus leaving it). The option's own text and value are never touched: React keeps
 * rendering them (rewriting the text would leave React holding text nodes no longer in the page), and FormDrafts,
 * LiveValidation and the search box read them as before (the search box reads the text, not a label given here). An
 * option whose page gave it a label of its own is left alone.
 */

const TREE = "option[data-depth]";

function treeSelect(target: EventTarget | null): HTMLSelectElement | null {
  const select = target instanceof Element ? target.closest("select") : null;
  return select && !select.multiple && select.size <= 1 && select.querySelector(TREE) ? select : null;
}

/** Closed: each indented option shows its words without the indentation. */
function shut(select: HTMLSelectElement) {
  for (const o of Array.from(select.querySelectorAll<HTMLOptionElement>(TREE))) {
    const ours = o.dataset.closedLabel !== undefined;
    if (!ours && o.hasAttribute("label")) continue;   // the page's own label
    const words = closedLabel(o.text);
    if (words === null) {
      if (ours) {
        o.removeAttribute("label");
        delete o.dataset.closedLabel;
      }
      continue;
    }
    if (o.getAttribute("label") !== words) o.setAttribute("label", words);
    if (!ours) o.dataset.closedLabel = "";
  }
}

/** Open: every option shows its own (indented) text again. */
function reopen(select: HTMLSelectElement) {
  for (const o of Array.from(select.querySelectorAll<HTMLOptionElement>("option[data-closed-label]"))) {
    o.removeAttribute("label");
    delete o.dataset.closedLabel;
  }
}

export function ClosedSelects() {
  useEffect(() => {
    const open = new Set<HTMLSelectElement>();
    const close = (select: HTMLSelectElement) => {
      open.delete(select);
      if (select.isConnected) shut(select);
    };
    const opening = (select: HTMLSelectElement) => {
      open.add(select);
      reopen(select);
    };
    // A list left open in name only (pressed, then nothing chosen and never focused): closed once something else is used.
    const closeOthers = (except: HTMLSelectElement | null) => {
      for (const s of Array.from(open)) if (s !== except && s !== document.activeElement) close(s);
    };

    const onPress = (e: PointerEvent | MouseEvent) => {
      const select = treeSelect(e.target);
      closeOthers(select);
      if (!select || e.button !== 0) return;
      opening(select);
      // A mouse press opens the browser's list (the list keeps the focus) or the search box (which reads the options
      // as it opens, then takes the focus). A second press that closes the search box leaves the focus elsewhere.
      if (!("pointerType" in e) || e.pointerType === "mouse") {
        setTimeout(() => {
          if (open.has(select) && document.activeElement !== select && !document.querySelector("[data-select-search]")) close(select);
        }, 0);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || !opensList(e.key)) return;
      const select = treeSelect(e.target);
      if (select) opening(select);
    };
    const onChange = (e: Event) => {
      const select = treeSelect(e.target);
      if (select && open.has(select)) close(select);
    };
    const onFocusOut = (e: FocusEvent) => {
      const select = e.target instanceof HTMLSelectElement ? e.target : null;
      if (select && open.has(select)) close(select);
    };
    const onFocusIn = (e: FocusEvent) => closeOthers(treeSelect(e.target));

    // Lists that appear, and options whose words change, are closed lists (an open one is left as it is).
    const observer = new MutationObserver((records) => {
      const seen = new Set<HTMLSelectElement>();
      for (const r of records) {
        const at = r.target instanceof Element ? r.target : r.target.parentElement;
        const select = at?.closest("select");
        if (select) seen.add(select);
        for (const n of Array.from(r.addedNodes)) {
          if (n instanceof HTMLSelectElement) seen.add(n);
          else if (n instanceof Element && !(n instanceof HTMLOptionElement)) for (const s of Array.from(n.querySelectorAll("select"))) seen.add(s);
        }
      }
      for (const s of seen) if (!open.has(s) && treeSelect(s)) shut(s);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    for (const s of Array.from(document.querySelectorAll("select"))) if (treeSelect(s)) shut(s);

    // On the window, so a list's options are back before SearchableSelects (on the document) opens its search box on them.
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("mousedown", onPress, true);
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("change", onChange, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("focusin", onFocusIn, true);
    return () => {
      observer.disconnect();
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("mousedown", onPress, true);
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("change", onChange, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("focusin", onFocusIn, true);
    };
  }, []);
  return null;
}
