import { Suspense, type ReactNode } from "react";
import Link from "@/components/Link";
import { PageCrumbs } from "@/components/app-shell/PageCrumbs";
import { AmountsIn } from "@/components/CompanyCurrency";
import { EntryClose } from "@/components/entry/EntryShell";
import { tabHref, type PageTab } from "@/lib/tabs";

export function Card({ children, className = "", label, id }: { children: ReactNode; className?: string; label?: string; id?: string }) {
  return (
    <section id={id} aria-label={label} className={`rounded-[14px] border border-line bg-surface p-5 shadow-card ${className}`}>
      {children}
    </section>
  );
}

const pillTones = {
  neutral: "bg-line-soft text-[#33433d]",
  good: "bg-good-tint text-good",
  warn: "bg-warn-tint text-warn",
  bad: "bg-bad-tint text-bad",
  brand: "bg-brand-tint text-[#0f5f58]",
} as const;

const pillDots = { neutral: "bg-[#8a9a93]", good: "bg-good", warn: "bg-[#d97706]", bad: "bg-bad", brand: "bg-brand" } as const;

/** A status. The dot repeats the tone so it never rests on colour alone: the words say it. */
export function Pill({ tone = "neutral", children }: { tone?: keyof typeof pillTones; children: ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${pillTones[tone]}`}>
      <span aria-hidden="true" className={`size-1.5 rounded-full ${pillDots[tone]}`} />
      {children}
    </span>
  );
}

export type SegmentedItem = { href: string; label: ReactNode; active: boolean; count?: ReactNode; key?: string };

/**
 * Segmented tabs: views of the same page, or pages of one place, as a tray of button-like pills. The open one is
 * raised (and marked aria-current). Plain links, so they work without JavaScript and keep the address shareable.
 */
export function Segmented({ items, label, size = "md", className = "" }: { items: SegmentedItem[]; label: string; size?: "sm" | "md"; className?: string }) {
  return (
    <nav aria-label={label} className={`mb-4 max-w-full overflow-x-auto print:hidden ${className}`}>
      <div className={`seg ${size === "sm" ? "seg-sm" : ""}`}>
        {items.map((i) => (
          <Link key={i.key ?? i.href} href={i.href} aria-current={i.active ? "page" : undefined} className={`seg-item ${i.active ? "seg-item-active" : ""}`}>
            {i.label}
            {i.count !== undefined && <span className="seg-count">{i.count}</span>}
          </Link>
        ))}
      </div>
    </nav>
  );
}

/** A page's own tabs (lib/tabs.ts): each part of a project, asset or item on its own, under the title. */
export function PageTabs({ label, path, query, tabs, open }: {
  label: string; path: string; query: Record<string, string | string[] | undefined>; tabs: readonly PageTab[]; open: string;
}) {
  if (tabs.length < 2) return null;
  return (
    <Segmented label={label} items={tabs.map((t) => ({
      key: t.key, label: t.label, count: t.count, active: t.key === open, href: tabHref(path, query, t.key, tabs[0].key),
    }))} />
  );
}

/**
 * A page's title. Over it, the page's one breadcrumb (PageCrumbs): its place in the menu, then `crumbs`, the page's
 * own last steps (a document's number, Edit), each a step. `kicker` replaces the breadcrumb where a page has none
 * (the home page's date).
 *
 * On an entry page (a new or changed record, components/entry) the title is the form's title bar: it stays at the top
 * of the window under the header bar while the form scrolls, so the document and its number are always in sight
 * (data-page-title, app/globals.css). A new document's number goes in the title as it is typed (FormValue). From a
 * tablet up the form's Close is the last of its buttons (EntryClose; on a phone it is in the save bar).
 */
/** `amountsIn`: the page's figures are all in one currency, said once under the title: the company's own, or the code given. */
export function PageTitle({ crumbs, kicker, title, actions, description, amountsIn }: {
  crumbs?: ReactNode | ReactNode[]; kicker?: ReactNode; title: ReactNode; actions?: ReactNode; description?: ReactNode; amountsIn?: boolean | string | null;
}) {
  return (
    <div data-page-title="" className="mb-5 mt-2 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {kicker ? <div className="text-[13px] font-medium text-muted">{kicker}</div> : <PageCrumbs trail={crumbs} />}
        <h1 className="mt-1 text-[26px] font-bold leading-tight tracking-[-0.02em]">{title}</h1>
        {description && <p className="mt-1.5 max-w-[68ch] text-sm text-muted">{description}</p>}
        {amountsIn && <AmountsIn code={typeof amountsIn === "string" ? amountsIn : undefined} />}
      </div>
      {/* data-page-actions: hidden while it holds nothing to show (app/globals.css), so it adds no row under the title. */}
      <div data-page-actions="" className="flex flex-wrap gap-2">
        {actions}
        {/* Close reads the address, so it comes after the page is drawn; it shows on an entry page only. */}
        <Suspense fallback={null}>
          <EntryClose />
        </Suspense>
      </div>
    </div>
  );
}

/** A key figure: what it is, the amount, and how it moved, with the direction in words as well as colour. */
export function Stat({ label, value, note, tone, icon, href }: { label: string; value: string; note?: ReactNode; tone?: "good" | "bad"; icon?: ReactNode; href?: string }) {
  const body = (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="text-[13px] font-medium text-muted">{label}</div>
        {icon && <span aria-hidden="true" className="grid size-9 place-items-center rounded-[10px] bg-brand-tint text-brand">{icon}</span>}
      </div>
      <div className="figure mt-1 text-[26px] font-bold leading-tight text-ink">{value}</div>
      {note && <div className={`mt-2 text-[13px] font-medium ${tone === "good" ? "text-good" : tone === "bad" ? "text-bad" : "text-muted"}`}>{note}</div>}
    </>
  );
  const cls = "block rounded-[14px] border border-line bg-surface p-5 text-ink no-underline shadow-card";
  return href ? <Link href={href} className={`${cls} transition-colors hover:border-[#c5cec9]`}>{body}</Link> : <section aria-label={label} className={cls}>{body}</section>;
}
