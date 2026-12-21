"use client";

import { useEffect } from "react";
import { Icon } from "@/components/app-shell/Icon";
import { closeAssist, offerAssist, openAssist, typingIn, useAssist } from "./store";

/**
 * Help, in the top bar: opens the assistant's panel on the page in front of the person, and closes it again. The `?`
 * key does the same from anywhere outside a field. Drawn only where the server offers the assistant (AssistButton in
 * app-shell/ShellParts), which is also what tells the search box it may answer questions.
 */
export function HelpButton() {
  const { open } = useAssist();

  useEffect(() => {
    offerAssist(true);
    return () => offerAssist(false);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "?" || e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target) || document.querySelector("dialog[open]")) return;
      e.preventDefault();
      if (document.getElementById("assist-panel")) closeAssist(); else openAssist();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <button type="button" data-assist-button="" onClick={() => (open ? closeAssist() : openAssist())}
      aria-expanded={open} aria-controls={open ? "assist-panel" : undefined} aria-keyshortcuts="?" title="Help on this page (?)"
      className={`flex h-10 items-center gap-1.5 rounded-full border px-2.5 text-[13px] font-semibold shadow-[0_1px_2px_rgba(14,26,23,0.04)] sm:px-3 ${open ? "border-brand bg-brand-tint text-brand-dark" : "border-line bg-surface text-ink hover:border-[#c5cec9]"}`}>
      <Icon name="help" className="size-4 text-brand" />
      <span className="hidden sm:inline">Help</span>
    </button>
  );
}
