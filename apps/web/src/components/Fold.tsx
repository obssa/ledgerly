"use client";

import { useSyncExternalStore, type AnchorHTMLAttributes, type ReactNode } from "react";
import Link from "@/components/Link";
import { collapseParam, toggleCollapse, type Collapse } from "@/lib/trialTree";
import { collapseOf, isFolded, isHidden, NOTHING_FOLDED, withCollapse } from "@/lib/fold";
import { shownAll } from "@/lib/shownPage";

/*
 * Folding a report's groups and parent accounts in place (lib/fold.ts): the ▸/▾, "Collapse all" and "Expand all"
 * hide and show rows the page already has, so nothing loads and the page stays where it is. What is folded lives in
 * the address (`collapse`), changed without leaving the page, so a reload, the files, Print, Save, the filters and
 * the way back from a ledger all keep it.
 */

const CHANGE = "eb-fold-change";

function subscribe(changed: () => void) {
  window.addEventListener(CHANGE, changed);
  window.addEventListener("popstate", changed);
  return () => {
    window.removeEventListener(CHANGE, changed);
    window.removeEventListener("popstate", changed);
  };
}

/** The `collapse` in the address now; null while the page is drawn on the server or hydrated (the server's own then). */
function useCollapseValue(): string | null {
  return useSyncExternalStore(subscribe, () => new URLSearchParams(window.location.search).get("collapse") ?? "", () => null);
}

function useCollapse(): Collapse | null {
  const v = useCollapseValue();
  return v === null ? null : collapseOf(v ? `collapse=${encodeURIComponent(v)}` : "");
}

/** Fold to `next`: the address changes in place (no page load, no scroll), then every fold control redraws. */
function setCollapse(next: Collapse) {
  const url = new URL(window.location.href);
  const v = collapseParam(next);
  if (v) url.searchParams.set("collapse", v); else url.searchParams.delete("collapse");
  window.history.replaceState(null, "", url);
  window.dispatchEvent(new Event(CHANGE));
}

/** Every group and parent on the page that folds ("Collapse all" while all are folded, then one opened). */
const pageKeys = () => [...new Set(shownAll("[data-fold-key]").map((b) => b.dataset.foldKey!))];

/** A report row: hidden while a group or parent it sits in is folded (or, for a folded line, while its own is open). */
export function FoldRow({ hiders, variantOf, hidden, className, children }: {
  hiders: string[]; variantOf?: string; hidden: boolean; className?: string; children: ReactNode;
}) {
  const c = useCollapse();
  return <tr hidden={c ? isHidden({ hiders, variantOf }, c) : hidden} className={className}>{children}</tr>;
}

/** The ▸/▾ beside a group or parent account. */
export function FoldToggle({ foldKey, label, folded: initially }: { foldKey: string; label: string; folded: boolean }) {
  const c = useCollapse();
  const folded = c ? isFolded(foldKey, c) : initially;
  return (
    <button type="button" data-fold-key={foldKey} aria-expanded={!folded} aria-label={`${folded ? "Expand" : "Collapse"} ${label}`}
      title={folded ? "Show what is in it" : "Fold into one line"}
      className="-mx-1 rounded px-1 text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-brand print:hidden"
      onClick={() => {
        const now = collapseOf(window.location.search);
        setCollapse(toggleCollapse(now, foldKey, pageKeys().filter((k) => isFolded(k, now))));
        // The row clicked is swapped for its folded or open line: keep the keyboard on that line's ▸/▾.
        requestAnimationFrame(() => document.querySelector<HTMLElement>(`tr:not([hidden]) [data-fold-key="${CSS.escape(foldKey)}"]`)?.focus());
      }}>
      {folded ? "▸" : "▾"}
    </button>
  );
}

/** "Collapse all" and "Expand all". */
export function FoldAll({ className }: { className?: string }) {
  return (
    <span className={`flex gap-3 text-[13px] font-semibold print:hidden ${className ?? ""}`}>
      <button type="button" className="text-primary hover:underline" onClick={() => setCollapse({ all: true, codes: new Set() })}>Collapse all</button>
      <button type="button" className="text-primary hover:underline" onClick={() => setCollapse(NOTHING_FOLDED)}>Expand all</button>
    </span>
  );
}

/**
 * A link that carries what is folded now: in its own address (`self`: the files, Save), or in the report address its
 * `back` leads to (`back`: an amount's ledger). `plain` for a file download (an <a>, not a page in the app).
 */
export function FoldLink({ href, where, plain = false, ...rest }: { href: string; where: "self" | "back"; plain?: boolean } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href">) {
  const v = useCollapseValue();
  const to = v === null ? href : withCollapse(href, v || undefined, where);
  return plain ? <a href={to} {...rest} /> : <Link href={to} {...rest} />;
}

/** The fold, sent with the report's filters, so running it again keeps what is folded. */
export function FoldInput({ initial }: { initial?: string }) {
  const v = useCollapseValue() ?? initial ?? "";
  return v ? <input type="hidden" name="collapse" value={v} /> : null;
}

/** The fold now, for Print's record (the server's while the page is not yet live). */
export function liveCollapse(fallback: string | undefined): string | undefined {
  if (typeof window === "undefined") return fallback;
  return new URLSearchParams(window.location.search).get("collapse") ?? undefined;
}

