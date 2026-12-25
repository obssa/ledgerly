"use client";

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { OPEN_KEY, readOpen } from "@/lib/companyGuard";
import { matchesSearch } from "@/lib/practice";

export interface ChooserEntry {
  id: string;
  name: string;
  currency: string;
  country: string;
  role: string | null;
  card: ReactNode;
}

/** A search box is offered once the list is longer than this. */
const SEARCH_FROM = 7;

/**
 * The cards of the company chooser, with what makes a long list quick to use: a search box (from seven companies),
 * the arrow keys to move from card to card and Enter to open one. Each card's open button carries data-open.
 */
export function CompanyChooser({ entries }: { entries: ChooserEntry[] }) {
  const [query, setQuery] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const searching = entries.length >= SEARCH_FROM;
  const shown = entries.filter((e) => matchesSearch(e, query));

  // The search box has the focus; without one, the first company's open button does, so Enter opens it.
  useEffect(() => {
    if (search.current) search.current.focus();
    else list.current?.querySelector<HTMLElement>("[data-open]")?.focus();
  }, []);

  const buttons = () => Array.from(list.current?.querySelectorAll<HTMLElement>("li:not([hidden]) [data-open]") ?? []);
  const move = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const all = buttons();
    if (all.length === 0) return;
    const at = all.findIndex((b) => b === document.activeElement);
    const next = event.key === "ArrowDown" ? (at < 0 ? 0 : Math.min(at + 1, all.length - 1)) : at <= 0 ? -1 : at - 1;
    event.preventDefault();
    if (next < 0) search.current?.focus();
    else all[next].focus();
  };

  return (
    <>
      {searching && (
        <div className="mb-4">
          <label htmlFor="company-search" className="sr-only">Find a company</label>
          <div className="relative">
            <svg aria-hidden="true" viewBox="0 0 20 20" className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-muted" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="9" cy="9" r="6" /><path d="m14 14 3.5 3.5" /></svg>
            <input
              ref={search}
              id="company-search"
              type="search"
              autoComplete="off"
              placeholder="Find a company by name, currency or your role"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && shown.length === 1) {
                  e.preventDefault();
                  buttons()[0]?.click();
                } else move(e);
              }}
              className="field h-12 w-full pl-11 text-[15px]"
            />
          </div>
          <p role="status" aria-live="polite" className="mt-2 min-h-[1.25em] text-[12.5px] text-muted">
            {query && (shown.length === 0 ? "No company matches." : `${shown.length} of ${entries.length} companies`)}
          </p>
        </div>
      )}
      <ul ref={list} onKeyDown={move} className="grid gap-3" aria-label="Your companies">
        {entries.map((e) => (
          <li key={e.id} hidden={!shown.includes(e) || undefined} data-company={e.id} className="relative">
            {e.card}
          </li>
        ))}
      </ul>
    </>
  );
}

/** "Last opened here": the company this browser opened last, said on its card while no company is open. */
export function LastOpened({ id }: { id: string }) {
  const [last, setLast] = useState(false);
  useEffect(() => {
    let open = null;
    try {
      open = readOpen(window.localStorage.getItem(OPEN_KEY));
    } catch {
      // Storage blocked: nothing to say.
    }
    if (open?.id === id) queueMicrotask(() => setLast(true));
  }, [id]);
  if (!last) return null;
  return <span className="rounded-full bg-canvas px-2 py-0.5 text-[11.5px] font-semibold text-muted">Last opened here</span>;
}
