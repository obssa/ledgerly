"use client";

import { useEffect, useState } from "react";
import { DOCUMENT_NOTICE, type DocumentNoticeDetail } from "./signals";

/** How long "Sent to …" stays before it goes on its own. A refusal stays until it is dismissed. */
const SHOWN_MS = 7000;

/**
 * What was just done on a document's page, said once over the page: "Sent to selam@example.com.", "Voided.". The
 * pop-up the action was in has closed by then, and the page under it already shows the result; this says it in words,
 * and to a screen reader. A refusal that has no form of its own to show in (a button in the page's header) is said
 * here too, in red, and stays until dismissed. Placed as "Now working in …" is (components/app-shell/SwitchCompany).
 */
export function DocumentNotice() {
  const [notice, setNotice] = useState<(DocumentNoticeDetail & { at: number }) | null>(null);

  useEffect(() => {
    const onNotice = (e: Event) => {
      const detail = (e as CustomEvent<DocumentNoticeDetail>).detail;
      if (detail?.text) setNotice({ ...detail, at: Date.now() });
    };
    window.addEventListener(DOCUMENT_NOTICE, onNotice);
    return () => window.removeEventListener(DOCUMENT_NOTICE, onNotice);
  }, []);

  useEffect(() => {
    if (!notice || notice.tone === "bad") return;
    const timer = window.setTimeout(() => setNotice((now) => (now === notice ? null : now)), SHOWN_MS);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const card = notice && (
    <div className="pointer-events-auto flex max-w-[min(92vw,520px)] items-center gap-3 rounded-2xl border border-line bg-surface py-2 pl-2.5 pr-2 shadow-[0_16px_48px_rgba(12,36,32,0.18)] motion-safe:animate-[pop-in_180ms_ease-out]">
      <span aria-hidden="true" className={`grid size-8 shrink-0 place-items-center rounded-lg text-white ${notice.tone === "bad" ? "bg-bad" : "bg-brand"}`}>
        {notice.tone === "bad"
          ? <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M8 4v5M8 11.8v.2" /></svg>
          : <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5l3 3 6-7" /></svg>}
      </span>
      <span className={`min-w-0 text-[14px] font-semibold ${notice.tone === "bad" ? "text-bad" : "text-ink"}`}>{notice.text}</span>
      <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss"
        className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted hover:bg-canvas hover:text-ink">
        <span aria-hidden="true">×</span>
      </button>
    </div>
  );

  // Both regions are on the page from the start, empty: a screen reader announces what arrives in one it already knows.
  return (
    <div className="pointer-events-none fixed inset-x-0 top-3 z-[65] flex justify-center px-3 print:hidden">
      <div role="status" aria-live="polite">{notice?.tone === "good" ? card : null}</div>
      <div role="alert">{notice?.tone === "bad" ? card : null}</div>
    </div>
  );
}
