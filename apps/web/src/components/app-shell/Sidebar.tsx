"use client";

import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "@/components/Link";
import { usePathname, useSearchParams } from "next/navigation";
import { ADMIN, SECTIONS, activeHref, firstPage, locate, type NavItem, type NavSection } from "@/lib/navigation";
import { Icon } from "./Icon";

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
            {s.items.map((item, i) => {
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

/** The rail, from a laptop up. The page in use is known only per request, so it shows unhighlighted until then. */
function Rail() {
  return (
    <div className="sticky top-0 z-40 hidden h-screen shrink-0 lg:block print:hidden">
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
    if (s.items.length < 2) return after(OPEN_AFTER_MS, () => setOpen(null));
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
  const toFlyout = (s: NavSection) => {
    if (s.items.length < 2) return;
    window.clearTimeout(timer.current);
    setOpen(s.id);
    requestAnimationFrame(() => flyout.current?.querySelector<HTMLElement>("a[href]:not([aria-disabled])")?.focus());
  };

  const shown = [...SECTIONS, ADMIN].find((s) => s.id === open && s.items.length > 1) ?? null;

  const railItem = (s: NavSection) => {
    const current = here?.section.id === s.id;
    const single = s.items.length === 1 ? s.items[0] : null;
    const look = `flex w-full flex-col items-center gap-0.5 rounded-xl px-1 pb-1 pt-1.5 text-center text-[11px] font-semibold leading-tight no-underline transition-colors ${
      current ? "text-white" : open === s.id ? "bg-white/[0.07] text-white" : "text-side-text hover:bg-white/[0.07] hover:text-white"
    }`;
    const icon = (
      <span className={`grid h-7 w-11 place-items-center rounded-full transition-colors ${current ? "bg-mint text-side" : ""}`}>
        <Icon name={s.icon} className="size-[19px]" />
      </span>
    );
    if (single?.soon) {
      return (
        <div className={`${look} cursor-default opacity-55`} title={`${s.label}: coming later`} onMouseEnter={() => point(s)}>
          {icon}
          <span className="max-w-full truncate">{s.label}</span>
        </div>
      );
    }
    return (
      <Link
        id={`rail-${s.id}`}
        href={(single ?? firstPage(s)).href}
        onMouseEnter={() => point(s)}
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
        aria-expanded={s.items.length > 1 ? open === s.id : undefined}
        aria-controls={s.items.length > 1 && open === s.id ? "rail-pages" : undefined}
        className={look}
      >
        {icon}
        <span className="max-w-full truncate">{s.label}</span>
      </Link>
    );
  };

  return (
    <div
      className="relative h-full"
      onMouseEnter={() => window.clearTimeout(timer.current)}
      onMouseLeave={() => after(CLOSE_AFTER_MS, () => setOpen(null))}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <nav aria-label="Main" className="flex h-full w-[88px] flex-col bg-side">
        <Link href="/" aria-label="Evenbooks, the overview" className="mx-auto mb-0.5 mt-3 grid size-10 place-items-center rounded-xl no-underline hover:bg-white/[0.07]" onMouseEnter={() => after(OPEN_AFTER_MS, () => setOpen(null))}>
          <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
            <rect width="28" height="28" rx="8" fill="#34D399" />
            <path d="M8 19V9M8 19h12M13 15l3-4 4 3" stroke="#0C2420" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </Link>
        <ul className="side-scroll grid min-h-0 flex-1 content-start gap-px overflow-y-auto px-2 py-1.5">
          {SECTIONS.map((s) => <li key={s.id}>{railItem(s)}</li>)}
        </ul>
        <div className="border-t border-[#23493f] px-2 py-1.5">{railItem(ADMIN)}</div>
      </nav>

      {shown && (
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
          className="absolute left-full top-0 flex h-full w-[264px] flex-col border-r border-line bg-surface shadow-[16px_0_48px_rgba(12,36,32,0.16)] motion-safe:animate-[flyout_160ms_ease-out]"
        >
          <div className="border-b border-line-soft px-5 pb-3.5 pt-5">
            <div className="flex items-center gap-2.5">
              <span className="grid size-8 place-items-center rounded-lg bg-brand-tint text-brand"><Icon name={shown.icon} className="size-[18px]" /></span>
              <span className="text-[16px] font-extrabold tracking-[-0.01em] text-ink">{shown.label}</span>
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted">{shown.hint}</p>
          </div>
          <FlyoutPages section={shown} pathname={pathname} search={search} current={here?.section.id === shown.id} onPick={() => close()} />
        </div>
      )}
    </div>
  );
}

/** A section's pages in the flyout: the everyday ones first, then the rest under "More". */
function FlyoutPages({ section, pathname, search, current, onPick }: { section: NavSection; pathname: string | null; search: string; current: boolean; onPick: () => void }) {
  const active = current && pathname !== null ? activeHref(section.items, pathname, search) : null;
  const main = section.items.filter((i) => !i.tabHidden);
  const more = section.items.filter((i) => i.tabHidden);
  const row = (item: NavItem) => (
    <li key={item.href}>
      <Link
        href={item.soon ? "#" : item.href}
        onClick={onPick}
        aria-current={active === item.href ? "page" : undefined}
        aria-disabled={item.soon || undefined}
        className={`flex items-center justify-between gap-2 rounded-lg px-3 py-[7px] text-[14px] no-underline transition-colors ${
          active === item.href ? "bg-brand-tint font-semibold text-brand" : "text-ink hover:bg-canvas focus-visible:bg-canvas"
        } ${item.soon ? "pointer-events-none opacity-55" : ""}`}
      >
        {item.label}
        {item.soon && <span className="text-[10px] font-bold uppercase tracking-wide text-faint">Soon</span>}
      </Link>
    </li>
  );
  return (
    <div className="side-scroll min-h-0 flex-1 overflow-y-auto px-2.5 py-2.5">
      <ul className="grid gap-px">{main.map(row)}</ul>
      {more.length > 0 && (
        <>
          <p className="mt-3 border-t border-line-soft px-3 pb-1 pt-3 text-[11px] font-bold uppercase tracking-[0.08em] text-faint">More</p>
          <ul className="grid gap-px">{more.map(row)}</ul>
        </>
      )}
    </div>
  );
}

/** The menu button on a phone or tablet (from a laptop up the rail is always shown). */
export function MenuButton() {
  return (
    <button type="button" onClick={() => window.dispatchEvent(new Event(MENU_EVENT))} aria-controls="main-menu" aria-label="Open the menu"
      className="grid size-10 place-items-center rounded-[10px] border border-line bg-surface text-ink hover:border-muted lg:hidden">
      <Icon name="menu" />
    </button>
  );
}
