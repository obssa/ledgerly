"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export type RailTab = {
  key: string;
  label: string;
  /** How many there are (files, settlements): shown beside the label when it is not nothing. */
  count?: number;
  content: ReactNode;
};

/**
 * What belongs to a document besides the document itself (its history, its files, its tags, what settles it), as tabs
 * in one card instead of a card each. Every tab's content is on the page from the start, so changing tab loads
 * nothing and a form half filled in one tab is still there on coming back. The tabs follow the usual keys: the arrows
 * move between them, Home and End go to the first and last.
 *
 * A link to a place inside a tab ("History", "Go to Applied": `#history`, `#applied`) opens that tab.
 */
export function RailTabs({ tabs, initial, label }: { tabs: RailTab[]; initial?: string; label: string }) {
  const id = useId();
  const card = useRef<HTMLElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const panels = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(initial);
  // The tab asked for, while it is there: a tab can go when what it held is gone, and the first one opens instead.
  const open = tabs.some((t) => t.key === chosen) ? chosen : tabs[0]?.key;

  useEffect(() => {
    const follow = (hash: string) => {
      let target = "";
      try {
        target = decodeURIComponent(hash.replace(/^#/, ""));
      } catch {
        return;
      }
      if (!target) return;
      // Looked for in these tabs only: a page opened before can still be in the document, with the same names in it.
      const el = Array.from(panels.current?.querySelectorAll<HTMLElement>("[id]") ?? []).find((x) => x.id === target);
      const key = el?.closest<HTMLElement>("[data-rail-panel]")?.dataset.railPanel;
      if (!key) return;
      setChosen(key);
      // On the next frame, once the tab is open: what is hidden cannot be scrolled to. The card as a whole comes into
      // view (on a phone it is under the document), with its tabs.
      requestAnimationFrame(() => card.current?.scrollIntoView({ block: "nearest" }));
    };
    const onHash = () => follow(window.location.hash);
    // A link to a place the address already names changes nothing in the address: the click itself is followed too.
    const onClick = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.('a[href^="#"]');
      if (link) follow(link.getAttribute("href") ?? "");
    };
    onHash();
    window.addEventListener("hashchange", onHash);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("hashchange", onHash);
      document.removeEventListener("click", onClick);
    };
  }, []);

  if (tabs.length === 0) return null;

  const move = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const to = e.key === "ArrowRight" ? (at + 1) % tabs.length : e.key === "ArrowLeft" ? (at - 1 + tabs.length) % tabs.length
      : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : -1;
    if (to < 0) return;
    e.preventDefault();
    setChosen(tabs[to].key);
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[to]?.focus();
  };

  return (
    // The margins it keeps when scrolled to: clear of the bars at the top, and of a phone's bar at the foot.
    <section ref={card} aria-label={label}
      className="flex min-h-0 flex-1 scroll-mb-24 scroll-mt-[calc(var(--topbar-h,0px)+var(--docbar-h,0px)+12px)] flex-col overflow-hidden rounded-[14px] border border-line bg-surface shadow-card lg:min-h-[220px]">
      <div ref={list} role="tablist" aria-label={label} className="tab-scroll flex shrink-0 gap-1 overflow-x-auto border-b border-line px-2 pt-1.5">
        {tabs.map((t, i) => {
          const on = t.key === open;
          return (
            <button key={t.key} type="button" role="tab" id={`${id}-tab-${t.key}`} aria-selected={on} aria-controls={`${id}-panel-${t.key}`} tabIndex={on ? 0 : -1}
              onClick={() => setChosen(t.key)} onKeyDown={(e) => move(e, i)}
              className={`-mb-px inline-flex min-h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-2.5 text-[13.5px] font-semibold ${on ? "border-brand text-ink" : "border-transparent text-muted hover:text-ink"}`}>
              {t.label}
              {Boolean(t.count) && <span className={`num rounded-full px-1.5 text-[11.5px] font-bold ${on ? "bg-brand-tint text-[#0f5f58]" : "bg-line-soft text-[#33433d]"}`}>{t.count}</span>}
            </button>
          );
        })}
      </div>
      <div ref={panels} className="flex min-h-0 flex-1 flex-col">
        {tabs.map((t) => (
          // tabIndex: a panel that scrolls must be reachable from the keyboard to be scrolled.
          <div key={t.key} role="tabpanel" id={`${id}-panel-${t.key}`} aria-labelledby={`${id}-tab-${t.key}`} data-rail-panel={t.key} hidden={t.key !== open} tabIndex={0}
            className="min-h-0 flex-1 overflow-y-auto p-4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand">
            {t.content}
          </div>
        ))}
      </div>
    </section>
  );
}
