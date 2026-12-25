"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/Link";
import { issueRef } from "@/lib/issues";
import type { Mark } from "@/lib/markup";
import { SKIP_ATTRIBUTE, canvasBlob, captureWindow, listenForErrors, pageFacts, type PageFacts } from "./capture";
import { MarkupEditor, paint } from "./MarkupEditor";
import { VoiceRecorder, type Voice } from "./VoiceRecorder";

const NOTE_KEY = "ledgerly-issue-note";
const skip = { [SKIP_ATTRIBUTE]: "" };

/** How far the button stands above a save bar stuck to the bottom of the window, so it never covers Save. */
function useLift(): number {
  const [lift, setLift] = useState(0);
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let top = window.innerHeight;
        for (const bar of document.querySelectorAll<HTMLElement>("[data-sticky-actions]")) {
          const box = bar.getBoundingClientRect();
          if (box.height > 0 && box.bottom >= window.innerHeight - 2 && box.top < window.innerHeight) top = Math.min(top, box.top);
        }
        setLift(Math.max(0, Math.round(window.innerHeight - top)));
      });
    };
    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const every = window.setInterval(measure, 1500);   // a bar that appears or goes without a scroll
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      window.clearInterval(every);
    };
  }, []);
  return lift;
}

/** The screenshot as a small picture with its marks. */
function Thumbnail({ shot, marks }: { shot: HTMLCanvasElement; marks: Mark[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (canvas.current) paint(canvas.current, shot, marks); }, [shot, marks]);
  return <canvas ref={canvas} role="img" aria-label={`Screenshot of the page${marks.length ? `, with ${marks.length} mark${marks.length === 1 ? "" : "s"}` : ""}`}
    className="block h-auto w-full rounded-lg border border-line" />;
}

type Phase = { kind: "closed" } | { kind: "capturing" } | { kind: "open" } | { kind: "markup" } | { kind: "sending" } | { kind: "sent"; id: string; number: number };

/**
 * Report an issue (API schema 127): a button at the bottom right of every page. Pressed, it takes a picture of the
 * window as it is (the page scrolled to, its open tab), then opens a small panel: mark the picture up, record a voice
 * message, type a note, and send. The page's link goes with it. The reporter follows it under My reports, and
 * confirms it once support has fixed it. Closing the panel keeps what was started; it is cleared once sent.
 */
