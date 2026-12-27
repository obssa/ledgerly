import { Suspense } from "react";
import { connection } from "next/server";
import { Sidebar } from "@/components/app-shell/Sidebar";
import { Topbar } from "@/components/app-shell/Topbar";
import PageLoading from "@/components/PageLoading";
import { DatePrefsBoundary } from "@/components/DatePrefsBoundary";
import { AssistButton, Assistant, CompanyBadge, CompanyGuardHost, MenuSettings, PrintedCompany, SwitchedCompany, UserMenu } from "@/components/app-shell/ShellParts";
import { isDemoMode } from "@/lib/api";
import { getSession } from "@/lib/session";
import { getDateFormatter, getIssueStatus, getSubscription } from "@/lib/data";
import { subscriptionNotice } from "@/lib/subscription";
import { SessionTimer } from "@/components/SessionTimer";
import { ReportIssue } from "@/components/issues/ReportIssue";
import { PageMemory } from "@/components/entry/EntryShell";
import { EntryFrame } from "@/components/entry/EntryFrame";

/**
 * Signs a person out after an hour without activity, and when the session's 12 hours are up, warning first. The hour
 * is the API's SESSION_IDLE_MINUTES (the web server is given the same value); only for a signed-in session.
 */
async function SessionEnd() {
  await connection();
  const { token } = await getSession();
  if (!token) return null;
  const minutes = Number(process.env.SESSION_IDLE_MINUTES ?? 60);
  return <SessionTimer idleMinutes={Number.isFinite(minutes) && minutes >= 0 ? minutes : 60} />;
}

/**
 * Report an issue (127): the button at the bottom right, while the testing phase and the company allow it, for anyone
 * signed in (not the shared demo). Its badge counts the person's reports fixed and waiting for them to check.
 */
async function IssueReporter() {
  const [status, { companyId }] = await Promise.all([getIssueStatus(), getSession()]);
  if (!status?.enabled || !companyId) return null;
  return <ReportIssue awaiting={status.awaiting} companyId={companyId} />;
}

/** The subscription's notice: read-only books, an overdue payment, a trial ending soon (src/lib/subscription.ts). */
async function SubscriptionBanner() {
  const [subscription, dates] = await Promise.all([getSubscription(), getDateFormatter()]);
  const notice = subscriptionNotice(subscription, (iso) => dates.date(iso));
  if (!notice) return null;
  return (
    <p role="status" className={`mb-4 rounded-lg px-3 py-2 text-[13px] font-semibold ${notice.tone === "bad" ? "bg-bad-tint text-bad" : "bg-warn-tint text-warn"}`}>
      {notice.text}
    </p>
  );
}

/** Decided per request, so one built image can run in demo mode or against an API. */
async function DemoBanner() {
  await connection();
  const { demo } = await getSession();
  if (demo) {
    return (
      <p role="status" className="mb-4 inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[12.5px] font-semibold text-muted">
        <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
        Demo · signed in as {demo}
      </p>
    );
  }
  if (!isDemoMode()) return null;
  return (
    <p className="mb-4 rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
      Demo mode: showing sample data. Set LEDGERLY_API_URL to connect to the API.
    </p>
  );
}

export default function AppLayout({ children }: LayoutProps<"/">) {
  return (
    // From a laptop up the menu's colour runs the full height of a long page, behind the sticky menu.
    <div className="flex min-h-screen lg:bg-[linear-gradient(to_right,var(--color-side)_80px,transparent_80px)]">
      <Sidebar
        company={
          <Suspense fallback={<div className="h-[54px] rounded-xl border border-[#23493f] bg-[#102e28]" />}>
            <CompanyBadge />
          </Suspense>
        }
      />
      <div className="min-w-0 flex-1">
        {/* data-topbar: a document's own bar stays under this one, and measures it (components/document/StickyBar). */}
        <div data-topbar="" className="z-30 border-b border-line/70 bg-canvas px-4 py-3 sm:px-6 md:sticky md:top-0 lg:px-8 print:hidden">
          <div className="mx-auto max-w-[1440px]">
            <Topbar
              company={
                <Suspense fallback={<div className="h-[42px] w-[220px] rounded-xl border border-line bg-surface" />}>
                  <CompanyBadge variant="bar" />
                </Suspense>
              }
              user={
                <Suspense fallback={<div className="h-10 w-[84px] rounded-full bg-line-soft" />}>
                  <UserMenu />
                </Suspense>
              }
              help={
                // The button's own size, so the bar does not move when it arrives.
                <Suspense fallback={<div className="h-10 w-[38px] rounded-full bg-line-soft sm:w-[78px]" />}>
                  <AssistButton />
                </Suspense>
              }
            />
          </div>
        </div>
        {/* This tab's last page that is not a form, for an entry page's Close and Cancel to go back to. */}
        <Suspense fallback={null}>
          <PageMemory />
        </Suspense>
        {/* How far the bars at the top reach, for an entry page's title to stay under the header bar. */}
        <EntryFrame />
        <main id="content" className="mx-auto max-w-[1440px] px-4 pb-12 pt-5 sm:px-6 lg:px-8 print:p-0">
          <div className="print:hidden">
            <Suspense fallback={null}>
              <DemoBanner />
            </Suspense>
            <Suspense fallback={null}>
              <SubscriptionBanner />
            </Suspense>
          </div>
          <Suspense fallback={null}>
            <SwitchedCompany />
          </Suspense>
          <Suspense fallback={null}>
            <CompanyGuardHost />
          </Suspense>
          <Suspense fallback={null}>
            <PrintedCompany />
          </Suspense>
          {/* Pages read the session and call the API per request (src/lib/data.ts). */}
          <Suspense fallback={<PageLoading />}><DatePrefsBoundary>{children}</DatePrefsBoundary></Suspense>
          <Suspense fallback={null}><SessionEnd /></Suspense>
          <Suspense fallback={null}><IssueReporter /></Suspense>
          <Suspense fallback={null}><MenuSettings /></Suspense>
          <Suspense fallback={null}><Assistant /></Suspense>
        </main>
      </div>
    </div>
  );
}
