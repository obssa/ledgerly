"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { companyInitials, markSwitching, takeSwitched } from "@/lib/companySwitch";

type Tone = "bar" | "side";

/** Where a switch is sent (app/company/switch/route.ts): a plain post, so the new company opens on a fresh page. */
const SWITCH = "/company/switch";

/**
 * True from the moment a switch is sent until the new page replaces this one. Cleared when the page comes back from
 * the browser's back-forward cache, so a page returned to with Back is not left covered.
 */
function useSwitching(id: string): [boolean, (event: FormEvent<HTMLFormElement>) => void] {
  const [pending, setPending] = useState(false);
  useEffect(() => {
    const back = (event: PageTransitionEvent) => { if (event.persisted) setPending(false); };
    window.addEventListener("pageshow", back);
    return () => window.removeEventListener("pageshow", back);
  }, []);
  return [pending, (event) => {
    if (pending) {
      event.preventDefault();
      return;
    }
    markSwitching(window.sessionStorage, id);
    setPending(true);
  }];
}

/**
 * One company in the switcher. A click is answered at once: the row shows it is working and the page is covered
 * with "Opening …" until the new company's books are on it, so a switch never looks like nothing happened.
 */
export function SwitchCompanyRow({ id, name, tone, readOnly = false }: { id: string; name: string; tone: Tone; readOnly?: boolean }) {
  const [pending, onSubmit] = useSwitching(id);
  return (
    <form action={SWITCH} method="post" data-switch-company="" onSubmit={onSubmit}>
      <input type="hidden" name="company_id" value={id} />
      <Row name={name} tone={tone} readOnly={readOnly} pending={pending} />
    </form>
  );
}

function Row({ name, tone, readOnly, pending }: { name: string; tone: Tone; readOnly: boolean; pending: boolean }) {
  const bar = tone === "bar";
  return (
    <>
      <button
        type="submit"
        disabled={pending}
        aria-busy={pending}
        title={`Switch to ${name}`}
        className={`group/row flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm transition-colors duration-100 focus-visible:outline-2 focus-visible:outline-offset-1 active:scale-[0.99] disabled:cursor-progress ${
          bar
            ? "hover:bg-brand-tint focus-visible:outline-brand"
            : "hover:bg-side focus-visible:outline-mint"
        } ${pending ? (bar ? "bg-brand-tint" : "bg-side") : ""}`}
      >
        <span
          aria-hidden="true"
          className={`grid size-7 shrink-0 place-items-center rounded-md text-[11px] font-extrabold ${
            readOnly
              ? bar ? "bg-canvas text-faint" : "bg-[#17382f] text-[#a9bdb7]"
              : bar ? "bg-side text-mint" : "bg-[#1d4a40] text-mint"
          }`}
        >
          {companyInitials(name)}
        </span>
        <span className="min-w-0 flex-1">
          <span className={`block truncate font-semibold ${readOnly ? (bar ? "text-muted" : "text-[#a9bdb7]") : ""}`}>{name}</span>
          {(pending || readOnly) && (
            <span className={`block text-[11.5px] ${bar ? "text-muted" : "text-[#a9bdb7]"}`}>{pending ? "Opening…" : "Read-only"}</span>
          )}
        </span>
        {pending
          ? <Spinner className={bar ? "border-brand/25 border-t-brand" : "border-white/25 border-t-mint"} />
          : (
            <span
              aria-hidden="true"
              className={`shrink-0 text-[13px] opacity-0 transition-opacity duration-100 group-hover/row:opacity-100 group-focus-visible/row:opacity-100 ${bar ? "text-brand" : "text-mint"}`}
            >
              →
            </span>
          )}
      </button>
      {pending && <Opening name={name} />}
    </>
  );
}

/**
 * Your companies: opens another company at a page of its own (one of its notices, or its overview). The same switch
 * as the switcher's, so the page is covered with "Opening …" and the new company is said once it is on the page.
 */
export function OpenInCompany({ id, name, next = "/", className, title, children }: {
  id: string; name: string; next?: string; className: string; title?: string; children: ReactNode;
}) {
  const [pending, onSubmit] = useSwitching(id);
  return (
    <form action={SWITCH} method="post" data-switch-company="" className="inline" onSubmit={onSubmit}>
      <input type="hidden" name="company_id" value={id} />
      <input type="hidden" name="next" value={next} />
      <OpenButton name={name} className={className} title={title} pending={pending}>{children}</OpenButton>
    </form>
  );
}

function OpenButton({ name, className, title, pending, children }: { name: string; className: string; title?: string; pending: boolean; children: ReactNode }) {
  return (
    <>
      <button type="submit" disabled={pending} aria-busy={pending} title={title} className={`${className} cursor-pointer disabled:cursor-progress`}>{children}</button>
      {pending && <Opening name={name} />}
    </>
  );
}

function Spinner({ className }: { className: string }) {
  return <span aria-hidden="true" className={`size-4 shrink-0 animate-spin rounded-full border-2 ${className}`} />;
}

/** Over the whole page while the switch is in flight: the old company's figures are not left looking current. */
function Opening({ name }: { name: string }) {
  return createPortal(
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-0 z-[70] grid cursor-progress place-items-center bg-canvas/75 backdrop-blur-[2px] motion-safe:animate-[fade-in_120ms_ease-out] print:hidden"
    >
      <div className="flex max-w-[min(88vw,420px)] items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 shadow-[0_16px_48px_rgba(12,36,32,0.18)]">
        <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-lg bg-side text-[12px] font-extrabold text-mint">{companyInitials(name)}</span>
        <span className="min-w-0">
          <span className="block text-[11.5px] font-semibold text-muted">Switching company</span>
          <span className="block truncate text-[14px] font-bold text-ink">Opening {name}…</span>
        </span>
        <Spinner className="border-brand/25 border-t-brand" />
      </div>
    </div>,
    document.body,
  );
}

const SHOWN_MS = 4500;

/**
 * Says once, after a switch, which company is now open, and closes the switcher (a <details>, which would otherwise
 * stay open over the new company's page). Rendered once by the layout: the switcher itself is on the page twice.
 */
export function SwitchedNotice({ companyId, companyName }: { companyId: string; companyName: string }) {
  const [shown, setShown] = useState<string | null>(null);

  useEffect(() => {
    if (!companyId || !takeSwitched(window.sessionStorage, companyId)) return;
    for (const form of document.querySelectorAll("form[data-switch-company]")) {
      for (let d = form.closest("details"); d; d = d.parentElement?.closest("details") ?? null) d.open = false;
    }
    // Shown on the next frame, once the new page has painted, so the notice is seen arriving.
    const frame = window.requestAnimationFrame(() => setShown(companyName));
    const timer = window.setTimeout(() => setShown(null), SHOWN_MS);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [companyId, companyName]);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-3 z-[65] flex justify-center px-3 print:hidden">
      {shown && (
        <div className="pointer-events-auto flex max-w-[min(92vw,460px)] items-center gap-3 rounded-2xl border border-line bg-surface py-2 pl-2.5 pr-2 shadow-[0_16px_48px_rgba(12,36,32,0.18)] motion-safe:animate-[pop-in_180ms_ease-out]">
          <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-brand text-white">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>
          </span>
          <span className="min-w-0">
            <span className="block text-[11.5px] font-semibold text-muted">Company switched</span>
            <span className="block truncate text-[14px] font-bold text-ink">Now working in {shown}</span>
          </span>
          <button
            type="button"
            onClick={() => setShown(null)}
            aria-label="Dismiss"
            className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink"
          >
            <span aria-hidden="true">×</span>
          </button>
        </div>
      )}
    </div>
  );
}
