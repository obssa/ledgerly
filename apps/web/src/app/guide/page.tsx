import Link from "@/components/Link";
import { CategoryIcon, GuideSidebar } from "./GuideParts";
import { guide, pageHref } from "@/lib/guide";
import { TAGLINE } from "@/lib/brand";

export const metadata = { title: { absolute: "Evenbooks user guide" } };

/** The first steps, in the order a new company takes them. Each is a page of the guide, if it exists. */
const FIRST_STEPS = [
  ["getting-started", "set-up-your-company", "Set up your company", "Name, tax number, VAT, fiscal year and your chart of accounts."],
  ["moving-your-books", "before-you-import", "Move your books in", "Customers, suppliers, products and opening balances from a spreadsheet."],
  ["sales", "invoices", "Send your first invoice", "Bill a customer and get paid by bank, cash or mobile money."],
  ["banking", "reconcile", "Reconcile your bank", "Match the statement to your books, line by line."],
] as const;

export default function GuideHome() {
  const chapters = guide();
  const pages = new Set(chapters.flatMap((c) => c.pages.map((p) => `${p.category}/${p.slug}`)));
  const steps = FIRST_STEPS.filter(([c, p]) => pages.has(`${c}/${p}`));
  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-x-10 px-4 py-8 sm:px-6 lg:flex-row">
      <GuideSidebar />
      <main id="guide-main" className="min-w-0 flex-1">
        <section className="rounded-3xl border border-line bg-[linear-gradient(135deg,#0e2b26_0%,#0b2420_60%,#0f3d35_100%)] px-6 py-10 text-white sm:px-10">
          <p className="text-[13px] font-bold uppercase tracking-[0.08em] text-mint">User guide</p>
          <h1 className="mt-2 max-w-[720px] text-[34px] font-extrabold leading-tight tracking-tight sm:text-[40px]">Everything you need to run your books in Evenbooks</h1>
          <p className="mt-3 max-w-[640px] text-[16px] leading-relaxed text-[#c9d6d2]">{TAGLINE}. Step-by-step guides with screenshots, from creating your account to closing the year.</p>
          <div className="mt-6 flex flex-wrap gap-3">
            {chapters[0]?.pages[0] && <Link href={pageHref(chapters[0].pages[0])} className="btn btn-primary">Start here</Link>}
            <a href="/guide/evenbooks-user-guide.pdf" className="btn" download>Download the PDF</a>
          </div>
        </section>

        {steps.length > 0 && (
          <section className="mt-10" aria-labelledby="first-steps">
            <h2 id="first-steps" className="text-[20px] font-extrabold tracking-tight">Your first day</h2>
            <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {steps.map(([c, p, title, note], i) => (
                <li key={p}>
                  <Link href={`/guide/${c}/${p}`} className="group block h-full rounded-2xl border border-line bg-surface p-5 text-ink no-underline shadow-card transition-all hover:-translate-y-0.5 hover:border-brand/40">
                    <span className="grid size-8 place-items-center rounded-full bg-brand-tint text-sm font-extrabold text-brand">{i + 1}</span>
                    <span className="mt-3 block font-bold group-hover:text-brand">{title}</span>
                    <span className="mt-1 block text-[13.5px] text-muted">{note}</span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}

        <section className="mt-10" aria-labelledby="chapters">
          <h2 id="chapters" className="text-[20px] font-extrabold tracking-tight">Chapters</h2>
          <div className="mt-4 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {chapters.map((c) => (
              <article key={c.slug} className="rounded-2xl border border-line bg-surface p-5 shadow-card">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 place-items-center rounded-xl bg-brand-tint text-brand"><CategoryIcon name={c.icon} className="size-5" /></span>
                  <div>
                    <h3 className="font-bold"><Link href={pageHref(c.pages[0])} className="text-ink no-underline hover:text-brand">{c.title}</Link></h3>
                    <p className="text-[13px] text-muted">{c.summary}</p>
                  </div>
                </div>
                <ul className="mt-4 grid gap-1 text-[14px]">
                  {c.pages.map((p) => (
                    <li key={p.slug}><Link href={pageHref(p)} className="text-brand no-underline hover:underline">{p.title}</Link></li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
