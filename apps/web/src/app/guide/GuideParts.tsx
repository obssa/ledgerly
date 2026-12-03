import Link from "@/components/Link";
import { Icon } from "@/components/app-shell/Icon";
import type { IconName } from "@/lib/navigation";
import { guide, pageHref, type GuidePage } from "@/lib/guide";
import { KeepCurrentInView } from "./GuideSearch";

export const BRAND_MARK = (
  <svg width="30" height="30" viewBox="0 0 28 28" aria-hidden="true">
    <rect width="28" height="28" rx="8" fill="#34D399" />
    <path d="M8 19V9M8 19h12M13 15l3-4 4 3" stroke="#0C2420" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const CategoryIcon = ({ name, className }: { name: string; className?: string }) => <Icon name={name as IconName} className={className} />;

/** The chapters and their pages; the page being read is marked. On a phone it folds away under "Chapters". */
export function GuideSidebar({ current }: { current?: GuidePage }) {
  const list = (
    <nav aria-label="User guide chapters" className="text-[14px]">
      <Link href="/guide" className={`mb-3 block rounded-lg px-3 py-2 font-semibold no-underline ${current ? "text-ink hover:bg-surface" : "bg-surface text-brand shadow-card"}`}>Guide home</Link>
      {guide().map((c) => (
        <div key={c.slug} className="mb-4">
          <p className="mb-1 flex items-center gap-2 px-3 text-[12px] font-bold uppercase tracking-[0.06em] text-faint">
            <CategoryIcon name={c.icon} className="size-4" />{c.title}
          </p>
          <ul>
            {c.pages.map((p) => {
              const on = current?.category === p.category && current.slug === p.slug;
              return (
                <li key={p.slug}>
                  <Link href={pageHref(p)} aria-current={on ? "page" : undefined}
                    className={`block rounded-lg px-3 py-1.5 no-underline transition-colors ${on ? "bg-brand-tint font-semibold text-brand-dark" : "text-muted hover:bg-surface hover:text-ink"}`}>
                    {p.title}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
  return (
    <>
      <details className="mb-4 rounded-xl border border-line bg-surface p-3 lg:hidden print:hidden">
        <summary className="cursor-pointer text-sm font-semibold">Chapters</summary>
        <div className="mt-3">{list}</div>
      </details>
      <aside id="guide-chapters" className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-[270px] shrink-0 self-start overflow-y-auto pb-8 pr-2 lg:block print:hidden">
        {list}
        <KeepCurrentInView />
      </aside>
    </>
  );
}