export function ReportIssue({ awaiting, companyId }: { awaiting: number; /** The note is kept per company: one typed in another is not sent from this one. */ companyId: string }) {
  const noteKey = `${NOTE_KEY}:${companyId}`;
  const dialog = useRef<HTMLDialogElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "closed" });
  const [facts, setFacts] = useState<PageFacts | null>(null);
  const [shot, setShot] = useState<HTMLCanvasElement | null>(null);
  const [marks, setMarks] = useState<Mark[]>([]);
  const [voice, setVoice] = useState<Voice | null>(null);
  const [note, setNote] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [shotFailed, setShotFailed] = useState(false);
  const lift = useLift();

  useEffect(() => {
    listenForErrors();
  }, []);
  useEffect(() => {
    try { if (note) localStorage.setItem(noteKey, note); else localStorage.removeItem(noteKey); } catch { /* blocked */ }
  }, [note, noteKey]);

  const show = useCallback(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  const capture = useCallback(async () => {
    setShotFailed(false);
    const picture = await Promise.race([captureWindow(), new Promise<null>((r) => window.setTimeout(() => r(null), 15_000))]);
    setShot(picture);
    setMarks([]);
    setShotFailed(picture === null);
  }, []);

  /** Pressed: the page as it is now, then the panel. */
  const begin = async () => {
    setProblem(null);
    // Started and not sent: back to it as it was (Retake takes the page as it is now).
    if (phase.kind === "closed" && facts && (shot || voice)) {
      setPhase({ kind: "open" });
      show();
      return;
    }
    setFacts(pageFacts());
    // A note typed before and not sent (the panel closed, the page left) comes back.
    try { localStorage.removeItem(NOTE_KEY); const kept = localStorage.getItem(noteKey); if (kept) setNote((n) => n || kept); } catch { /* blocked: not kept */ }
    if (phase.kind === "sent") {
      setPhase({ kind: "closed" });
    }
    setPhase({ kind: "capturing" });
    await capture();
    setPhase({ kind: "open" });
    show();
  };

  const retake = async () => {
    setPhase({ kind: "capturing" });
    dialog.current?.close();
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    setFacts(pageFacts());
    await capture();
    setPhase({ kind: "open" });
    show();
  };

  const reset = () => {
    if (voice) URL.revokeObjectURL(voice.url);
    setVoice(null);
    setShot(null);
    setMarks([]);
    setNote("");
  };

  const send = async () => {
    if (!facts) return;
    if (!voice && note.trim() === "" && marks.length === 0) {
      setProblem("Say what is wrong: record a voice message, type a note, or mark it on the screenshot.");
      return;
    }
    setProblem(null);
    setPhase({ kind: "sending" });
    const body = new FormData();
    body.append("page_path", facts.path);
    body.append("page_title", facts.title);
    if (facts.tab) body.append("tab_label", facts.tab);
    if (note.trim()) body.append("note", note.trim());
    body.append("context", JSON.stringify(facts.context).slice(0, 7900));
    if (shot) {
      const flat = document.createElement("canvas");
      paint(flat, shot, marks);
      const blob = await canvasBlob(flat);
      if (blob) body.append("screenshot", blob, blob.type === "image/webp" ? "screenshot.webp" : "screenshot.png");
    }
    if (voice) {
      body.append("voice", voice.blob, `voice.${voice.blob.type.includes("ogg") ? "ogg" : voice.blob.type.includes("mp4") ? "m4a" : "webm"}`);
      body.append("voice_ms", String(Math.round(voice.ms)));
    }
    try {
      const res = await fetch("/issue-reports", { method: "POST", body, redirect: "manual" });
      const answer = (await res.json().catch(() => null)) as { id?: string; number?: number; error?: string } | null;
      if (!res.ok || !answer?.id) {
        setProblem(answer?.error ?? "It could not be sent just now: try again in a moment.");
        setPhase({ kind: "open" });
        return;
      }
      reset();
      setPhase({ kind: "sent", id: answer.id, number: answer.number ?? 0 });
    } catch {
      setProblem("It could not be sent: check the connection and try again.");
      setPhase({ kind: "open" });
    }
  };

  const busy = phase.kind === "capturing" || phase.kind === "sending";
  const label = awaiting > 0 ? `Report an issue (${awaiting} of your reports ${awaiting === 1 ? "is" : "are"} fixed: please check)` : "Report an issue";

  return (
    <div {...skip} className="print:hidden">
      <button type="button" onClick={() => void begin()} disabled={busy} aria-label={label} title={label}
        style={{ bottom: `${16 + lift}px` }}
        className={`group fixed right-4 z-[55] flex size-12 items-center justify-center rounded-full bg-brand text-white shadow-[0_10px_28px_rgba(15,118,110,0.35)] transition-[bottom,transform] hover:scale-105 hover:bg-brand-dark disabled:cursor-progress ${phase.kind === "closed" || phase.kind === "sent" || phase.kind === "capturing" ? "" : "invisible"}`}>
        {phase.kind === "capturing"
          ? <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-white/40 border-t-white" />
          : (
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.4A8 8 0 1 1 21 12Z" /><path d="M12 8v4M12 15.5v.01" />
            </svg>
          )}
        {awaiting > 0 && <span aria-hidden="true" className="absolute -right-0.5 -top-0.5 flex size-5 items-center justify-center rounded-full border-2 border-white bg-warn text-[11px] font-bold">{awaiting > 9 ? "9+" : awaiting}</span>}
      </button>
      {phase.kind === "capturing" && <p role="status" className="sr-only">Taking a screenshot of the page…</p>}

      <dialog ref={dialog} aria-labelledby="issue-title" onClose={() => setPhase((p) => (p.kind === "capturing" ? p : { kind: "closed" }))}
        className={`m-0 ml-auto mt-auto max-h-[100dvh] overflow-hidden border border-line bg-surface p-0 text-ink shadow-[0_24px_64px_rgba(12,36,32,0.28)] backdrop:bg-[#0c2420]/25 sm:mb-4 sm:mr-4 sm:rounded-2xl ${phase.kind === "markup" ? "h-[100dvh] w-screen sm:h-[calc(100dvh-32px)] sm:w-[calc(100vw-32px)]" : "w-screen sm:w-[420px]"}`}>
        <div className="flex max-h-[100dvh] flex-col sm:max-h-[calc(100dvh-32px)]">
          <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
            <h2 id="issue-title" className="text-[15px] font-bold">{phase.kind === "markup" ? "Mark up the screenshot" : "Report an issue"}</h2>
            <button type="button" className="rounded-lg p-1.5 text-muted hover:bg-line-soft hover:text-ink" aria-label="Close" onClick={() => dialog.current?.close()}>
              <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
            </button>
          </div>

          {phase.kind === "markup" && shot ? (
            <div className="min-h-0 flex-1 p-4">
              <MarkupEditor shot={shot} marks={marks} onDone={(m) => { setMarks(m); setPhase({ kind: "open" }); }} />
            </div>
          ) : phase.kind === "sent" ? (
            <div className="space-y-3 px-4 py-5">
              <p role="status" className="rounded-lg bg-good-tint px-3 py-2 text-[14px] font-semibold text-good">Sent as {issueRef(phase.number)}. Thank you.</p>
              <p className="text-[13.5px] leading-relaxed text-muted">
                Evenbooks support will look at it. You can follow it under My reports; you get an email when it is fixed, to check it and confirm.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href={`/issues/${phase.id}`} className="btn btn-primary" onClick={() => dialog.current?.close()}>Open the report</Link>
                <button type="button" className="btn" onClick={() => dialog.current?.close()}>Close</button>
              </div>
            </div>
          ) : (
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
              {facts && (
                <div className="rounded-xl bg-canvas px-3 py-2">
                  <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">This page</p>
                  <p className="truncate text-[13.5px] font-semibold">{facts.heading ?? facts.title}{facts.tab ? ` · ${facts.tab}` : ""}</p>
                  <p className="truncate font-mono text-[12px] text-muted" title={facts.path}>{facts.path}</p>
                </div>
              )}

              <section aria-label="Screenshot">
                <p className="field-label">Screenshot</p>
                {shot ? (
                  <>
                    <button type="button" className="block w-full cursor-zoom-in" onClick={() => setPhase({ kind: "markup" })} aria-label="Mark up the screenshot">
                      <Thumbnail shot={shot} marks={marks} />
                    </button>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" className="btn" onClick={() => setPhase({ kind: "markup" })}>{marks.length ? "Change the marks" : "Mark up"}</button>
                      <button type="button" className="btn" onClick={() => void retake()}>Retake</button>
                      <button type="button" className="btn" onClick={() => { setShot(null); setMarks([]); }}>Remove</button>
                    </div>
                  </>
                ) : (
                  <div className="space-y-2">
                    {shotFailed && <p className="text-[12.5px] text-warn">The screenshot could not be taken on this page. You can still record or type what is wrong.</p>}
                    <button type="button" className="btn" onClick={() => void retake()}>Take a screenshot</button>
                  </div>
                )}
              </section>

              <section aria-label="Voice message">
                <p className="field-label">Voice message</p>
                <VoiceRecorder voice={voice} onChange={setVoice} />
              </section>

              <div>
                <label htmlFor="issue-note" className="field-label">Note</label>
                <textarea id="issue-note" className="field min-h-[72px]" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)}
                  placeholder="For example: the Save button is too small on this tab." />
              </div>

              {problem && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem}</p>}
              <p className="text-[12px] leading-relaxed text-muted">The screenshot, your voice message, the note and this page&apos;s link go to the Evenbooks support team.</p>
            </div>
          )}

          {(phase.kind === "open" || phase.kind === "sending") && (
            <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
              <Link href="/issues" className="text-[13px] font-semibold text-brand" onClick={() => dialog.current?.close()}>My reports</Link>
              <button type="button" className="btn btn-primary" disabled={phase.kind === "sending"} onClick={() => void send()}>
                {phase.kind === "sending" ? "Sending…" : "Send report"}
              </button>
            </div>
          )}
        </div>
      </dialog>
    </div>
  );
}
