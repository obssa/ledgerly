import { Suspense } from "react";
import { connection } from "next/server";
import Link from "@/components/Link";
import { supportEmail, supportMailto } from "@/lib/support";

export const metadata = { title: "Help" };

/**
 * Help: the guide, who in the company can help, and the support address when this deployment set one (SUPPORT_EMAIL on
 * the web server, src/lib/support.ts). Open without signing in, and outside the app's frame, so it works for someone
 * who cannot sign in and from an error page whose frame failed. `?ref=` carries an error page's reference into the email.
 */
export default function HelpPage({ searchParams }: PageProps<"/help">) {
  return (
    <>
      <h1 className="text-[24px] font-extrabold tracking-tight">Help</h1>
      <p className="mt-1.5 text-sm text-muted">Most answers are in the user guide: every screen, step by step.</p>
      <ul className="mt-4 grid gap-1.5 text-sm font-semibold">
        <li><Link href="/guide" className="text-brand hover:underline">Read the user guide</Link></li>
        <li><Link href="/guide/help/faq" className="text-brand hover:underline">Frequently asked questions</Link></li>
        <li><Link href="/guide/help/troubleshooting" className="text-brand hover:underline">What a message means and what to do</Link></li>
      </ul>

      <h2 className="mt-6 text-[17px] font-bold">Questions about your company&apos;s books</h2>
      <p className="mt-1.5 text-sm text-muted">
        Your role, a closed period, who approves what: ask your company&apos;s owner or admin. They manage the team under
        Settings, Team.
      </p>

      <h2 className="mt-6 text-[17px] font-bold">Cannot sign in?</h2>
      <p className="mt-1.5 text-sm text-muted">
        Forgot your password? Use <b>Forgot your password?</b> on the sign-in page. Lost your phone? Type one of your recovery
        codes where the sign-in asks for the code from your app.
      </p>

      <Suspense fallback={null}>
        <Support searchParams={searchParams} />
      </Suspense>

      <p className="mt-6 text-center text-sm text-muted">
        <Link href="/" className="font-bold text-brand">Back to Evenbooks</Link>
      </p>
    </>
  );
}

/** Read per request: one built image serves deployments with and without a support address. */
async function Support({ searchParams }: Pick<PageProps<"/help">, "searchParams">) {
  await connection();
  const address = supportEmail();
  if (!address) return null;
  const { ref } = await searchParams;
  const reference = typeof ref === "string" && /^[A-Za-z0-9-]{1,64}$/.test(ref) ? ref : undefined;
  return (
    <section aria-label="Contact support" className="mt-6 rounded-xl border border-line bg-[#f7faf8] p-4">
      <h2 className="text-[17px] font-bold">Contact support</h2>
      <p className="mt-1.5 text-sm text-muted">
        Email <a href={supportMailto(address, reference)} className="font-semibold text-brand hover:underline">{address}</a>.
        Say which page you were on, what you clicked and the exact message{reference ? <>, with the reference <span className="num font-semibold text-ink">{reference}</span></> : ", with any reference the screen shows"}.
      </p>
      <a href={supportMailto(address, reference)} className="btn btn-primary mt-3">Email support</a>
      <p className="mt-3 text-[13px] font-semibold text-muted">Never send anyone your password or authenticator codes. Support never asks for them.</p>
    </section>
  );
}
