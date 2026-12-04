"use client";

import { useActionState, useState } from "react";
import { ActionForm } from "@/components/ActionForm";
import { replaceRecoveryCodes } from "@/app/(auth)/actions";
import { BRAND } from "@/lib/brand";
import { recoveryCodesFile } from "@/lib/recoveryCodes";

/**
 * The recovery codes, shown once: as a list to write down, with Copy and Download (a text file made in the browser,
 * so the codes never travel again). Used right after setting up the app and after asking for new codes.
 */
export function RecoveryCodeList({ codes }: { codes: string[] }) {
  const [copied, setCopied] = useState<"yes" | "no" | null>(null);

  async function copy() {
    try {
      await navigator.clipboard.writeText(codes.join("\n"));
      setCopied("yes");
    } catch {
      setCopied("no");   // no clipboard (an older browser, or not allowed): the list is there to write down
    }
  }

  function download() {
    const url = URL.createObjectURL(new Blob([recoveryCodesFile(codes, BRAND, new Date())], { type: "text/plain;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${BRAND.toLowerCase()}-recovery-codes.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  return (
    <div>
      <ul aria-label="Recovery codes" className="num mt-4 grid max-w-[360px] grid-cols-2 gap-x-8 gap-y-1.5 rounded-xl border border-line bg-[#f7faf8] p-4 text-[15px] font-semibold">
        {codes.map((code) => <li key={code}>{code}</li>)}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" className="btn" onClick={copy}>Copy codes</button>
        <button type="button" className="btn" onClick={download}>Download as a text file</button>
        <span role="status" className="text-[13px] font-semibold text-muted">
          {copied === "yes" ? "Copied." : copied === "no" ? "Copying is not allowed here: write them down or download them." : ""}
        </span>
      </div>
    </div>
  );
}

/**
 * Ten new recovery codes, for someone who used some, lost the list or thinks someone else saw it. Asks for the password
 * and a current code from the app (as the API does); the old codes stop working at once.
 */
export function NewRecoveryCodes() {
  const [state, action, pending] = useActionState(replaceRecoveryCodes, undefined);

  if (state?.recoveryCodes) {
    return (
      <div className="mt-4">
        <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[13px] font-semibold text-good">
          You have ten new recovery codes. Your old ones no longer work.
        </p>
        <p className="mt-3 text-sm text-muted">
          They are shown only now. Each one signs you in once if you lose your phone: print them, download them or keep them
          in a password manager, away from your phone.
        </p>
        <RecoveryCodeList codes={state.recoveryCodes} />
      </div>
    );
  }

  return (
    <details className="mt-4">
      <summary className="cursor-pointer text-sm font-semibold text-primary">Get new recovery codes</summary>
      <p className="mt-2 max-w-[560px] text-[13px] text-muted">
        Used some of your codes, lost the list, or think someone else saw it? Get ten new ones.
      </p>
      <p className="mt-2 max-w-[560px] rounded-lg bg-warn-tint px-3 py-2 text-[13px] font-semibold text-warn">
        Your old recovery codes stop working as soon as the new ones are made, including any you have not used.
      </p>
      <p className="mt-2 max-w-[560px] text-[13px] text-muted">Confirm with your password and a code from the app.</p>
      <div className="max-w-[360px]">
        {/* Nothing here is kept as a draft: a password and a one-time code. */}
        <ActionForm action={action} state={state} pending={pending} draft={false} className="mt-4 grid gap-4">
          {state?.error && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{state.error}</p>}
          <div>
            <label className="field-label" htmlFor="recovery_password">Password</label>
            <input className={`field ${state?.fields?.password ? "!border-bad" : ""}`} id="recovery_password" name="password" type="password"
              autoComplete="current-password" required aria-invalid={Boolean(state?.fields?.password) || undefined} />
          </div>
          <div>
            <label className="field-label" htmlFor="recovery_code">Code from the app</label>
            <input className={`field num ${state?.fields?.code ? "!border-bad" : ""}`} id="recovery_code" name="code" type="text" inputMode="numeric"
              autoComplete="one-time-code" required aria-invalid={Boolean(state?.fields?.code) || undefined} />
          </div>
          <button type="submit" className="btn btn-primary mt-1 justify-center" disabled={pending}>
            {pending ? "Please wait…" : "Get new recovery codes"}
          </button>
        </ActionForm>
      </div>
    </details>
  );
}
