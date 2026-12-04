import { Card, PageTitle, Pill } from "@/components/ui";
import { getDeviceSessions, getMfaRequired, getSecurityStatus } from "@/lib/data";
import { sessionTime } from "@/lib/sessions";
import { changePassword, disableAuthenticator, endDeviceSession, signOutEverywhere } from "@/app/(auth)/actions";
import { AuthForm } from "@/app/(auth)/AuthForm";
import { AuthenticatorSetup } from "./AuthenticatorSetup";
import { NewRecoveryCodes } from "./RecoveryCodes";

export const metadata = { title: "Sign-in security" };

/**
 * The second factor (SECURITY.md S2). Owners and admins are sent here until they have set up an authenticator
 * app (src/lib/data.ts); anyone else can turn it on for themselves. A new owner lands here straight after creating
 * their company (the default rule asks owners and admins for one), so the page says why, what to do and how long it
 * takes. The shared demo accounts change none of this (the API refuses them): the page says so instead of offering it.
 */
export default async function SecurityPage({ searchParams }: PageProps<"/security">) {
  const turnedOff = (await searchParams).authenticator === "off";
  const [{ mfaEnabled, demo, requiredBy }, sessions, waiting] = await Promise.all([getSecurityStatus(), getDeviceSessions(), getMfaRequired()]);

  return (
    <>
      <PageTitle title="Sign-in security" />
      {waiting && !mfaEnabled && (
        <div role="status" className="mb-4 max-w-[820px] rounded-lg bg-warn-tint px-3 py-2.5 text-[13.5px] text-warn">
          <p className="font-semibold">
            {/* One line: the journey test (e2e/new-owner.mjs) looks for this sentence. */}
            One more step: {requiredBy.length > 0 ? requiredBy.join(", ") : "your company"} requires an authenticator app for your account.
            {" "}Until it is set up, the company&apos;s books stay closed to you.
          </p>
          <p className="mt-1.5">
            <b>Why:</b>{" "}
            {waiting === "everyone"
              ? "the company asks everyone who works in it to sign in with a code from their phone as well as their password."
              : "the company asks its owners and admins, who can change everything, to sign in with a code from their phone as well as their password. Every new company starts with this rule."}
            {" "}A guessed or stolen password alone then cannot open the books.
          </p>
          <p className="mt-1.5"><b>What to do</b> (about two minutes):</p>
          <ol className="mt-1 list-decimal pl-5">
            <li>Put a free authenticator app on your phone, such as Google Authenticator, Microsoft Authenticator or Authy.</li>
            <li>Click <b>Set up authenticator app</b> below and scan the code with the app.</li>
            <li>Type the six-digit code the app shows, then save your ten recovery codes.</li>
          </ol>
          <p className="mt-1.5">
            Your password stays the same. An owner or admin can change who needs one under Settings, Team.
          </p>
        </div>
      )}
      {turnedOff && !mfaEnabled && !waiting && (
        <p role="status" className="mb-4 max-w-[820px] rounded-lg bg-good-tint px-3 py-2.5 text-[13.5px] font-semibold text-good">
          Your authenticator app is off. Signing in now asks only for your password. You can turn it on again below at any time.
        </p>
      )}
      <Card className="max-w-[820px]" label="Authenticator app">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[19px] font-bold">Authenticator app</h2>
          <Pill tone={mfaEnabled ? "good" : requiredBy.length > 0 ? "warn" : "neutral"}>{mfaEnabled ? "On" : "Off"}</Pill>
        </div>
        <p className="mb-5 mt-1.5 max-w-[640px] text-sm text-muted">
          A password can be guessed or stolen. With an authenticator app, signing in also needs a code from your
          phone. {requiredBy.length > 0
            ? `Required for you by ${requiredBy.join(", ")}.`
            : "Your company leaves it to you: turn it on or off whenever you like."}
        </p>
        {demo ? (
          <p className="text-sm text-muted">Not available in the demo: the demo accounts are shared by every visitor.</p>
        ) : mfaEnabled ? (
          <>
            <p className="text-sm">Signing in asks for a code from your authenticator app, or one of your recovery codes.</p>
            <NewRecoveryCodes />
            {requiredBy.length > 0 ? (
              <p className="mt-2 text-[13px] text-muted">It stays on while your company requires it. An owner or admin can change that under Settings, Team.</p>
            ) : (
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-semibold text-primary">Turn it off</summary>
                <p className="mt-2 max-w-[520px] text-[13px] text-muted">
                  Signing in will ask only for your password. Confirm with your password and a code from the app.
                </p>
                <div className="max-w-[360px]">
                  <AuthForm
                    action={disableAuthenticator}
                    submit="Turn off"
                    fields={[
                      { name: "password", label: "Password", type: "password", autoComplete: "current-password" },
                      { name: "code", label: "Code from the app", type: "text", autoComplete: "one-time-code" },
                    ]}
                  />
                </div>
              </details>
            )}
          </>
        ) : (
          <AuthenticatorSetup />
        )}
      </Card>

      {demo && (
        <Card className="mt-4 max-w-[820px]" label="Your account">
          <h2 className="text-[19px] font-bold">Password and sessions</h2>
          <p className="mt-1.5 text-sm text-muted">
            In the demo, the password, the authenticator app and the signed-in devices belong to every visitor, so they cannot
            be changed. With your own account you set them here.
          </p>
        </Card>
      )}

      {!demo && (
        <div className="mt-4 flex max-w-[820px] flex-wrap gap-4">
          <Card className="min-w-0 flex-[1_1_340px]" label="Password">
            <h2 className="text-[19px] font-bold">Password</h2>
            <p className="mt-1.5 text-sm text-muted">Changing it signs you out on every other device.</p>
            <AuthForm
              action={changePassword}
              submit="Change password"
              fields={[
                { name: "current_password", label: "Current password", type: "password", autoComplete: "current-password" },
                { name: "password", label: "New password", type: "password", autoComplete: "new-password", hint: "At least 10 characters." },
              ]}
            />
          </Card>
          <Card className="min-w-0 flex-[1_1_300px]" label="Sessions">
            <h2 className="text-[19px] font-bold">Sessions</h2>
            <p className="mt-1.5 text-sm text-muted">
              Lost a phone or used a shared computer? Sign out everywhere, this device included, and sign in again.
            </p>
            <form action={signOutEverywhere} data-signout="">
              <button type="submit" className="btn mt-4">Sign out everywhere</button>
            </form>
          </Card>
        </div>
      )}

      {sessions && (
        <Card className="mt-4 max-w-[820px]" label="Signed-in devices">
          <h2 className="text-[19px] font-bold">Signed-in devices</h2>
          <p className="mt-1.5 text-sm text-muted">
            Where you are signed in now. Don&apos;t recognise one? Sign it out, then change your password.
          </p>
          <div className="mt-4 overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Device</th>
                  <th scope="col">Address</th>
                  <th scope="col">Signed in</th>
                  <th scope="col">Last active</th>
                  <th scope="col"><span className="sr-only">Sign out</span></th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {s.device}
                      {s.current && <span className="ml-2"><Pill tone="good">This device</Pill></span>}
                    </td>
                    <td className="num">{s.address ?? ""}</td>
                    <td className="num whitespace-nowrap">{sessionTime(s.signed_in_at)}</td>
                    <td className="num whitespace-nowrap">{sessionTime(s.last_active_at)}</td>
                    <td className="text-right">
                      {!s.current && (
                        <form action={endDeviceSession}>
                          <input type="hidden" name="id" value={s.id} />
                          <button type="submit" className="btn !py-1 text-[13px]">Sign out</button>
                        </form>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </>
  );
}
