"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "@/components/Link";
import { filterOptions, highlight, SEARCH_FROM, splitIndent, type ChoiceOption } from "@/lib/selectSearch";
import { transferHref } from "@/lib/transferFirst";

/**
 * A search box on every dropdown list in the app: open a list (click it, press Space or
 * Alt+↓, or just start typing on it) and type any part of a name to narrow it; ↑/↓ move, Enter or Tab chooses,
 * Esc closes. Mounted once in the root layout, so every list gets it (customers, suppliers, products, accounts,
 * classes, currencies, report filters…) without each form changing.
 *
 * The page's own <select> stays the real control: what is chosen is written to it and announced with the same
 * input and change events a person's choice makes, so React state, forms sent without JavaScript, `required`,
 * "+ Add new" and autosubmitting filters all behave as before. Short lists (under SEARCH_FROM choices), multiple
 * choice lists, disabled lists and any list marked data-search="off" keep the browser's own dropdown, as do phones
 * and tablets, whose own pickers are made for touch.
 */

interface Open {
  select: HTMLSelectElement;
  container: Element;
  seed: string;
  n: number;
}

const ADD_NEW = "__add_new__";

function optionsOf(select: HTMLSelectElement): ChoiceOption[] {
  const out: ChoiceOption[] = [];
  for (const o of Array.from(select.options)) {
    if (o.hidden) continue;
    const group = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement.label : undefined;
    // An account list (AccountOptions) says where each account sits, so a search keeps its main accounts above it.
    const depth = o.dataset.depth === undefined ? undefined : Number(o.dataset.depth);
    // The option's own words, indented: not the label ClosedSelects gives a closed account list (data-closed-label).
    const label = o.dataset.closedLabel === undefined ? o.label || o.text : o.text;
    out.push({ value: o.value, label, group, disabled: o.disabled || (o.parentElement instanceof HTMLOptGroupElement && o.parentElement.disabled), pinned: o.value === "" || o.value === ADD_NEW,
      ...(o.title ? { title: o.title } : {}), ...(o.dataset.transfer === undefined ? {} : { transfer: true }), ...(o.dataset.note ? { note: o.dataset.note } : {}), ...(depth === undefined ? {} : { depth, parent: o.dataset.parent || undefined }) });
  }
  return out;
}

function searchable(target: EventTarget | null): HTMLSelectElement | null {
  const select = target instanceof Element ? target.closest("select") : null;
  if (!select || select.multiple || select.size > 1 || select.matches(":disabled") || select.dataset.search === "off") return null;
  return select.options.length >= SEARCH_FROM ? select : null;
}

/** Writes the choice to the real <select> and tells React and the page, exactly as a person's choice would. */
function choose(select: HTMLSelectElement, value: string) {
  if (select.value !== value) {
    const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set;
    if (set) set.call(select, value);
    else select.value = value;
    select.dispatchEvent(new Event("input", { bubbles: true }));
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
}

/** The next (or previous) control after the list, for Tab: it chooses and moves on in one key. */
function focusBeside(select: HTMLSelectElement, back: boolean) {
  const root = select.ownerDocument;
  const all = Array.from(root.querySelectorAll<HTMLElement>("input, select, textarea, button, a[href], [tabindex]"))
    .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && el.getClientRects().length > 0 && !el.closest("[data-select-search]") && !el.closest("[inert]"));
  const at = all.indexOf(select);
  const next = at < 0 ? null : all[at + (back ? -1 : 1)];
  (next ?? select).focus();
}

