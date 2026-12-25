import { Suspense } from "react";
import Link from "@/components/Link";
import { Pill } from "@/components/ui";
import { ForgetOnSignOut } from "@/components/FormDrafts";
import { OpenInCompany } from "@/components/app-shell/SwitchCompany";
import { signOut } from "@/app/(auth)/actions";
import { BRAND } from "@/lib/brand";
import { companyInitials } from "@/lib/companySwitch";
import { countryOf } from "@/lib/countries";
import { getYourCompanies, type YourCompany } from "@/lib/data";
import { chooserOrder, countsOf, roleName, samePath, type CompanyHealth } from "@/lib/practice";
import { CompanyChooser, LastOpened } from "./CompanyChooser";

export const metadata = { title: "Choose a company" };

/** How many of a company's notices are named on its card; the rest are counted. */
const NAMED = 3;

/**
 * The company chooser (25 Dec 2026): after signing in with several companies, from Switch company, and for an
 * accountant who looks after several businesses (the spec's practice view, module 12). Every company the person belongs
 * to, with their role there and what needs attention in each (the assistant's notices, read from that company's books
 * with the person's role there). Choosing one opens it on a fresh page (app/company/switch). A page of its own, with no
 * menus: it needs a session but no company, and nothing is changed here.
 */
export default function ChooseCompanyPage() {
  // The list needs the session: read while the page streams (cacheComponents), the heading is there at once.
  return (
    <Suspense fallback={<Loading />}>
      <Chooser />
    </Suspense>
  );
}

function Loading() {
  return (
    <div className="min-h-screen bg-[#f4f7f5]">
      <main className="mx-auto max-w-[960px] px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        <h1 className="text-[28px] font-extrabold tracking-tight sm:text-[32px]">Choose a company</h1>
        <p role="status" className="mt-1.5 text-[15px] text-muted">Getting your companies…</p>
      </main>
    </div>
  );
}

async function Chooser() {
  const { current, companies, health, userName, demoSession } = await getYourCompanies();
  const live = chooserOrder(companies.filter((c) => !c.archived), current);
  const archived = chooserOrder(companies.filter((c) => c.archived), current);
  const here = companies.find((c) => c.id === current) ?? null;
  // A company added from here joins the organisation of the company being worked in, or of the first one owned.
  const organisation = here?.organisationId || companies.find((c) => c.role === "owner")?.organisationId || "";

  return (
    <div className="min-h-screen bg-[#f4f7f5]">
      <ForgetOnSignOut />
      <header className="border-b border-line/70 bg-surface/80 backdrop-blur">
        <div className="mx-auto flex max-w-[960px] items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <span className="flex items-center gap-2.5">
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="#34D399" />
              <path d="M8 19V9M8 19h12M13 15l3-4 4 3" stroke="#0C2420" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span className="text-[18px] font-extrabold tracking-tight">{BRAND}</span>
          </span>
          <span className="flex min-w-0 items-center gap-3">
            {userName && (
              <span className="hidden min-w-0 items-center gap-2 sm:flex">
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-brand text-[12.5px] font-bold text-white">{companyInitials(userName)}</span>
                <span className="truncate text-[13.5px] font-semibold">{userName}</span>
              </span>
            )}
            {!demoSession && (
              <form action={signOut} data-signout="">
                <button type="submit" className="btn min-h-9 px-3 text-[13px]">Sign out</button>
              </form>
            )}
          </span>
        </div>
      </header>

      <main id="content" className="mx-auto max-w-[960px] px-4 pb-16 pt-8 sm:px-6 sm:pt-12">
        {here && (
          <Link href="/" className="mb-4 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-brand hover:underline">
            <span aria-hidden="true">‹</span> Back to {here.name}
          </Link>
        )}
        <h1 className="text-[28px] font-extrabold tracking-tight sm:text-[32px]">Choose a company</h1>
        <p className="mt-1.5 text-[15px] text-muted">
          {live.length === 1 ? "You belong to one company." : `You belong to ${live.length} companies.`}
          {here ? <> You are working in <b className="text-ink">{here.name}</b>.</> : " Choose the one to open."}
        </p>

        <div className="mt-7">
          <CompanyChooser
            entries={live.map((c) => ({ id: c.id, name: c.name, currency: c.currency, country: countryOf(c.country)?.name ?? c.country, role: c.role,
              card: <CompanyCard company={c} here={c.id === current} health={health.get(c.id)} /> }))}
          />
        </div>

        {!demoSession && (
          <Link
            href={organisation ? `/onboarding?organisation=${encodeURIComponent(organisation)}` : "/onboarding"}
            className="mt-3 flex items-center gap-3 rounded-2xl border border-dashed border-[#c5cec9] bg-transparent px-4 py-4 text-[14px] font-semibold text-brand hover:border-brand hover:bg-surface"
          >
            <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-xl bg-brand-tint text-[20px] font-bold">+</span>
            <span>
              Add a company
              <span className="block text-[12.5px] font-normal text-muted">Its own books, chart of accounts and team.</span>
            </span>
          </Link>
        )}

        {archived.length > 0 && (
          <details className="group mt-8 rounded-2xl border border-line bg-surface">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-[14px] font-bold [&::-webkit-details-marker]:hidden">
              <span>Archived <span className="font-normal text-muted">({archived.length}, read-only)</span></span>
              <span aria-hidden="true" className="text-muted group-open:rotate-180">▾</span>
            </summary>
            <ul className="divide-y divide-line-soft border-t border-line-soft">
              {archived.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center gap-3 px-4 py-3" data-company={c.id}>
                  <Tile name={c.name} quiet />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[14px] font-semibold">{c.name}</span>
                    <span className="block text-[12.5px] text-muted">Its books can be opened, read and exported.</span>
                  </span>
                  {c.id === current
                    ? <Link href="/" className="btn min-h-9 px-3 text-[13px]">Continue</Link>
                    : <OpenInCompany id={c.id} name={c.name} className="btn min-h-9 px-3 text-[13px]" title={`Open ${c.name}, read-only`}>Open</OpenInCompany>}
                </li>
              ))}
            </ul>
          </details>
        )}

        <p className="mt-10 flex items-start gap-2 text-[12.5px] leading-relaxed text-muted">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="mt-px size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="10" cy="10" r="7.5" /><path d="M10 9v5M10 6.5v.01" /></svg>
          <span>
            One company is open in a browser at a time: choosing another here moves every tab of this browser to it. To work
            in two companies side by side, use a second browser or a private window.
          </span>
        </p>
      </main>
    </div>
  );
}

