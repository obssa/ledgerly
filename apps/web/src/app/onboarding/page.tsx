import { BRAND, TAGLINE } from "@/lib/brand";
import { Suspense, cache } from "react";
import { connection } from "next/server";
import { ledgerly, type User } from "@/lib/api";
import { getSession } from "@/lib/session";
import { OnboardingForm } from "./OnboardingForm";

export const metadata = { title: "Set up your company" };

type StepState = "done" | "current" | "todo";
interface Who { verified: boolean; email: string | null }

/**
 * The setup as it really runs: the account, this one form (the business and its money settings), then Sign-in security,
 * where a new owner sets up an authenticator app (the default rule asks owners and admins for one). Nothing else is a
 * step: what comes after is listed separately (Later) and offered on the overview (Needs attention).
 */
function steps(who: Who | null) {
  const confirmed = who?.verified ?? true;
  return [
    confirmed
      ? { title: "Your account", note: "Email confirmed", state: "done" as StepState }
      : { title: "Confirm your email", note: who?.email ? `Open the link we sent to ${who.email}` : "Open the link we sent you", state: "current" as StepState },
    { title: "Your business", note: "Name, tax ID, currency, calendar, fiscal year, VAT", state: (confirmed ? "current" : "todo") as StepState },
    { title: "Sign-in security", note: "Owners and admins add an authenticator app: about two minutes", state: "todo" as StepState },
  ];
}

/** What people do next, from the overview, once the books are open. Not steps: each is there whenever they are ready. */
const LATER = [
  "Add your bank accounts and opening balances",
  "Invite your team and your accountant",
  "Import customers, suppliers and products",
];

/** Who is setting up, and what they typed before (115): read once per request. */
const account = cache(async (): Promise<{ user: User | null; draft: Record<string, string> }> => {
  await connection();
  const { token } = await getSession();
  if (!token) return { user: null, draft: {} };
  const [user, draft] = await Promise.all([
    ledgerly.me(token).then((r) => r.user, () => null),
    ledgerly.onboardingDraft(token).then((r) => r.draft ?? {}, () => ({})),
  ]);
  return { user, draft };
});

function Steps({ who }: { who: Who | null }) {
  return (
    <>
    <ol aria-label="Setup steps">
      {steps(who).map((s, i) => (
        <li key={s.title} aria-current={s.state === "current" ? "step" : undefined} className="flex items-start gap-3 py-2.5">
          <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[13px] font-extrabold ${
            s.state === "done" ? "bg-mint text-side" : s.state === "current" ? "bg-white text-side" : "border border-[#3a5f55] text-[#a9bdb7]"
          }`}>{s.state === "done" ? "✓" : i + 1}</span>
          <span><b>{s.title}</b><br /><span className="text-[13px] text-side-label">{s.note}</span></span>
        </li>
      ))}
    </ol>
    <h2 className="mt-7 text-[13px] font-bold uppercase tracking-[0.08em] text-side-label">Later, from your overview</h2>
    <ul className="mt-2 grid gap-1.5 text-[13.5px] text-[#a9bdb7]">
      {LATER.map((l) => <li key={l} className="flex gap-2"><span aria-hidden="true">·</span>{l}</li>)}
    </ul>
    </>
  );
}

async function LiveSteps() {
  const { user } = await account();
  return <Steps who={user ? { verified: user.email_verified, email: user.email } : null} />;
}

/**
 * Company setup. Posts to POST /api/v1/companies, which installs the IFRS for SMEs chart, the accounts
 * for the chosen industry and, for a country with its own pack (Ethiopia first), its tax rates, tax rules
 * and e-invoicing connector. Any other country works too: the company picks its currency here and enters
 * its own tax rates afterwards. What is typed is kept until the company is made (115).
 */
/** Reads ?organisation= on the server, so the form is in the HTML; the plain form is the static fallback. */
async function Form({ searchParams }: Pick<PageProps<"/onboarding">, "searchParams">) {
  const { organisation } = await searchParams;
  const { user, draft } = await account();
  const org = typeof organisation === "string" && /^[0-9a-f-]{36}$/i.test(organisation) ? organisation : null;
  return <OnboardingForm organisation={org} draft={org ? {} : draft} email={user?.email ?? null} />;
}

function FormLoading() {
  return (
    <div role="status" aria-live="polite" className="max-w-[760px]">
      <div className="text-[13px] font-bold text-muted">Step 2 of 3</div>
      <h2 className="mb-6 mt-1.5 text-[26px] font-extrabold tracking-tight">Tell us about your business</h2>
      <p className="text-sm text-muted">Loading your details…</p>
      <div aria-hidden="true" className="mt-5 grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-[18px]">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i}>
            <div className="h-3.5 w-28 rounded bg-line-soft" />
            <div className="mt-2 h-11 rounded-xl border border-line bg-surface" />
          </div>
        ))}
      </div>
    </div>
  );
}

export default function OnboardingPage({ searchParams }: PageProps<"/onboarding">) {
  return (
    <div className="flex min-h-screen flex-wrap">
      <aside className="max-w-full flex-[1_1_340px] bg-side px-9 py-8 text-white">
        <div className="text-xl font-extrabold tracking-tight">{BRAND}</div>
        <div className="mt-0.5 text-[13px] font-medium text-[#a9bdb7]">{TAGLINE}</div>
        <h1 className="mt-12 text-[30px] font-extrabold leading-tight tracking-tight">Set up your books in about 10 minutes</h1>
        <p className="mb-7 mt-2.5 text-[15px] leading-relaxed text-[#a9bdb7]">
          One form opens your books. What you type is kept as you go, so you can stop and come back to it.
        </p>
        <Suspense fallback={<Steps who={null} />}>
          <LiveSteps />
        </Suspense>
      </aside>

      <main className="min-w-0 flex-[999_1_560px] px-12 py-10">
        {/* While what was typed before is fetched: a placeholder, never a working form. An empty form here could be
            typed into on a slow connection and was then replaced by the real one, losing the typing; its own autosave
            also wrote the empty form over the kept one (30 Nov 2026). */}
        <Suspense fallback={<FormLoading />}>
          <Form searchParams={searchParams} />
        </Suspense>
      </main>
    </div>
  );
}