export function SearchableSelects() {
  const [open, setOpen] = useState<Open | null>(null);
  const current = useRef<HTMLSelectElement | null>(null);
  useEffect(() => { current.current = open?.select ?? null; }, [open]);

  useEffect(() => {
    const fine = window.matchMedia("(pointer: fine)");
    let n = 0;
    const start = (select: HTMLSelectElement, seed: string) => {
      select.focus({ preventScroll: true });
      setOpen({ select, container: select.closest("dialog[open]") ?? document.body, seed, n: ++n });
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button !== 0 || !fine.matches) return;
      const select = searchable(e.target);
      if (!select) return;
      e.preventDefault();   // the browser's own list stays closed
      if (current.current === select) setOpen(null);   // a second click on the list closes it, as a dropdown does
      else start(select, "");
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (!fine.matches || e.ctrlKey || e.metaKey || e.isComposing) return;
      const select = searchable(e.target);
      if (!select) return;
      const opens = (e.altKey && (e.key === "ArrowDown" || e.key === "ArrowUp")) || e.key === "F4" || (e.key === " " && !e.altKey);
      const types = !e.altKey && e.key.length === 1 && e.key !== " ";
      if (!opens && !types) return;
      e.preventDefault();
      start(select, types ? e.key : "");
    };
    document.addEventListener("mousedown", onMouseDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onMouseDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);

  if (!open) return null;
  return createPortal(<SearchList key={open.n} open={open} onClose={() => setOpen(null)} />, open.container);
}

function SearchList({ open, onClose }: { open: Open; onClose: () => void }) {
  const { select } = open;
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState(open.seed);
  const [all] = useState(() => optionsOf(select));
  const shown = useMemo(() => filterOptions(all, query), [all, query]);
  const firstChoosable = (items: ChoiceOption[], typed: string) => {
    // While nothing is typed, start on what is chosen; once typing, on the first match (not "+ Add new").
    const current = typed === "" ? items.findIndex((o) => o.value === select.value) : -1;
    if (current >= 0) return current;
    const match = items.findIndex((o) => !o.disabled && !o.pinned && !o.context);
    return match >= 0 ? match : items.findIndex((o) => !o.disabled);
  };
  const [active, setActive] = useState(() => firstChoosable(shown, open.seed));
  const [place, setPlace] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const label = select.labels?.[0]?.textContent?.trim() || select.getAttribute("aria-label") || "the list";

  const close = useCallback((refocus: boolean) => {
    onClose();
    if (refocus && select.isConnected) select.focus({ preventScroll: true });
  }, [onClose, select]);

  const pick = (o: ChoiceOption | undefined, then: "stay" | "next" | "back") => {
    if (!o || o.disabled) return;
    choose(select, o.value);
    onClose();
    if (!select.isConnected) return;
    if (then === "stay") select.focus({ preventScroll: true });
    else focusBeside(select, then === "back");
  };

  // Under the list (or above it near the bottom of the screen), at least as wide as the list itself.
  useLayoutEffect(() => {
    const placeIt = () => {
      if (!select.isConnected) return onClose();
      const r = select.getBoundingClientRect();
      const width = Math.min(Math.max(r.width, 260), 480, window.innerWidth - 16);
      const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
      const below = window.innerHeight - r.bottom - 8;
      const above = r.top - 8;
      const up = below < 220 && above > below;
      const maxHeight = Math.min(360, Math.max(140, up ? above : below));
      setPlace({ top: up ? Math.max(8, r.top - 4 - maxHeight) : r.bottom + 4, left, width, maxHeight });
    };
    placeIt();
    const onScroll = (e: Event) => { if (!(e.target instanceof Node && box.current?.contains(e.target))) placeIt(); };
    window.addEventListener("resize", placeIt);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", placeIt);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [select, onClose]);

  // Into the search box once it is placed (a hidden box cannot take the focus), the cursor after what was typed.
  const placed = place !== null;
  useEffect(() => {
    const el = input.current;
    if (!el || !placed) return;
    el.focus({ preventScroll: true });
    const end = el.value.length;
    el.setSelectionRange(end, end);
  }, [placed]);

  // A click anywhere else closes the list without changing it.
  useEffect(() => {
    const onDown = (e: MouseEvent) => {
      if (box.current && e.target instanceof Node && box.current.contains(e.target)) return;
      if (e.target === select) return;   // the list's own button: SearchableSelects reopens it
      close(false);
    };
    document.addEventListener("mousedown", onDown, true);
    return () => document.removeEventListener("mousedown", onDown, true);
  }, [close, select]);

  useEffect(() => {
    list.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const move = (step: number) => {
    if (shown.length === 0) return;
    let at = active;
    for (let i = 0; i < shown.length; i++) {
      at = (at + step + shown.length) % shown.length;
      if (!shown[at].disabled) break;
    }
    setActive(at);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    switch (e.key) {
      case "ArrowDown": e.preventDefault(); return move(1);
      case "ArrowUp": e.preventDefault(); return move(-1);
      case "PageDown": e.preventDefault(); return move(8);
      case "PageUp": e.preventDefault(); return move(-8);
      case "Enter": e.preventDefault(); return pick(shown[active], "stay");
      case "Tab": {
        // Tab chooses what is highlighted, when it is something new, and moves on.
        e.preventDefault();
        const o = shown[active];
        if (o && !o.disabled && o.value !== select.value) return pick(o, e.shiftKey ? "back" : "next");
        onClose();
        return focusBeside(select, e.shiftKey);
      }
      case "Escape": e.preventDefault(); e.stopPropagation(); return close(true);   // not the dialog under it
    }
  };

  const listId = `${id}-list`;
  // Where a transfer from a greyed account goes: the account chosen now, when it is one.
  const chosenAccount = select.value === ADD_NEW ? "" : select.value;
  return (
    <div ref={box} data-select-search="" role="dialog" aria-label={`Search ${label}`}
      style={place ? { position: "fixed", top: place.top, left: place.left, width: place.width, zIndex: 1000 } : { position: "fixed", visibility: "hidden" }}
      className="overflow-hidden rounded-xl border border-line bg-surface text-ink shadow-[0_12px_32px_rgba(12,36,32,0.18)]">
      <div className="border-b border-line-soft p-1.5">
        <input ref={input} type="search" role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${id}-o${active}` : undefined} aria-label={`Search ${label}`}
          placeholder="Type to search" autoComplete="off" spellCheck={false} value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(firstChoosable(filterOptions(all, e.target.value), e.target.value)); }}
          onKeyDown={onKeyDown}
          className="w-full rounded-lg border border-line bg-canvas px-2.5 py-1.5 text-[13.5px] outline-none focus:border-brand focus:bg-surface" />
      </div>
      <ul ref={list} id={listId} role="listbox" aria-label={label} style={{ maxHeight: place ? place.maxHeight - 52 : 300 }} className="overflow-y-auto overscroll-contain py-1">
        {shown.length === 0 && <li className="px-3 py-2 text-[13px] text-muted" role="presentation">No match for “{query}”</li>}
        {shown.map((o, i) => {
          const heading = o.group && o.group !== shown[i - 1]?.group ? o.group : null;
          const chosen = o.value === select.value;
          const { indent, text } = splitIndent(o.label);
          return [
            heading && <li key={`g${i}`} role="presentation" className="px-3 pb-0.5 pt-2 text-[11px] font-bold uppercase tracking-wide text-faint">{heading}</li>,
            <li key={`o${i}`} id={`${id}-o${i}`} data-index={i} role="option" aria-selected={chosen} aria-disabled={o.disabled || undefined}
              title={o.title ?? text}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => { if (!o.disabled && i !== active) setActive(i); }}
              onClick={() => pick(o, "stay")}
              className={`flex cursor-pointer gap-2 px-3 py-1.5 text-[13.5px] ${o.disabled && o.title ? "items-start" : "items-center"} ${o.disabled ? "cursor-default text-faint" : ""} ${i === active ? "bg-brand-tint" : ""} ${o.value === ADD_NEW ? "font-semibold text-brand" : ""} ${o.value === "" ? "text-muted" : ""}`}>
              {/* A long name wraps onto a second line (then ends in …) under its own words, the tree's indent kept. */}
              {indent && <span aria-hidden="true" className="shrink-0 whitespace-pre">{indent}</span>}
              <span className="min-w-0 flex-1">
                <span className="line-clamp-2 break-words">
                  {highlight(text, o.pinned ? "" : query).map((p, k) => p.hit ? <strong key={k} className="font-bold text-ink">{p.text}</strong> : <span key={k}>{p.text}</span>)}
                </span>
                {/* Why it is greyed, in the list itself (1 Jan 2027: it was said on hover only). */}
                {o.disabled && o.title && <span data-why="" className="mt-0.5 block break-words text-[12px] leading-snug text-muted">{o.title}</span>}
                {/* For the pointer only: a choice holds no link for the keyboard, which has the one under the list (TransferFirst). */}
                {o.transfer && (
                  <Link href={transferHref(o.value, chosenAccount)} target="_blank" tabIndex={-1} aria-hidden="true" data-transfer-first="" onClick={onClose}
                    className="text-[12px] font-semibold text-brand hover:underline">Transfer from this account</Link>
                )}
              </span>
              {o.note && <span className="num shrink-0 text-[12px] text-muted">{o.note}</span>}
              {chosen && <span aria-hidden="true" className="text-brand">✓</span>}
            </li>,
          ];
        })}
      </ul>
      <div className="border-t border-line-soft px-3 py-1 text-[11px] text-faint" aria-hidden="true">
        {shown.filter((o) => !o.pinned).length} of {all.filter((o) => !o.pinned).length} · ↑↓ move · Enter choose · Esc close
      </div>
    </div>
  );
}
