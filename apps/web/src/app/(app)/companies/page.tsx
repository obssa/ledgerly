import { Suspense } from "react";
import Link from "@/components/Link";
import { Card, PageTitle, Pill } from "@/components/ui";
import { OpenInCompany } from "@/components/app-shell/SwitchCompany";
import { companyInitials } from "@/lib/companySwitch";
import { getYourCompanies, type YourCompany } from "@/lib/data";
import { countsOf, samePath, type CompanyHealth } from "@/lib/practice";

export const metadata = { title: "Your companies" };

/** How many of a company's notices are named in its row; the rest are counted. */
const NAMED = 3;

/**
 * Your companies (module 12, the accountant practice): every company the person belongs to, what needs attention in
 * each (the assistant's notices, read from that company's books with the person's role there), and a click to open
 * one, at its overview or straight at a notice. Each row fills in as its company answers; nothing is changed here.
 */
export default async function YourCompaniesPage() {
  const { current, companies, health } = await getYourCompanies();
  const live = companies.filter((c) => !c.archived);
  const archived = companies.filter((c) => c.archived);
  return (
    <>
      <PageTitle title="Your companies"
        description={`Every company you belong to (${live.length}), with what needs attention in each. What you see in a company follows your role there.`} />
      <Card className="p-0" label="Companies">
        <ul className="divide-y divide-line-soft" data-assist="your-companies">
          {live.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4" data-company={c.id}>
              <Name company={c} here={c.id === current} />
              <div className="min-w-[240px] flex-1">
                <Suspense fallback={<p className="text-[13px] text-muted" role="status">Reading what needs attention…</p>}>
                  <Health company={c} here={c.id === current} health={health.get(c.id)} />
                </Suspense>
              </div>
              <Open company={c} here={c.id === current} />
            </li>
          ))}
        </ul>
      </Card>
      {archived.length > 0 && (
        <Card className="mt-5 p-0" label="Archived companies">
          <h2 className="px-5 pt-4 text-[14px] font-bold">Archived <span className="font-normal text-muted">(read-only)</span></h2>
          <ul className="divide-y divide-line-soft">
            {archived.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center gap-4 px-5 py-3">
                <Name company={c} here={c.id === current} />
                <span className="flex-1 text-[13px] text-muted">Its books can be opened, read and exported.</span>
                <Open company={c} here={c.id === current} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function Name({ company, here }: { company: YourCompany; here: boolean }) {
  return (
    <div className="flex w-[260px] min-w-0 max-w-full items-center gap-3">
      <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-side text-[12px] font-extrabold text-mint">{companyInitials(company.name)}</span>
      <span className="min-w-0">
        <span className="block truncate text-[14.5px] font-bold">{company.name}</span>
        <span className="block text-[12.5px] text-muted">{company.currency}{here ? " · you are working in it" : ""}</span>
      </span>
    </div>
  );
}

const openClass = "btn min-h-9 px-3 text-[13px]";

function Open({ company, here }: { company: YourCompany; here: boolean }) {
  if (here) return <Link href="/" className={openClass}>Overview</Link>;
  return <OpenInCompany id={company.id} name={company.name} className={openClass} title={`Switch to ${company.name}`}>Open</OpenInCompany>;
}

async function Health({ company, here, health }: { company: YourCompany; here: boolean; health?: Promise<CompanyHealth> }) {
  const got = health ? await health : { state: "failed" as const };
  if (got.state === "off") return <p className="text-[13px] text-muted">Its notices are off: the company has the assistant switched off.</p>;
  if (got.state === "role") return <p className="text-[13px] text-muted">Your role there does not include its reports.</p>;
  if (got.state === "failed") return <p className="text-[13px] text-muted">Could not be read just now. Open the company to see it.</p>;
  if (got.items.length === 0) return <Pill tone="good">Nothing needs attention</Pill>;
  const { bad, warn } = countsOf(got.items);
  const rest = got.items.length - NAMED;
  const link = "text-left text-[13.5px] font-semibold text-brand underline-offset-2 hover:underline";
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {bad > 0 && <Pill tone="bad">{bad} urgent</Pill>}
        {warn > 0 && <Pill tone="warn">{warn} to look at</Pill>}
      </div>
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
    </div>
  );
}