function Tile({ name, quiet = false }: { name: string; quiet?: boolean }) {
  return (
    <span aria-hidden="true" className={`grid size-11 shrink-0 place-items-center rounded-xl text-[14px] font-extrabold ${quiet ? "bg-canvas text-faint" : "bg-side text-mint"}`}>
      {companyInitials(name)}
    </span>
  );
}

/**
 * One company: its name, where and in what currency it keeps its books, the person's role there, and what needs
 * attention (filled in as its company answers). The whole card opens it; a notice opens it at the page where it is
 * dealt with.
 */
function CompanyCard({ company: c, here, health }: { company: YourCompany; here: boolean; health?: Promise<CompanyHealth> }) {
  const role = roleName(c.role);
  // The open button covers the card (its ::after), so a click anywhere on it opens the company; the notices sit above.
  const cover = "after:absolute after:inset-0 after:rounded-2xl after:content-['']";
  const button = `btn ${here ? "" : "btn-primary"} min-h-10 shrink-0 px-4 text-[13.5px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand ${cover}`;
  return (
    <div className={`relative rounded-2xl border bg-surface p-4 shadow-[0_1px_2px_rgba(14,26,23,0.04)] transition-[border-color,box-shadow] duration-150 hover:shadow-[0_8px_24px_rgba(12,36,32,0.08)] sm:p-5 ${here ? "border-brand/50" : "border-line hover:border-[#c5cec9]"}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <Tile name={c.name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-[16px] font-bold">{c.name}</h2>
            {here ? <span className="rounded-full bg-brand-tint px-2 py-0.5 text-[11.5px] font-semibold text-brand">Working here now</span> : <LastOpened id={c.id} />}
          </div>
          <p className="mt-0.5 text-[13px] text-muted">{[countryOf(c.country)?.name ?? c.country, c.currency, role ? `Your role: ${role}` : null].filter(Boolean).join(" · ")}</p>
        </div>
        {here
          ? <Link href="/" data-open="" className={button}>Continue</Link>
          : <OpenInCompany id={c.id} name={c.name} className={button} title={`Open ${c.name}`} open>Open</OpenInCompany>}
      </div>
      <div className="relative z-10 mt-3 border-t border-line-soft pt-3">
        <Suspense fallback={<p className="text-[13px] text-muted" role="status">Reading what needs attention…</p>}>
          <Health company={c} here={here} health={health} />
        </Suspense>
      </div>
    </div>
  );
}

async function Health({ company, here, health }: { company: YourCompany; here: boolean; health?: Promise<CompanyHealth> }) {
  const got = health ? await health : { state: "failed" as const };
  if (got.state === "off") return <p className="text-[13px] text-muted">Its notices are off: the company has the assistant switched off.</p>;
  if (got.state === "role") return <p className="text-[13px] text-muted">Your role there does not include its reports.</p>;
  if (got.state === "mfa") return <p className="text-[13px] text-muted">Asks for an authenticator app before its books open.</p>;
  if (got.state === "failed") return <p className="text-[13px] text-muted">Could not be read just now. Open the company to see it.</p>;
  if (got.items.length === 0) return <Pill tone="good">Nothing needs attention</Pill>;
  const { bad, warn } = countsOf(got.items);
  const rest = got.items.length - NAMED;
  const link = "text-left text-[13.5px] font-semibold text-brand underline-offset-2 hover:underline";
  return (
    <details className="group/notes">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-2 [&::-webkit-details-marker]:hidden">
        {bad > 0 && <Pill tone="bad">{bad} urgent</Pill>}
        {warn > 0 && <Pill tone="warn">{warn} to look at</Pill>}
        <span className="text-[12.5px] font-semibold text-brand group-open/notes:hidden">See what needs attention</span>
        <span className="hidden text-[12.5px] font-semibold text-brand group-open/notes:inline">Hide</span>
      </summary>
      <ul className="mt-2 space-y-1">
        {got.items.slice(0, NAMED).map((i) => (
          <li key={i.key} className="text-[13.5px]">
            {here
              ? <Link href={samePath(i.href)} className={link} title={i.reason}>{i.title}</Link>
              : <OpenInCompany id={company.id} name={company.name} next={samePath(i.href)} className={link} title={i.reason}>{i.title}</OpenInCompany>}
          </li>
        ))}
      </ul>
      {rest > 0 && <p className="mt-1 text-[12.5px] text-muted">and {rest} more on its overview</p>}
    </details>
  );
}
