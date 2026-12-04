import { BRAND_MARK, CategoryIcon } from "../GuideParts";
import { GUIDE_EDITION, guide, renderPage } from "@/lib/guide";
import { TAGLINE } from "@/lib/brand";

export const metadata = { title: "The whole guide, to print", robots: { index: false } };

/**
 * The whole guide as one document, printed to the PDF (e2e/guide-pdf.mjs): a cover, the contents, then each chapter on
 * a new page with its pages after it. Links between pages become links within the document.
 */
export default function GuidePrint() {
  const chapters = guide();
  return (
    <main id="guide-main" className="guide-print mx-auto max-w-[860px] bg-surface px-6 py-10 print:max-w-none print:p-0">
      <section className="print-cover">
        <div className="flex items-center gap-3">{BRAND_MARK}<span className="text-[22px] font-extrabold tracking-tight">Evenbooks</span></div>
        <h1 className="mt-24 text-[46px] font-extrabold leading-[1.05] tracking-tight">User guide</h1>
        <p className="mt-4 text-[19px] text-muted">{TAGLINE}</p>
        <p className="mt-2 max-w-[520px] text-[15px] leading-relaxed text-muted">
          How to set up and use Evenbooks, step by step: your company, moving your books in, sales, purchases, banking,
          inventory, accounting, tax and reports.
        </p>
        <p className="mt-auto pt-24 text-[13px] text-faint">Edition: {GUIDE_EDITION} · Read it online at app.evenbooks.net/guide</p>
      </section>

      <section className="print-contents" aria-labelledby="contents">
        <h2 id="contents" className="text-[26px] font-extrabold tracking-tight">Contents</h2>
        <ol className="mt-6 grid gap-5">
          {chapters.map((c, i) => (
            <li key={c.slug}>
              <a href={`#chapter-${c.slug}`} className="flex items-center gap-2 text-[16px] font-bold text-ink no-underline">
                <span className="text-brand">{i + 1}.</span> {c.title}
              </a>
              <ol className="mt-1.5 grid gap-0.5 pl-6 text-[14px]">
                {c.pages.map((p) => <li key={p.slug}><a href={`#${p.category}-${p.slug}`} className="text-muted no-underline">{p.title}</a></li>)}
              </ol>
            </li>
          ))}
        </ol>
      </section>

      {chapters.map((c, i) => (
        <section key={c.slug} className="print-chapter">
          <header id={`chapter-${c.slug}`} className="print-chapter-head">
            <span className="grid size-12 place-items-center rounded-2xl bg-brand-tint text-brand"><CategoryIcon name={c.icon} className="size-6" /></span>
            <p className="mt-6 text-[14px] font-bold uppercase tracking-[0.08em] text-brand">Chapter {i + 1}</p>
            <h2 className="mt-1 text-[34px] font-extrabold tracking-tight">{c.title}</h2>
            <p className="mt-2 text-[16px] text-muted">{c.summary}</p>
          </header>
          {c.pages.map((p) => (
            <article key={p.slug} id={`${p.category}-${p.slug}`} className="print-page">
              <h2 className="text-[26px] font-extrabold leading-tight tracking-tight">{p.title}</h2>
              {p.summary && <p className="mt-1.5 text-[15px] text-muted">{p.summary}</p>}
              <div className="guide-prose mt-5" dangerouslySetInnerHTML={{ __html: renderPage(p, { inPrint: true }) }} />
            </article>
          ))}
        </section>
      ))}
    </main>
  );
}
