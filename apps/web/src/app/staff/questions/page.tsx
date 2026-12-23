import { Dt } from "@/components/Dt";
import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/lib/api";
import { staffApi, staffToken } from "@/lib/staff";

export const metadata = { title: "Unanswered questions" };

/**
 * Questions the assistant could not answer (166), over the last 90 days, the most asked first: what to add to the guide
 * (an answer, or a way of asking in content/assist/questions). Never the company or the person who asked.
 */
export default function StaffQuestionsPage({ searchParams }: PageProps<"/staff/questions">) {
  return <Suspense fallback={null}><Questions searchParams={searchParams} /></Suspense>;
}

async function Questions({ searchParams }: Pick<PageProps<"/staff/questions">, "searchParams">) {
  const token = await staffToken();
  if (!token) redirect("/staff/sign-in");
  const q = await searchParams;
  const one = (k: string) => (typeof q[k] === "string" ? (q[k] as string) : "");
  const search = one("search").slice(0, 100);
  const page = Math.max(1, Math.min(1000, Number(one("page")) || 1));
  let list;
  try {
    list = await staffApi.assistQuestions(token, { search: search || undefined, page: String(page) });
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) redirect("/staff/sign-in");
    throw error;
  }
  const next = `/staff/questions?${new URLSearchParams({ ...(search ? { search } : {}), page: String(page + 1) })}`;

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-extrabold tracking-tight">Unanswered questions</h1>
        <Link href="/staff" className="text-[13px] font-semibold text-brand">Customers</Link>
      </div>
      <p className="mb-4 max-w-[70ch] text-[13.5px] text-muted">
        How-to questions the assistant found no good answer for in the last 90 days, the same question counted together. Add the answer to the
        guide, or the question as a way of asking for the section that answers it. Emails and long numbers were masked before they were kept.
      </p>
      <form action="/staff/questions" className="mb-4 flex gap-2">
        <input className="field max-w-[320px]" name="search" defaultValue={search} placeholder="Words in the question" aria-label="Find a question" />
        <button type="submit" className="btn">Find</button>
      </form>
      {list.data.length === 0 ? <p className="text-sm text-muted">No question here.</p> : (
        <ul className="grid gap-3">
          {list.data.map((r) => (
            <li key={r.question} className="rounded-xl border border-line p-3">
              <p className="text-[14px] font-semibold">{r.question}</p>
              <p className="mt-1 text-[12.5px] text-muted">
                Asked {r.asked} {r.asked === 1 ? "time" : "times"} in {r.companies} {r.companies === 1 ? "company" : "companies"} · last <Dt v={r.last_asked} time />
              </p>
              {r.pages.length > 0 && <p className="mt-1 truncate font-mono text-[12px] text-muted">{r.pages.join("  ·  ")}</p>}
            </li>
          ))}
        </ul>
      )}
      {list.total > list.page * 50 && <p className="mt-4"><Link href={next} className="btn">Next 50</Link></p>}
    </>
  );
}
