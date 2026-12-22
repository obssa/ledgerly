"use client";

import { useEffect, useRef } from "react";
import dynamic from "next/dynamic";
import { Icon } from "@/components/app-shell/Icon";
import { closeAssist, useAssist } from "./store";

/** The panel's inside, with everything the assistant knows: fetched from our own site the first time Help is opened. */
const AssistBody = dynamic(() => import("./AssistBody").then((m) => m.AssistBody), {
  ssr: false,
  loading: () => <p role="status" className="px-4 py-6 text-sm text-muted">Opening help…</p>,
});

/**
 * The assistant's panel, docked at the right of the window (the whole window on a phone). It is not a dialog: the
 * page beside it stays usable, so a person can read a step and do it. On a wide screen the page makes room for it
 * (globals.css, html[data-assist-open]); on a narrower one it lies over the page's right edge. Esc closes it while
 * the cursor is in it, and the cursor goes back to the Help button.
 */
export function AssistHost() {
  const { open, loaded } = useAssist();
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    document.documentElement.toggleAttribute("data-assist-open", open);
    return () => document.documentElement.removeAttribute("data-assist-open");
  }, [open]);

  const close = () => {
    closeAssist();
    document.querySelector<HTMLElement>("[data-assist-button]")?.focus();
  };

  if (!loaded) return null;
  return (
    <aside ref={panel} id={open ? "assist-panel" : undefined} aria-label="Help" hidden={!open}
      onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } }}
      className="fixed inset-y-0 right-0 z-[54] flex w-full flex-col border-l border-line bg-surface shadow-[-16px_0_48px_-24px_rgba(12,36,32,0.35)] motion-safe:animate-[fade-in_140ms_ease-out] sm:w-[400px] print:hidden">
      <header className="flex items-center gap-2 border-b border-line-soft px-4 py-3">
        <span className="grid size-8 place-items-center rounded-lg bg-brand-tint text-brand"><Icon name="help" className="size-[18px]" /></span>
        <h2 className="flex-1 text-[15px] font-bold">Help</h2>
        <button type="button" onClick={close} aria-label="Close help" title="Close (Esc)"
          className="grid size-9 place-items-center rounded-lg text-muted hover:bg-canvas hover:text-ink">
          <Icon name="close" className="size-[18px]" />
        </button>
      </header>
      <AssistBody />
    </aside>
  );
}
