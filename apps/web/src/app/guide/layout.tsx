import type { Metadata } from "next";
import Link from "@/components/Link";
import { BRAND_MARK } from "./GuideParts";
import { GuideSearch } from "./GuideSearch";
import { searchIndex } from "@/lib/guide";
import "./guide.css";

export const metadata: Metadata = {
  title: { default: "User guide", template: "%s · Evenbooks user guide" },
  description: "How to set up and use Evenbooks, step by step: company setup, sales, purchases, banking, inventory, accounting, tax and reports.",
};

/** The user guide: open to everyone, signed in or not, with its own bar (search, the PDF, a way into the app). */
export default function GuideLayout({ children }: LayoutProps<"/guide">) {
  return (
    <div className="guide min-h-screen bg-canvas text-ink">
      <a href="#guide-main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:shadow-card">Skip to the guide</a>
      <header className="sticky top-0 z-30 border-b border-line bg-surface/95 backdrop-blur print:hidden">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center gap-3 px-4 sm:px-6">
          <Link href="/guide" className="flex shrink-0 items-center gap-2.5 text-ink no-underline">
            {BRAND_MARK}
            <span className="text-[17px] font-extrabold tracking-tight">Evenbooks</span>
            <span className="hidden rounded-full bg-brand-tint px-2.5 py-0.5 text-[12px] font-bold text-brand sm:inline">User guide</span>
          </Link>
          <div className="ml-auto flex min-w-0 flex-1 items-center justify-end gap-2 sm:gap-3">
            <GuideSearch index={searchIndex()} />
            <a href="/guide/evenbooks-user-guide.pdf" className="btn hidden whitespace-nowrap md:inline-flex" download>Download PDF</a>
            <Link href="/" className="btn btn-primary hidden whitespace-nowrap sm:inline-flex">Open Evenbooks</Link>
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
