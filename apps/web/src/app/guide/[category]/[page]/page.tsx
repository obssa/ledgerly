import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/Link";
import { GuideSidebar } from "../../GuideParts";
import { findPage, guide, pageHref, renderPage } from "@/lib/guide";

/** Every page of the guide is built ahead; there are no others. */
export function generateStaticParams() {
  return guide().flatMap((c) => c.pages.map((p) => ({ category: c.slug, page: p.slug })));
}

export async function generateMetadata({ params }: PageProps<"/guide/[category]/[page]">): Promise<Metadata> {
  const { category, page } = await params;
  const found = findPage(category, page);
  return found ? { title: found.page.title, description: found.page.summary } : {};
}

/** One page of the guide: the chapters on the left, the page, and what is on it on the right. */
export default async function GuidePageView({ params }: PageProps<"/guide/[category]/[page]">) {
  const { category, page } = await params;
  const found = findPage(category, page);
  if (!found) notFound();
  const { category: chapter, page: p, prev, next } = found;
  const toc = p.headings;

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-x-10 px-4 py-8 sm:px-6 lg:flex-row">
      <GuideSidebar current={p} />
      <main id="guide-main" className="min-w-0 flex-1">
        <article className="mx-auto max-w-[800px]">
          <nav aria-label="Breadcrumb" className="text-[13px] text-muted">
            <Link href="/guide" className="text-muted no-underline hover:text-ink">User guide</Link>
            <span aria-hidden="true" className="mx-1.5">›</span>
            <Link href={pageHref(chapter.pages[0])} className="text-muted no-underline hover:text-ink">{chapter.title}</Link>
          </nav>
          <h1 className="mt-2 text-[32px] font-extrabold leading-tight tracking-tight">{p.title}</h1>
          {p.summary && <p className="mt-2 text-[17px] leading-relaxed text-muted">{p.summary}</p>}
          <div className="guide-prose mt-6" dangerouslySetInnerHTML={{ __html: renderPage(p) }} />
          <nav aria-label="Previous and next pages" className="mt-12 grid gap-3 border-t border-line pt-6 sm:grid-cols-2">
            {prev ? (
              <Link href={pageHref(prev)} className="rounded-2xl border border-line bg-surface p-4 no-underline hover:border-brand/40">
                <span className="block text-[12px] font-semibold text-faint">Previous</span>
                <span className="block font-semibold text-ink">{prev.title}</span>
              </Link>
            ) : <span />}
            {next && (
              <Link href={pageHref(next)} className="rounded-2xl border border-line bg-surface p-4 text-right no-underline hover:border-brand/40">
                <span className="block text-[12px] font-semibold text-faint">Next</span>
                <span className="block font-semibold text-ink">{next.title}</span>
              </Link>
            )}
          </nav>
        </article>
      </main>
      {toc.length > 1 && (
        <aside className="sticky top-20 hidden max-h-[calc(100vh-6rem)] w-[220px] shrink-0 overflow-y-auto xl:block print:hidden" aria-label="On this page">
          <p className="mb-2 text-[12px] font-bold uppercase tracking-[0.06em] text-faint">On this page</p>
          <ul className="border-l border-line text-[13.5px]">
            {toc.map((h) => (
              <li key={h.id}><a href={`#${h.id}`} className={`block py-1 text-muted no-underline hover:text-brand ${h.depth === 3 ? "pl-6" : "pl-3"}`}>{h.text}</a></li>
            ))}
          </ul>
        </aside>
      )}
    </div>
  );
}
