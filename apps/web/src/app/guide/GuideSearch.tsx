"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { GuideSearchEntry } from "@/lib/guide";

interface Hit { href: string; title: string; context: string; score: number }

/** Every word typed must appear; a word in the title counts most, then a heading, then the summary or chapter. */
export function searchGuide(index: GuideSearchEntry[], query: string): Hit[] {
  const words = query.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
  if (words.length === 0) return [];
  const hits: Hit[] = [];
  for (const e of index) {
    const title = e.title.toLowerCase();
    const rest = `${e.summary} ${e.category}`.toLowerCase();
    let score = 0;
    let heading: { id: string; text: string } | undefined;
    const ok = words.every((w) => {
      if (title.includes(w)) { score += 10; return true; }
      const h = e.headings.find((x) => x.text.toLowerCase().includes(w));
      if (h) { score += 5; heading ??= h; return true; }
      if (rest.includes(w)) { score += 2; return true; }
      return false;
    });
    if (!ok) continue;
    hits.push(heading && !words.every((w) => title.includes(w))
      ? { href: `${e.href}#${heading.id}`, title: `${e.title} › ${heading.text}`, context: e.category, score }
      : { href: e.href, title: e.title, context: `${e.category} · ${e.summary}`, score });
  }
  return hits.sort((a, b) => b.score - a.score).slice(0, 8);
}

type Knowledge = typeof import("@/lib/assist/knowledge");

/**
 * The same search the assistant answers with (src/lib/assist): the words of a question are found in the sections of
 * the guide, other words for the same thing and a mistyped word included. A page whose title holds every word
 * typed still comes first.
 */
export function searchSections(knowledge: Knowledge, index: GuideSearchEntry[], query: string): Hit[] {
  if (query.trim().length < 2) return [];
  const pages = searchGuide(index, query).filter((h) => !h.href.includes("#"));
  const pieces = knowledge.answers(query, { limit: 8, typing: true }).map(({ section: s, score, lead }): Hit => ({
    href: knowledge.guideHref(s),
    title: s.depth === 1 ? s.title : `${s.title} › ${s.heading}`,
    context: lead ? `${s.chapter} · ${lead}` : s.chapter,
    score,
  }));
  const seen = new Set<string>();
  return [...pages, ...pieces].filter((h) => !seen.has(h.href) && seen.add(h.href)).slice(0, 8);
}

/** The chapters list opens scrolled to the page being read, wherever it is in the list. */
export function KeepCurrentInView() {
  useEffect(() => {
    const list = document.getElementById("guide-chapters");
    const on = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (list && on) list.scrollTop = Math.max(0, on.offsetTop - list.clientHeight / 2);
  }, []);
  return null;
}

/**
 * The search box in the guide's bar: type to find a page or a section; / or Ctrl K puts the cursor in it. The fuller
 * search (searchSections) is fetched the first time the box is used; until it is there, titles and headings are matched.
 */
export function GuideSearch({ index }: { index: GuideSearchEntry[] }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [knowledge, setKnowledge] = useState<Knowledge | null>(null);
  const load = () => {
    if (!knowledge) import("@/lib/assist/knowledge").then(setKnowledge, () => { /* offline: titles and headings still match */ });
  };
  const hits = useMemo(() => (knowledge ? searchSections(knowledge, index, query) : searchGuide(index, query)), [knowledge, index, query]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName);
      if ((e.key === "/" && !typing) || (e.key.toLowerCase() === "k" && (e.ctrlKey || e.metaKey))) {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (href: string) => {
    setOpen(false);
    setQuery("");
    router.push(href);
  };

  return (
    <div className="relative w-full max-w-[420px]" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOpen(false); }}>
      <label htmlFor="guide-search" className="sr-only">Search the guide</label>
      <input
        ref={input}
        id="guide-search"
        type="search"
        role="combobox"
        aria-expanded={open && query.length > 1}
        aria-controls="guide-search-results"
        aria-autocomplete="list"
        autoComplete="off"
        placeholder="Search the guide…"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setAt(0); setOpen(true); }}
        onFocus={() => { setOpen(true); load(); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, hits.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(i - 1, 0)); }
          else if (e.key === "Enter" && hits[at]) { e.preventDefault(); go(hits[at].href); }
          else if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
        }}
        className="h-10 w-full rounded-[10px] border border-line bg-canvas px-3.5 text-sm outline-none placeholder:text-faint focus:border-brand focus:bg-surface focus:ring-2 focus:ring-brand/20"
      />
      {open && query.trim().length > 1 && (
        <ul id="guide-search-results" role="listbox" aria-label="Search results"
          className="absolute right-0 top-[calc(100%+6px)] z-40 max-h-[70vh] w-[min(520px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-line bg-surface p-2 shadow-[0_16px_48px_rgba(12,36,32,0.18)]">
          {hits.length === 0 && <li className="px-3 py-2.5 text-sm text-muted">Nothing found for “{query.trim()}”. Try fewer or other words.</li>}
          {hits.map((h, i) => (
            <li key={h.href} role="option" aria-selected={i === at}>
              <a href={h.href} onClick={(e) => { e.preventDefault(); go(h.href); }} onMouseEnter={() => setAt(i)}
                className={`block rounded-xl px-3 py-2 no-underline ${i === at ? "bg-brand-tint" : ""}`}>
                <span className="block text-sm font-semibold text-ink">{h.title}</span>
                <span className="block truncate text-[12.5px] text-muted">{h.context}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
