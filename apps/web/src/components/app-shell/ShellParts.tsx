import Link from "@/components/Link";
import { signOut } from "@/app/(auth)/actions";
import { getCompanyDay, getShellContext } from "@/lib/data";
import { scopeHash } from "@/lib/formDraft";
import { getSession } from "@/lib/session";
import { companyInitials } from "@/lib/companySwitch";
import { Icon } from "./Icon";
import { SwitchedNotice } from "./SwitchCompany";
import { CompanyGuard } from "./CompanyGuard";
import { InstallMenuItem } from "@/components/InstallApp";
import { NavSettingsFeed } from "./NavSettings";
import { HelpButton } from "@/components/assist/HelpButton";
import { AssistHost } from "@/components/assist/AssistHost";
import { TourHost } from "@/components/assist/TourHost";

/** Server parts of the app shell; the layout renders each inside <Suspense>. */

/** The company being worked in, and the switcher: other companies, and adding one to the same organisation. */
/**
 * 153: the company's settings the menu follows (Delivery notes in Sales while the company records them), read with the
 * frame's settings (no extra request) and handed to the menu drawn in the browser.
 */
export async function MenuSettings() {
  const { deliveryNotes } = await getCompanyDay();
  return <NavSettingsFeed settings={{ delivery_notes: deliveryNotes === true }} />;
}

/**
 * The assistant (Help in the top bar, and its panel): drawn only where the company has it on and the person's role
 * has it (`can.assistant` on the frame's settings, so no extra request).
 */
export async function AssistButton() {
  const { assistant } = await getCompanyDay();
  return assistant ? <HelpButton /> : null;
}

export async function Assistant() {
  const [{ assistant, assistantMay, assistantOnDevice, assistantQuestions, today, calendar, dateFormat }, { companyId, name }] = await Promise.all([getCompanyDay(), getSession()]);
  if (!assistant) return null;
  // The company's day and calendar (to read "last month" and "yesterday" its way), and whose unfinished forms are
  // whose (as DatePrefsBoundary names them), so the assistant can ask before replacing one.
  const scope = companyId ? `${companyId}:${scopeHash(name ?? "")}` : null;
  return <><AssistHost /><TourHost may={assistantMay ?? []} day={{ today, calendar, dateFormat }} scope={scope} onDevice={assistantOnDevice === true} questions={assistantQuestions === true} /></>;
}

/** On paper only: whose books a printed report is from. */
export async function PrintedCompany() {
  const { companyName } = await getShellContext();
  return <p className="printed-company hidden text-[13px] font-bold print:block">{companyName}</p>;
}

/** One company open in a browser at a time: this tab says which, and pauses when the browser moves to another. */
export async function CompanyGuardHost() {
  const { companyId, companyName } = await getShellContext();
  return companyId ? <CompanyGuard id={companyId} name={companyName} /> : null;
}

/** After a switch: "Now working in …", once. In the layout, not the switcher, which is on the page twice. */
export async function SwitchedCompany() {
  const { companyId, companyName } = await getShellContext();
  return <SwitchedNotice companyId={companyId ?? ""} companyName={companyName} />;
}

function otherCount(live: number, archived: number): string {
  const live_ = live === 1 ? "1 other company" : `${live} other companies`;
  if (archived === 0) return live_;
  return live === 0 ? `${archived} archived` : `${live_}, ${archived} archived`;
}

/**
 * `side`: in the phone menu, on the dark drawer. `bar`: in the top bar from a laptop up, beside the search, where the
 * menu drops down over the page: the company being worked in, Switch company, Company settings, Add a company.
 */
