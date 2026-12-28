"use client";

import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/Link";
import { usePathname, useSearchParams } from "next/navigation";
import { ADMIN, SECTIONS, activeHref, firstPage, locate, shownItems, type NavItem, type NavSection } from "@/lib/navigation";
import { useNavSettings } from "./NavSettings";
import { Icon } from "./Icon";
import { cardPlace } from "@/lib/menuCard";

/** Opens and closes the menu on a phone; the button is in the top bar (MenuButton). */
export const MENU_EVENT = "ledgerly:menu";

/**
 * The main menu. From a laptop up it is a narrow rail of the sections, icon over name; pointing at one slides its
 * pages out to the right, and they go away when the pointer leaves (the company switcher is in the top bar).
 * On a phone or tablet it is a drawer from the side, one row per section opening to its pages.
 * `company` is rendered on the server (CompanyBadge) and passed in, since this component runs in the browser.
 */
export function Sidebar({ company }: { company: ReactNode }) {
  const [drawer, setDrawer] = useState(false);
  useEffect(() => {
    const toggle = () => setDrawer((d) => !d);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener(MENU_EVENT, toggle);
    window.addEventListener("keydown", escape);
    return () => {
      window.removeEventListener(MENU_EVENT, toggle);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  return (
    <>
      <Rail />
      {drawer && <div aria-hidden="true" onClick={() => setDrawer(false)} className="fixed inset-0 z-40 bg-[#0c2420]/50 backdrop-blur-[2px] lg:hidden" />}
      <nav
        aria-label="Main"
        id="main-menu"
        className={`fixed inset-y-0 left-0 z-50 flex w-[272px] max-w-[86vw] shrink-0 flex-col bg-side text-side-text transition-transform duration-200 motion-reduce:transition-none lg:hidden print:hidden ${
          drawer ? "translate-x-0 shadow-2xl" : "-translate-x-full"
        }`}
      >
        <div className="flex items-center justify-between gap-2.5 px-5 pb-4 pt-5">
          <Link href="/" className="flex items-center gap-2.5 no-underline">
            <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="#34D399" />
              <path d="M8 19V9M8 19h12M13 15l3-4 4 3" stroke="#0C2420" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-[19px] font-extrabold tracking-tight text-white">Evenbooks</span>
          </Link>
          <button type="button" onClick={() => setDrawer(false)} className="grid size-9 place-items-center rounded-lg text-side-label hover:bg-side-hover hover:text-white lg:hidden" aria-label="Close the menu">
            <Icon name="close" />
          </button>
        </div>

        <div className="px-3.5">{company}</div>

        {/* On pages like /customers/[id] the path is known only per request: the menu shows without the highlight
            until then, so the page itself can still be prerendered. */}
        <div className="side-scroll mt-3 min-h-0 flex-1 overflow-y-auto px-3 pb-4">
          <Suspense fallback={<Sections pathname={null} onNavigate={() => setDrawer(false)} />}>
            <CurrentSections onNavigate={() => setDrawer(false)} />
          </Suspense>
        </div>
      </nav>
    </>
  );
}

function CurrentSections({ onNavigate }: { onNavigate: () => void }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    onNavigate(); // close the drawer when a page opens
  }, [pathname]); // eslint-disable-line react-hooks/exhaustive-deps -- only on a new page
  return <Sections pathname={pathname} search={search} onNavigate={onNavigate} />;
}

function Sections({ pathname, search = "", onNavigate }: { pathname: string | null; search?: string; onNavigate: () => void }) {
  const here = pathname === null ? null : locate(pathname);
  const nav = useNavSettings();
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const isOpen = (s: NavSection) => toggled[s.id] ?? here?.section.id === s.id;
  const flip = (s: NavSection) => setToggled((t) => ({ ...t, [s.id]: !isOpen(s) }));

  const section = (s: NavSection) => {
    const current = here?.section.id === s.id;
    if (s.items.length === 1) {
      const item = s.items[0];
      return (
        <Link
          key={s.id}
          href={item.soon ? "#" : item.href}
          onClick={onNavigate}
          aria-current={current ? "page" : undefined}
          aria-disabled={item.soon || undefined}
          className={`side-row ${current ? "side-row-active" : ""} ${item.soon ? "pointer-events-none opacity-60" : ""}`}
        >
          <Icon name={s.icon} />
          <span className="flex-1">{s.label}</span>
          {item.soon && <span className="rounded-full bg-side-hover px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-side-label">Soon</span>}
        </Link>
      );
    }
    const open = isOpen(s);
    const first = firstPage(s);
    return (
      <div key={s.id}>
        {/* The name opens the section's first page; the arrow beside it only folds the list in or out. */}
        <div className={`group/row flex items-center rounded-lg transition-colors hover:bg-side-hover ${current ? "bg-side-hover/70" : ""}`}>
          <Link
            href={first.href}
            onClick={() => {
              setToggled({ [s.id]: true }); // the section opened; the others fold back unless they hold the page
              onNavigate();
            }}
            className={`flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 pl-3 text-sm no-underline hover:text-white ${current ? "font-semibold text-white" : "font-medium text-side-text"}`}
          >
            <Icon name={s.icon} className={`size-[18px] ${current ? "text-mint" : ""}`} />
            <span className="truncate">{s.label}</span>
          </Link>
          <button
            type="button"
            onClick={() => flip(s)}
            aria-expanded={open}
            aria-controls={`menu-${s.id}`}
            aria-label={`${open ? "Hide" : "Show"} the ${s.label} pages`}
            title={`${open ? "Hide" : "Show"} the ${s.label} pages`}
            className={`mr-1.5 grid size-7 shrink-0 place-items-center rounded-md transition-all duration-200 ${
              open ? "bg-white/10 text-white" : "bg-white/[0.04] text-side-label group-hover/row:bg-white/10 group-hover/row:text-white"
            } hover:!bg-mint/20 hover:!text-mint`}
          >
            <Icon name="chevron" className={`size-4 transition-transform duration-300 ease-out ${open ? "rotate-90" : "group-hover/row:animate-[nudge_0.6s_ease-in-out_2]"}`} />
          </button>
        </div>
        <div className={`grid transition-[grid-template-rows] duration-300 ease-out ${open ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`} inert={!open}>
          <ul id={`menu-${s.id}`} className="ml-[21px] min-h-0 overflow-hidden border-l border-[#23493f] pl-2.5">
            {shownItems(s.items, nav, here?.item.href).map((item, i) => {
              const active = pathname !== null && here?.section.id === s.id && activeHref(s.items, pathname, search) === item.href;
              return (
                <li key={item.href} style={{ transitionDelay: open ? `${Math.min(i, 8) * 25}ms` : "0ms" }}
                  className={`transition-[opacity,transform] duration-300 ease-out first:pt-0.5 last:pb-1.5 ${open ? "translate-x-0 opacity-100" : "-translate-x-1 opacity-0"}`}>
                  <Link
                    href={item.soon ? "#" : item.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    aria-disabled={item.soon || undefined}
                    className={`relative flex items-center justify-between rounded-md px-2.5 py-[7px] text-[13.5px] no-underline transition-colors hover:bg-side-hover hover:text-white ${
                      active ? "bg-side-hover font-semibold text-white before:absolute before:-left-[11px] before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-mint" : ""
                    } ${item.soon ? "pointer-events-none opacity-60" : ""}`}
                  >
                    {item.label}
                    {item.soon && <span className="text-[10px] font-bold uppercase tracking-wide text-side-label">Soon</span>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    );
  };

  return (
    <>
      <div className="grid gap-0.5">{SECTIONS.map(section)}</div>
      <div className="mt-3 border-t border-[#23493f] pt-3">{section(ADMIN)}</div>
    </>
  );
}

/** How long the pointer rests on a section before its pages open, and how long they stay after it leaves. */
const OPEN_AFTER_MS = 80;
const CLOSE_AFTER_MS = 200;

/** A section shows a card when pointed at if it has pages to pick from, or is still to come (the card says so). */
const hasCard = (s: NavSection) => s.items.length > 1 || s.items.every((i) => i.soon);

/** The rail, from a laptop up. The page in use is known only per request, so it shows unhighlighted until then. */
function Rail() {
  return (
    <div data-rail="" className="sticky top-0 z-40 hidden h-screen shrink-0 lg:block print:hidden">
      <Suspense fallback={<RailBody pathname={null} />}>
        <CurrentRail />
      </Suspense>
    </div>
  );
}

function CurrentRail() {
  return <RailBody pathname={usePathname()} search={useSearchParams().toString()} />;
}

function RailBody({ pathname, search = "" }: { pathname: string | null; search?: string }) {
  const here = pathname === null ? null : locate(pathname);
  const [open, setOpen] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const flyout = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const holder = useRef<HTMLDivElement>(null);
  const pointer = useRef<HTMLSpanElement>(null);

  // A new page closes the pages panel.
  const [shownFor, setShownFor] = useState(pathname);
  if (shownFor !== pathname) {
    setShownFor(pathname);
    setOpen(null);
  }
  useEffect(() => {
    return () => window.clearTimeout(timer.current);   // a timer left running when the menu goes away
  }, []);

  const after = (ms: number, then: () => void) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(then, ms);
  };
  const point = (s: NavSection) => {
    if (!hasCard(s)) return after(OPEN_AFTER_MS, () => setOpen(null));
    if (open !== null) {
      window.clearTimeout(timer.current);   // one already out: switch straight away, as the pointer runs down the rail
      setOpen(s.id);
    } else {
      after(OPEN_AFTER_MS, () => setOpen(s.id));
    }
  };
  const close = (focusRail?: string) => {
    window.clearTimeout(timer.current);
    setOpen(null);
    if (focusRail) document.getElementById(`rail-${focusRail}`)?.focus();
  };
  // Opened by a pointer that moves onto an item, not by the rail appearing under one that is still: the browser says the
  // pointer entered when the rail comes back under it (a form closed with Cancel, at the foot on the left, brought the
  // Settings card up over the page). One call per item entered.
  const entered = useRef<string | null>(null);
  const moveOn = (s: NavSection) => {
    if (entered.current === s.id) return;
    entered.current = s.id;
    point(s);
  };
  const moveOff = (s: NavSection) => {
    if (entered.current === s.id) entered.current = null;
  };
  const toFlyout = (s: NavSection) => {
    if (s.items.length < 2) return;
    window.clearTimeout(timer.current);
    setOpen(s.id);
    requestAnimationFrame(() => flyout.current?.querySelector<HTMLElement>("a[href]:not([aria-disabled])")?.focus());
  };

  const shown = [...SECTIONS, ADMIN].find((s) => s.id === open && hasCard(s)) ?? null;

  // The card opens beside the item pointed at (not at the top of the rail), and follows it if the rail scrolls or the
  // window changes size. Set on the element before it is painted, so it never shows in the wrong place first.
  const shownId = shown?.id ?? null;
  const place = useCallback(() => {
    const item = shownId === null ? null : document.getElementById(`rail-${shownId}`);
    if (!item || !root.current || !holder.current || !flyout.current) return;
    const rail = root.current.getBoundingClientRect();
    const at = item.getBoundingClientRect();
    const { top, pointer: y } = cardPlace(at.top - rail.top, at.height, flyout.current.offsetHeight, rail.height);
    holder.current.style.top = `${top}px`;
    if (pointer.current) pointer.current.style.top = `${y}px`;
  }, [shownId]);
  useLayoutEffect(() => {
    if (shownId === null) return;
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [shownId, place]);

  const railItem = (s: NavSection) => {
    const current = here?.section.id === s.id;
    const showing = open === s.id;
    const single = s.items.length === 1 ? s.items[0] : null;
    // One highlight per state: a tinted pill and a mint edge for the section in use, a faint pill while pointed at or
    // while its pages are out, and a ring for the keyboard only (a mouse click leaves no outline behind).
    const look = `group relative flex w-full flex-col items-center gap-[3px] py-[5px] text-center no-underline own-focus-ring ${
      current ? "before:absolute before:left-0 before:top-[7px] before:h-6 before:w-[3px] before:rounded-r-full before:bg-mint" : ""
    }`;
    const pill = `grid h-7 w-12 place-items-center rounded-full transition-colors duration-150 group-focus-visible:ring-2 group-focus-visible:ring-mint/80 ${
      current ? "bg-mint/[0.16] text-mint" : showing ? "bg-white/[0.09] text-white" : "text-side-label group-hover:bg-white/[0.07] group-hover:text-white"
    }`;
    const name = `max-w-full truncate px-1 text-[11px] leading-[14px] tracking-[0.01em] transition-colors duration-150 ${
      current ? "font-semibold text-white" : showing ? "font-medium text-white" : "font-medium text-side-text/85 group-hover:text-white"
    }`;
    if (single?.soon) {
      return (
        // Not a link yet: pointing at it shows a small card saying it is coming.
        <div id={`rail-${s.id}`} className={`${look} cursor-default`} onMouseMove={() => moveOn(s)} onMouseLeave={() => moveOff(s)}>
          <span className={`grid h-7 w-12 place-items-center rounded-full transition-colors ${showing ? "bg-white/[0.06] text-side-label" : "text-side-label/55"}`}>
            <Icon name={s.icon} className="size-[19px]" />
          </span>
          <span className="max-w-full truncate px-1 text-[11px] font-medium leading-[14px] text-side-label/65">{s.label}</span>
        </div>
      );
    }
    return (
      <Link
        id={`rail-${s.id}`}
        href={(single ?? firstPage(s)).href}
        onMouseMove={() => moveOn(s)}
        onMouseLeave={() => moveOff(s)}
        onClick={() => close()}
        onKeyDown={(e) => {
          // The keyboard opens a section's pages with the right arrow (or Space); Enter opens its first page.
          if (e.key === "ArrowRight" || e.key === " ") {
            e.preventDefault();
            toFlyout(s);
          } else if (e.key === "Escape") {
            close();
          }
        }}
        aria-current={current ? "true" : undefined}
        aria-haspopup={s.items.length > 1 ? "true" : undefined}
        aria-expanded={s.items.length > 1 ? showing : undefined}
        aria-controls={s.items.length > 1 && showing ? "rail-pages" : undefined}
        className={look}
      >
        <span className={pill}>
          <Icon name={s.icon} className="size-[19px]" />
        </span>
        <span className={name}>{s.label}</span>
      </Link>
    );
  };

  const divider = <div aria-hidden="true" className="mx-5 my-1.5 h-px shrink-0 bg-white/[0.07]" />;

  return (
    <div
      ref={root}
      className="relative h-full"
      onMouseEnter={() => window.clearTimeout(timer.current)}
      onMouseLeave={() => after(CLOSE_AFTER_MS, () => setOpen(null))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <nav aria-label="Main" className="flex h-full w-[80px] flex-col border-r border-white/[0.05] bg-[linear-gradient(180deg,#0e2b26_0%,var(--color-side)_38%,#091f1b_100%)]">
        <Link href="/" aria-label="Evenbooks, the overview" className="group mx-auto mb-2 mt-4 grid size-10 shrink-0 place-items-center rounded-xl no-underline own-focus-ring focus-visible:ring-2 focus-visible:ring-mint/80" onMouseEnter={() => after(OPEN_AFTER_MS, () => setOpen(null))}>
          <svg width="32" height="32" viewBox="0 0 28 28" aria-hidden="true" className="transition-transform duration-200 group-hover:scale-105">
            <rect width="28" height="28" rx="8" fill="#34D399" />
            <path d="M8 19V9M8 19h12M13 15l3-4 4 3" stroke="#0C2420" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <div className="side-scroll flex min-h-0 flex-1 flex-col overflow-y-auto overflow-x-hidden pb-2" onScroll={place}>
          {RAIL_GROUPS.map((group, i) => (
            <div key={group[0].id}>
              {i > 0 && divider}
              <ul className="grid">{group.map((s) => <li key={s.id}>{railItem(s)}</li>)}</ul>
            </div>
          ))}
        </div>
        {divider}
        <div className="pb-2.5">{railItem(ADMIN)}</div>
      </nav>

      {shown && (
        // Beside the item pointed at. The left padding is a bridge: the pointer crossing to the card never leaves the menu.
        <div ref={holder} className="absolute left-full top-2 pl-1.5 pr-2">
          <div
            ref={flyout}
            id="rail-pages"
            role="region"
            aria-label={`${shown.label} pages`}
            onKeyDown={(e) => {
              const links = [...e.currentTarget.querySelectorAll<HTMLElement>("a[href]:not([aria-disabled])")];
              const at = links.indexOf(document.activeElement as HTMLElement);
              if (e.key === "Escape" || e.key === "ArrowLeft") {
                e.preventDefault();
                close(shown.id);
              } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                links[(at + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length]?.focus();
              }
            }}
            className="flex max-h-[calc(100vh-16px)] w-[268px] flex-col overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_60px_-16px_rgba(12,36,32,0.32),0_4px_12px_-4px_rgba(12,36,32,0.10)] motion-safe:animate-[flyout_160ms_ease-out]"
          >
            <div className="flex items-center gap-3 px-4 pb-3 pt-4">
              <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-tint text-brand"><Icon name={shown.icon} className="size-[19px]" /></span>
              <span className="min-w-0">
                <span className="block truncate text-[15px] font-bold leading-5 tracking-[-0.01em] text-ink">{shown.label}</span>
                <span className="block truncate text-[12px] leading-4 text-muted">{shown.hint}</span>
              </span>
            </div>
            <FlyoutPages section={shown} pathname={pathname} search={search} current={here?.section.id === shown.id} onPick={() => close()} />
          </div>
          {/* A small pointer on the card's edge, at the middle of the item it belongs to. */}
          <span ref={pointer} aria-hidden="true" className="pointer-events-none absolute left-[2px] top-6 size-2.5 -translate-y-1/2 rotate-45 border-b border-l border-line bg-surface" />
        </div>
      )}
    </div>
  );
}

/**
 * The rail's sections in the groups an accountant thinks in: where things stand; money in, out and held; the books
 * and what comes out of them. A section added to navigation.ts but to no group here still shows, in the last group.
 */
const RAIL_GROUPS: NavSection[][] = (() => {
  const ids = [["home"], ["sales", "purchases", "banking", "inventory", "projects"], ["books", "tax", "reports", "payroll"]];
  const groups = ids.map((g) => SECTIONS.filter((s) => g.includes(s.id))).filter((g) => g.length > 0);
  const rest = SECTIONS.filter((s) => !ids.flat().includes(s.id));
  return rest.length > 0 ? [...groups, rest] : groups;
})();

/** A section's pages in the flyout: the everyday ones first, then the rest under "More". */
function FlyoutPages({ section, pathname, search, current, onPick }: { section: NavSection; pathname: string | null; search: string; current: boolean; onPick: () => void }) {
  const active = current && pathname !== null ? activeHref(section.items, pathname, search) : null;
  const items = shownItems(section.items, useNavSettings(), active);   // 153: a page whose setting is off is left out
  const main = items.filter((i) => !i.tabHidden);
  const more = items.filter((i) => i.tabHidden);
  const row = (item: NavItem) => {
    const on = active === item.href;
    return (
      <li key={item.href}>
        <Link
          href={item.soon ? "#" : item.href}
          onClick={onPick}
          aria-current={on ? "page" : undefined}
          aria-disabled={item.soon || undefined}
          className={`group/page flex items-center gap-2.5 rounded-lg px-2.5 py-[7px] text-[13.5px] no-underline own-focus-ring transition-colors focus-visible:ring-2 focus-visible:ring-brand/40 ${
            on ? "bg-brand-tint font-semibold text-brand" : "text-ink hover:bg-canvas focus-visible:bg-canvas"
          } ${item.soon ? "pointer-events-none opacity-55" : ""}`}
        >
          <span aria-hidden="true" className={`size-1.5 shrink-0 rounded-full transition-colors ${on ? "bg-brand" : "bg-transparent group-hover/page:bg-line"}`} />
          <span className="min-w-0 flex-1 truncate">{item.label}</span>
          {item.soon ? (
            <span className="rounded-full bg-canvas px-1.5 py-px text-[9.5px] font-bold uppercase tracking-[0.06em] text-faint">Soon</span>
          ) : (
            <Icon name="chevron" className={`size-3.5 text-faint transition-[opacity,transform] duration-150 ${on ? "opacity-0" : "-translate-x-1 opacity-0 group-hover/page:translate-x-0 group-hover/page:opacity-100 group-focus-visible/page:translate-x-0 group-focus-visible/page:opacity-100"}`} />
          )}
        </Link>
      </li>
    );
  };
  return (
    <div className="side-scroll min-h-0 flex-1 overflow-y-auto border-t border-line-soft px-2 pb-2.5 pt-2">
      <ul className="grid gap-px">{main.map(row)}</ul>
      {more.length > 0 && (
        <>
          <p className="mx-2.5 mt-2.5 border-t border-line-soft pb-1 pt-2.5 text-[10.5px] font-bold uppercase tracking-[0.08em] text-faint">More</p>
          <ul className="grid gap-px">{more.map(row)}</ul>
        </>
      )}
    </div>
  );
}

/** The menu button on a phone or tablet (from a laptop up the rail is always shown). */
export function MenuButton() {
  return (
    <button type="button" data-menu-button="" onClick={() => window.dispatchEvent(new Event(MENU_EVENT))} aria-controls="main-menu" aria-label="Open the menu"
      className="grid size-10 place-items-center rounded-[10px] border border-line bg-surface text-ink hover:border-muted lg:hidden">
      <Icon name="menu" />
    </button>
  );
}
