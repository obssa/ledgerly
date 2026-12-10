import Link from "@/components/Link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { ApiError } from "@/lib/api";
import { staffApi, staffToken } from "@/lib/staff";
import { ResetAuthenticatorForm } from "../StaffForms";

export const metadata = { title: "Reset a lost authenticator" };

/**
 * A lost authenticator (145, SECURITY.md S8d): someone who lost their phone and has no recovery code left writes to
 * support; staff check who they are, then reset the authenticator here. The person sets the app up again at sign-in.
 */
export default function StaffAuthenticatorPage() {
  return <Suspense fallback={null}><Reset /></Suspense>;
}

async function Reset() {
  const token = await staffToken();
  if (!token) redirect("/staff/sign-in");
  try {
    await staffApi.me(token);
  } catch (error) {
    if (error instanceof ApiError && (error.status === 401 || error.status === 404)) redirect("/staff/sign-in");
    throw error;
  }

  return (
    <>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-[22px] font-extrabold tracking-tight">Reset a lost authenticator</h1>
        <span className="flex gap-3 text-[13px] font-semibold"><Link href="/staff" className="text-brand">Customers</Link><Link href="/staff/issues" className="text-brand">Issue reports</Link></span>
      </div>
      <div className="mb-4 grid gap-2 text-[13.5px]">
        <p>For someone who lost the phone with their authenticator app and has no recovery code left. Before you reset:</p>
        <ul className="list-disc pl-5">
          <li>Ask whether they still have a recovery code: one signs them in without a reset.</li>
          <li>Check who they are in a way that does not rely on the email that asked, such as calling back on a number already on record. Never ask for a password or a code.</li>
        </ul>
      </div>
      <ResetAuthenticatorForm />
    </>
  );
}