export async function CompanyBadge({ variant = "side" }: { variant?: "side" | "bar" }) {
  const { companyName, companyNote, companies, companyId, organisationId, demo, demoSession } = await getShellContext();
  const others = companies.filter((c) => c.id !== companyId && !c.archived);
  const archived = companies.filter((c) => c.id !== companyId && c.archived);
  const bar = variant === "bar";
  const item = `flex items-center gap-2.5 rounded-md px-2 py-1.5 text-sm font-semibold no-underline ${bar ? "text-ink hover:bg-canvas" : "text-white hover:bg-side"}`;
  const label = `px-2 pb-1 pt-1.5 text-[11px] font-bold uppercase tracking-[0.08em] ${bar ? "text-faint" : "text-side-label"}`;
  const quiet = bar ? "text-muted" : "text-[#a9bdb7]";
  const rule = bar ? "border-line-soft" : "border-[#23493f]";

  return (
    <details data-menu={bar ? "" : undefined} className={bar ? "group relative" : "group w-full rounded-xl border border-[#23493f] bg-[#102e28] text-white"}>
      <summary
        className={bar
          ? "flex max-w-[340px] cursor-pointer list-none items-center gap-2.5 rounded-xl border border-line bg-surface py-1 pl-1 pr-2.5 shadow-[0_1px_2px_rgba(14,26,23,0.04)] hover:border-[#c5cec9] [&::-webkit-details-marker]:hidden"
          : "flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden"}
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg text-[12px] font-extrabold text-mint ${bar ? "bg-side" : "bg-[#1d4a40]"}`}>{companyInitials(companyName)}</span>
          <span className="min-w-0">
            <span className="block truncate text-[13.5px] font-bold">{companyName}</span>
            <span className={`mt-0.5 block truncate text-[11.5px] ${quiet}`}>{companyNote}</span>
          </span>
        </span>
        {bar
          ? <Icon name="chevron" className="size-3.5 shrink-0 rotate-90 text-muted group-open:-rotate-90" />
          : <span aria-hidden="true" className="text-xs text-[#a9bdb7] group-open:rotate-180">▾</span>}
        <span className="sr-only">Company menu</span>
      </summary>
      <div className={bar
        ? "absolute left-0 top-[calc(100%+6px)] z-40 w-72 rounded-2xl border border-line bg-surface p-2 shadow-[0_16px_48px_rgba(12,36,32,0.18)] motion-safe:animate-[pop-in_140ms_ease-out]"
        : "border-t border-[#23493f] px-1.5 py-1.5"}
      >
        {/* The company on the page, ticked: the list reads as "here, and where else", and a switch is seen to land. */}
        <p className={label}>Working in</p>
        <div aria-current="true" className={`flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm ${bar ? "bg-canvas" : "bg-[#17382f]"}`}>
          <span aria-hidden="true" className={`grid size-7 shrink-0 place-items-center rounded-md text-[11px] font-extrabold text-mint ${bar ? "bg-side" : "bg-[#1d4a40]"}`}>{companyInitials(companyName)}</span>
          <span className="min-w-0 flex-1 truncate font-semibold">{companyName}</span>
          <svg aria-hidden="true" viewBox="0 0 16 16" className={`size-4 shrink-0 ${bar ? "text-brand" : "text-mint"}`} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
          <span className="sr-only">Current company</span>
        </div>
        {/* Switching always goes through the Switch company page: one list, with what needs attention in each, and a
            full page load into the company chosen. */}
        <div className={`mt-1 border-t ${rule} pt-1`}>
          {others.length + archived.length > 0 && (
            <Link href="/companies" data-switch-link="" className={item}>
              <svg aria-hidden="true" viewBox="0 0 16 16" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 5h10m0 0L10 2.5M12.5 5L10 7.5M13.5 11h-10m0 0L6 8.5M3.5 11L6 13.5" /></svg>
              <span className="min-w-0">
                Switch company
                <span className={`block text-[11.5px] font-normal ${quiet}`}>{otherCount(others.length, archived.length)}</span>
              </span>
            </Link>
          )}
          {bar && others.length + archived.length === 0 && <p className="px-2 py-1.5 text-sm text-muted">This is your only company.</p>}
          <Link href="/settings" className={item}>
            <Icon name="settings" className="size-4 shrink-0" /> Company settings
          </Link>
        </div>
        {/* A shared demo account adds no company (the API refuses it): said, rather than offered and then refused. */}
        {demoSession && (
          <p className={`px-2 py-1.5 text-[12.5px] ${bar ? "mt-1 border-t border-line-soft pt-2 text-muted" : "text-[#a9bdb7]"}`}>
            Adding a company needs your own account: the demo is shared.
          </p>
        )}
        {!demo && !demoSession && (
          <Link
            href={organisationId ? `/onboarding?organisation=${encodeURIComponent(organisationId)}` : "/onboarding"}
            className={`block rounded-md px-2 py-1.5 text-sm font-semibold ${bar ? "mt-1 border-t border-line-soft pt-2 text-brand hover:bg-canvas" : "text-mint hover:bg-side"}`}
          >
            + Add a company
          </Link>
        )}
      </div>
    </details>
  );
}


export async function UserMenu() {
  const { userName, companyName, companies, companyId, demo } = await getShellContext();
  const others = companies.filter((c) => c.id !== companyId).length;
  return (
    <details data-menu="" className="group relative">
      <summary aria-label={userName ? `Signed in as ${userName}` : "Signed in"}
        className="flex cursor-pointer list-none items-center gap-2 rounded-full border border-line bg-surface py-1 pl-1 pr-2.5 shadow-[0_1px_2px_rgba(14,26,23,0.04)] hover:border-[#c5cec9] [&::-webkit-details-marker]:hidden">
        <span className="grid size-8 place-items-center rounded-full bg-brand text-[13px] font-bold text-white">{companyInitials(userName)}</span>
        <span className="hidden max-w-[140px] truncate text-[13px] font-semibold xl:inline">{userName || "Signed in"}</span>
        <Icon name="chevron" className="size-3.5 rotate-90 text-muted" />
      </summary>
      <div className="absolute right-0 top-[calc(100%+6px)] z-40 w-64 rounded-2xl border border-line bg-surface p-2 shadow-[0_16px_48px_rgba(12,36,32,0.18)]">
        <div className="border-b border-line-soft px-2.5 pb-2.5 pt-1.5">
          <div className="truncate text-sm font-bold">{userName || "Signed in"}</div>
          <div className="truncate text-xs text-muted">{companyName}</div>
        </div>
        {others > 0 && <Link href="/companies" data-switch-link="" className="mt-1 block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas">Switch company</Link>}
        <Link href="/security" className={`${others > 0 ? "" : "mt-1 "}block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas`}>Sign-in security</Link>
        <Link href="/settings" className="block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas">Company settings</Link>
        <Link href="/guide" target="_blank" className="block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas">User guide</Link>
        {/* The guide, who can help, and the support address when this deployment set one (src/lib/support.ts). */}
        <Link href="/help" className="block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas">Help and support</Link>
        {/* 127: what this person reported with Report an issue, and what support did about it. */}
        <InstallMenuItem />
        {!demo && <Link href="/issues" className="block rounded-lg px-2.5 py-2 text-sm font-semibold text-ink no-underline hover:bg-canvas">My reports</Link>}
        {!demo && (
          <form action={signOut} data-signout="">
            <button type="submit" className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-bad hover:bg-bad-tint">
              <Icon name="signout" className="size-4" /> Sign out
            </button>
          </form>
        )}
      </div>
    </details>
  );
}
