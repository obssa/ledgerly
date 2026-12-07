"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon } from "@/components/app-shell/Icon";
import { INSTALL_STEPS, installWay, type InstallWay } from "@/lib/install";

/**
 * Install Evenbooks as an app, from the top bar, the menu under your name and the sign-in page. Where the browser has
 * its own install window (Chrome, Edge, Samsung Internet), the button opens it: the root layout's first script keeps
 * that window's event, which can come before this code loads. Everywhere else, and when that browser has stopped
 * offering it (it was dismissed, or the app is already installed), the button shows the steps for this browser. So
 * the button is always there, except inside the installed app itself.
 */

type InstallPrompt = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };
declare global {
  interface Window { __ebInstall?: InstallPrompt | null; __ebInstalled?: boolean }
}

/** Sent by the root layout's script when the browser offers or completes an install, and here when the button is hidden. */
const CHANGE = "eb-install-change";
const HIDE_KEY = "evenbooks-install-button-hidden";
const APP_MODES = ["(display-mode: standalone)", "(display-mode: window-controls-overlay)", "(display-mode: fullscreen)"];

function subscribe(changed: () => void) {
  const lists = APP_MODES.map((m) => window.matchMedia(m));
  window.addEventListener(CHANGE, changed);
  window.addEventListener("storage", changed);
  lists.forEach((l) => l.addEventListener("change", changed));
  return () => {
    window.removeEventListener(CHANGE, changed);
    window.removeEventListener("storage", changed);
    lists.forEach((l) => l.removeEventListener("change", changed));
  };
}

/** "app": running as the installed app, or just installed from this tab. Otherwise whether the button was hidden. */
function snapshot(): "app" | "shown" | "hidden" {
  const inApp = APP_MODES.some((m) => window.matchMedia(m).matches) || (navigator as { standalone?: boolean }).standalone === true;
  if (inApp || window.__ebInstalled) return "app";
  try {
    return window.localStorage.getItem(HIDE_KEY) === "1" ? "hidden" : "shown";
  } catch {
    return "shown";
  }
}

function useInstallState(): "server" | "app" | "shown" | "hidden" {
  return useSyncExternalStore(subscribe, snapshot, () => "server");
}

/** The browser's own install window when it offers one; false when it does not, so the steps are shown instead. */
async function browserInstall(): Promise<boolean> {
  const offer = window.__ebInstall;
  if (!offer) return false;
  window.__ebInstall = null;   // one window per offer: the browser sends a new one if it may ask again
  try {
    await offer.prompt();
    await offer.userChoice;
    return true;
  } catch {
    return false;
  } finally {
    window.dispatchEvent(new Event(CHANGE));
  }
}

function useInstall() {
  const [open, setOpen] = useState(false);
  const start = () => { void browserInstall().then((shown) => { if (!shown) setOpen(true); }); };
  return { open, start, close: () => setOpen(false) };
}

/** In the top bar: "Install app", or only its icon on a phone. Can be hidden from its window; the menu keeps it. */
export function InstallButton() {
  const state = useInstallState();
  const { open, start, close } = useInstall();
  if (state !== "shown" && !open) return null;
  return (
    <>
      <button type="button" onClick={start} aria-label="Install the Evenbooks app"
        className="flex h-10 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 text-[13px] font-semibold text-ink shadow-[0_1px_2px_rgba(14,26,23,0.04)] hover:border-[#c5cec9] sm:px-3">
        <Icon name="install" className="size-4 text-brand" />
        <span className="hidden sm:inline">Install app</span>
      </button>
      {open && <InstallDialog onClose={close} fromBar />}
    </>
  );
}

/** In the menu under your name: always there, unless this is the installed app. */
export function InstallMenuItem() {
  const state = useInstallState();
  const { open, start, close } = useInstall();
  if (state === "server" || (state === "app" && !open)) return null;
  return (
    <>
      <button type="button" onClick={start} className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm font-semibold text-ink hover:bg-canvas">
        Install the app
      </button>
      {open && <InstallDialog onClose={close} />}
    </>
  );
}

/** On the sign-in page, so a person can install before signing in. */
export function InstallLink() {
  const state = useInstallState();
  const { open, start, close } = useInstall();
  if (state === "server" || (state === "app" && !open)) return null;
  return (
    <p className="mt-3 text-center text-sm">
      <button type="button" onClick={start} className="inline-flex items-center gap-1.5 font-bold text-brand hover:underline">
        <Icon name="install" className="size-4" /> Install Evenbooks on this phone or computer
      </button>
      {open && <InstallDialog onClose={close} />}
    </p>
  );
}

const OTHER_ORDER: InstallWay[] = ["android", "ios", "desktop", "mac-safari", "firefox-desktop", "in-app"];

function Steps({ way }: { way: InstallWay }) {
  const help = INSTALL_STEPS[way];
  return (
    <>
      <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px]">
        {help.steps.map((s) => <li key={s}>{s}</li>)}
      </ol>
      {help.note && <p className="mt-2 text-[13px] text-muted">{help.note}</p>}
    </>
  );
}

function InstallDialog({ onClose, fromBar = false }: { onClose: () => void; fromBar?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);
  const way = installWay(navigator.userAgent, navigator.maxTouchPoints);
  const hide = () => {
    try { window.localStorage.setItem(HIDE_KEY, "1"); } catch { /* private browsing: it stays */ }
    window.dispatchEvent(new Event(CHANGE));
    dialog.current?.close();
  };
  return createPortal(
    <dialog ref={dialog} aria-labelledby={heading} onClose={(e) => { if (e.target === e.currentTarget) onClose(); }}
      className="m-auto max-h-[calc(100dvh-32px)] w-[min(520px,calc(100vw-32px))] overflow-hidden rounded-2xl border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[#0c2420]/40 backdrop:backdrop-blur-[2px]">
      <div className="flex max-h-[calc(100dvh-32px)] flex-col">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id={heading} className="text-[17px] font-bold">Install Evenbooks</h2>
            <p className="mt-0.5 text-[13px] text-muted">
              Open Evenbooks from your home screen, Start menu or Dock, in its own window like any other app. Your books
              stay online: nothing is stored on the device.
            </p>
          </div>
          <button type="button" className="rounded-md px-2 text-xl leading-none text-muted hover:text-ink" aria-label="Close" onClick={() => dialog.current?.close()}>×</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <h3 className="text-[15px] font-bold">{INSTALL_STEPS[way].title}</h3>
          <Steps way={way} />
          <details className="mt-4 rounded-xl border border-line-soft px-3 py-2">
            <summary className="cursor-pointer text-[13px] font-semibold text-brand">Another phone or computer</summary>
            {OTHER_ORDER.filter((w) => w !== way).map((w) => (
              <section key={w} className="mt-3">
                <h4 className="text-[13.5px] font-bold">{INSTALL_STEPS[w].title}</h4>
                <Steps way={w} />
              </section>
            ))}
          </details>
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line bg-canvas px-5 py-3">
          {fromBar && (
            <button type="button" className="text-[13px] font-semibold text-muted hover:text-ink" onClick={hide}>
              Hide this button (Install stays in the menu under your name)
            </button>
          )}
          <span className="ml-auto" />
          <button type="button" className="btn btn-primary" onClick={() => dialog.current?.close()}>Done</button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
