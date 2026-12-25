"use client";

import { useEffect, useRef, useState } from "react";
import { companyInitials, markSwitching } from "@/lib/companySwitch";
import { CHANGED, COMPANY_HEADER, leftBehind, NOW_HEADER, OPEN_KEY, readOpen, toThisSite, writeOpen, type OpenCompany } from "@/lib/companyGuard";

/** The company this tab shows, for the requests it makes (one per page: a fresh page loads a fresh guard). */
let shown: string | null = null;
let pauseTab: ((now: OpenCompany) => void) | null = null;
let patched = false;

/**
 * Every request this tab makes to this site says which company it shows (lib/companyGuard). The framework's page
 * loads and form saves go through window.fetch, so they carry it too. A request refused because the browser is now in
 * another company pauses the tab and never settles, so nothing behind the warning goes on as if it had been saved.
 */
function markRequests(): void {
  if (patched || typeof window.fetch !== "function") return;
  patched = true;
  const send = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!shown || !toThisSite(input, window.location.origin)) return send(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    headers.set(COMPANY_HEADER, shown);
    const response = await send(input, { ...init, headers });
    const now = response.headers.get(NOW_HEADER);
    if (leftBehind(shown, now)) {
      pauseTab?.({ id: now ?? "", name: nameOf(now) });
      if (response.status === 409 && (await response.clone().json().catch(() => null))?.type === CHANGED) return new Promise<Response>(() => undefined);
    }
    return response;
  };
}

function stored(): OpenCompany | null {
  try {
    return readOpen(window.localStorage.getItem(OPEN_KEY));
  } catch {
    return null;
  }
}

/** The name of the company the browser is in now, as the page that opened it wrote it. */
function nameOf(id: string | null): string {
  const open = stored();
  return open && open.id === id ? open.name : "another company";
}

/**
 * One company open in a browser at a time. Says to the other tabs which company this page opened, and pauses this tab
 * when the browser moves to another company: a switch in another tab, or the installed app. The paused tab can carry
 * on in the browser's company or switch the whole browser back.
 */
export function CompanyGuard({ id, name }: { id: string; name: string }) {
  const [paused, setPaused] = useState<OpenCompany | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    shown = id;
    pauseTab = (now) => setPaused((was) => was ?? now);
    markRequests();
    try {
      window.localStorage.setItem(OPEN_KEY, writeOpen({ id, name }));
    } catch {
      // Storage blocked (a private window): the requests still carry the company, so a left-behind tab is still stopped.
    }
    const check = () => {
      const open = stored();
      if (open && open.id !== id) setPaused((was) => was ?? open);
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === OPEN_KEY) check();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      if (shown === id) shown = null;
      pauseTab = null;
    };
  }, [id, name]);

  useEffect(() => {
    const d = dialog.current;
    if (paused && d && !d.open) d.showModal();
  }, [paused]);

  if (!paused) return null;
  const now = paused.name;
  return (
    <dialog
      ref={dialog}
      role="alertdialog"
      aria-labelledby="company-paused-title"
      aria-describedby="company-paused-text"
      data-company-paused=""
      onCancel={(e) => e.preventDefault()}
      className="m-auto w-[min(92vw,480px)] rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[rgba(12,36,32,0.45)] backdrop:backdrop-blur-[2px] print:hidden"
    >
      <div className="p-6">
        <div className="flex items-center gap-3">
          <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-warn-tint text-warn">
            <svg viewBox="0 0 20 20" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="5" y="4" width="3" height="12" rx="1" /><rect x="12" y="4" width="3" height="12" rx="1" /></svg>
          </span>
          <h2 id="company-paused-title" className="text-[18px] font-bold">This tab is paused</h2>
        </div>
        <div id="company-paused-text" className="mt-4 space-y-3 text-[14px] leading-relaxed">
          <p>
            This browser is now working in <b>{now}</b>. Only one company can be open in a browser at a time, so this tab,
            which still shows <b>{name}</b>, is paused.
          </p>
          <p className="text-muted">What you typed here is kept in {name}&rsquo;s unfinished forms, for when you go back to it.</p>
        </div>
        <div className="mt-6 grid gap-2">
          {/* A fresh page in the browser's company, never a move inside this one: nothing of this tab's is carried into it. */}
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="flex items-center gap-3 rounded-xl bg-brand px-4 py-3 text-[14px] font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
          >
            <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md bg-white/15 text-[11px] font-extrabold">{companyInitials(now)}</span>
            Continue in {now}
          </a>
          <form action="/company/switch" method="post" data-switch-company="" onSubmit={() => markSwitching(window.sessionStorage, id)}>
            <input type="hidden" name="company_id" value={id} />
            <input type="hidden" name="next" value={typeof window === "undefined" ? "/" : `${window.location.pathname}${window.location.search}`} />
            <button
              type="submit"
              className="flex w-full cursor-pointer items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3 text-left text-[14px] font-semibold hover:bg-canvas focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
            >
              <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-md bg-side text-[11px] font-extrabold text-mint">{companyInitials(name)}</span>
              Switch the browser back to {name}
            </button>
          </form>
        </div>
        <p className="mt-5 text-[12.5px] text-muted">To work in two companies at once, use a second browser or a private window.</p>
      </div>
    </dialog>
  );
}
