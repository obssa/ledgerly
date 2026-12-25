import { Suspense } from "react";
import Link from "@/components/Link";
import { getShellContext } from "@/lib/data";

/**
 * A record or page that is not in this company. The usual cause is a link to another company's record (from an
 * email, a bookmark, or a colleague): so people with more than one company are offered Switch company, where they can
 * open the right one, and everyone gets the way back to the overview.
 */
export default function AppNotFound() {
  return (
    <section className="mx-auto mt-10 max-w-[520px] rounded-2xl border border-line bg-surface p-7 text-center shadow-card">
      <title>Not found · Evenbooks</title>
      <h1 className="text-[20px] font-bold tracking-[-0.01em]">This isn&apos;t in this company</h1>
      <p className="mt-2 text-sm text-muted">
        The page or record could not be found here. It may have been deleted, or it may belong to another company.
      </p>
      <div className="mt-5 flex flex-wrap justify-center gap-2">
        <Suspense fallback={null}>
          <SwitchCompany />
        </Suspense>
        <Link href="/" className="btn">Overview</Link>
      </div>
    </section>
  );
}

async function SwitchCompany() {
  const { companies, companyId, companyName } = await getShellContext();
  if (!companies.some((c) => c.id !== companyId)) return null;
  return (
    <Link href="/companies" data-switch-link="" className="btn btn-primary" title={`You are working in ${companyName}`}>
      Switch company
    </Link>
  );
}
