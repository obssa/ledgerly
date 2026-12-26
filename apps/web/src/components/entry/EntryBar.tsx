"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import Link from "@/components/Link";
import { cameFrom, closeTarget, useEntryMark, useTrail } from "./entryMode";

/** Where Cancel goes: the page above this one, the list from /bills/new and the bill from /bills/12/edit. */
export function cancelTarget(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  parts.pop();
  return `/${parts.join("/")}`;
}

/** Whether a key press is Ctrl+Enter (Cmd+Enter on a Mac), which presses an entry page's main button. */
export const isSaveKey = (e: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey">): boolean =>
  e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;

/**
 * The save bar of an entry page (EntryPage), fixed to the foot of the window across its width: Cancel and what the
 * form adds up to on the left, the buttons on the right with the main one last (marked data-entry-main), the same
 * order on every page. Cancel, like Close at the top right of the header bar (EntryShell), goes back to the page the
 * form was opened from, or else to the page above; what was typed stays as a kept draft. Ctrl+Enter presses the main
 * button. data-sticky-actions keeps the Report an issue button above it, and the tours find it by it.
 * Put it inside the form, so its buttons submit it. A page with a save bar is an entry page, and fills the window
 * under the header bar: it marks <html> while it is on the screen (entryMode), and carries data-entry-page for the
 * first paint, before the app runs.
 */
export function EntryBar({ info, children, cancel }: {
  /** The total, or how saving is going. */
  info?: ReactNode;
  /** The buttons; the main one last, with data-entry-main. */
  children: ReactNode;
  /** Where Cancel goes when the form was not opened from another page, instead of the page above; false for none. */
  cancel?: string | false;
}) {
  const pathname = usePathname();
  const bar = useRef<HTMLDivElement>(null);
  // Back to the page the form was opened from (this tab's trail, EntryShell's PageMemory), else as the form says.
  const back = closeTarget({ from: cameFrom(useTrail(), pathname), cancel, pathname, above: cancelTarget });
  useEntryMark(true, back);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (!isSaveKey(e) || e.defaultPrevented) return;
      // Not while a pop-up window is open over the page: its own buttons are what Enter means there.
      if (document.querySelector("dialog[open]")) return;
      const main = bar.current?.querySelector<HTMLButtonElement>("button[data-entry-main]");
      if (!main || main.disabled) return;
      e.preventDefault();
      main.click();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);
  return (
    <div ref={bar} data-sticky-actions="" data-entry-bar="" data-entry-page=""
      className="entry-bar fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 shadow-[0_-8px_20px_-14px_rgba(12,36,32,0.35)] backdrop-blur print:hidden">
      <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
          {back !== false && <Link href={back} className="btn">Cancel</Link>}
          {info && <div className="min-w-0 text-sm">{info}</div>}
        </div>
        <div className="flex flex-wrap items-center gap-2">{children}</div>
      </div>
    </div>
  );
}
