"use client";

import { useEffect, useRef, useState } from "react";
import { keepSessionAlive, signOutTimedOut } from "@/app/(auth)/actions";
import { ACTIVITY_KEY, KEEP_ALIVE_MS, clock, latest, sessionPhase, type SessionPhase } from "@/lib/sessionTimer";

function readEnds(): number | null {
  const m = document.cookie.match(/(?:^|;\s*)ledgerly_ends=(\d+)/);
  return m ? Number(m[1]) : null;
}
function shared(): number | null {
  try { return Number(localStorage.getItem(ACTIVITY_KEY)) || null; } catch { return null; }
}

/**
 * Ends a signed-in session the way QuickBooks does: after an hour without activity (idleMinutes), and 12 hours after
 * signing in however busy, warning five minutes before either. Activity in any tab of the app counts, and while the
 * person is at work the API is told so (keepSessionAlive), so a long form typed without saving never times out.
 * The API enforces both limits on its own (config/security.php, sanctum.expiration); this makes them visible and
 * clean. Unsaved forms stay kept in the browser (FormDrafts) and come back after signing in again.
 */
export function SessionTimer({ idleMinutes }: { idleMinutes: number }) {
  const last = useRef(0);
  const lastSent = useRef(0);
  const ending = useRef(false);
  const [phase, setPhase] = useState<SessionPhase>({ kind: "fine" });

  useEffect(() => {
    // The page opening counts as activity (a page was just asked for, so the API has just been used too).
    last.current = Date.now();
    lastSent.current = last.current;
    let wrote = 0;
    const active = () => {
      const now = Date.now();
      last.current = now;
      if (now - wrote > 15_000) {
        wrote = now;
        try { localStorage.setItem(ACTIVITY_KEY, String(now)); } catch { /* blocked: this tab alone counts */ }
      }
    };
    const kinds = ["pointerdown", "keydown", "wheel", "touchstart", "input"] as const;
    for (const k of kinds) window.addEventListener(k, active, { passive: true, capture: true });

    const tick = async () => {
      const now = Date.now();
      const lastActivity = latest(last.current, shared());
      const p = sessionPhase(now, lastActivity, idleMinutes, readEnds());
      setPhase((old) => (old.kind === p.kind && Math.round(("leftMs" in old ? old.leftMs : 0) / 1000) === Math.round(("leftMs" in p ? p.leftMs : 0) / 1000) ? old : p));
      if ((p.kind === "idle" || p.kind === "ended") && !ending.current) {
        ending.current = true;
        await signOutTimedOut(p.kind);
        return;
      }
      // At work: tell the API, at most every few minutes, so the time counts as active there too.
      if (lastActivity > lastSent.current && now - lastSent.current >= KEEP_ALIVE_MS) {
        lastSent.current = now;
        if (!(await keepSessionAlive()) && !ending.current) {
          ending.current = true;
          await signOutTimedOut("ended"); // ended already on the API (signed out elsewhere, or expired)
        }
      }
    };
    const timer = window.setInterval(() => void tick(), 1000);
    // A laptop waking from sleep: check at once.
    const wake = () => { if (document.visibilityState === "visible") void tick(); };
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      for (const k of kinds) window.removeEventListener(k, active, { capture: true });
    };
  }, [idleMinutes]);

  if (phase.kind !== "warn-idle" && phase.kind !== "warn-end") return null;
  const stay = async () => {
    last.current = Date.now();
    try { localStorage.setItem(ACTIVITY_KEY, String(last.current)); } catch { /* blocked */ }
    lastSent.current = last.current;
    if (!(await keepSessionAlive())) await signOutTimedOut("ended");
    setPhase({ kind: "fine" });
  };
  return (
    <div role="alertdialog" aria-modal="false" aria-labelledby="session-title" aria-describedby="session-text"
      className="fixed bottom-4 right-4 z-[60] w-[min(400px,calc(100vw-32px))] rounded-2xl border border-line bg-surface p-4 text-ink shadow-[0_16px_48px_rgba(12,36,32,0.25)] print:hidden">
      <p id="session-title" className="text-[15px] font-bold">
        {phase.kind === "warn-idle" ? "Are you still there?" : "Your session is ending"}
      </p>
      <p id="session-text" className="mt-1 text-[13.5px] leading-relaxed text-muted">
        {phase.kind === "warn-idle"
          ? <>For your security you will be signed out in <b className="num text-ink">{clock(phase.leftMs)}</b> after an hour without activity.</>
          : <>You signed in 12 hours ago: you will be asked to sign in again in <b className="num text-ink">{clock(phase.leftMs)}</b>.</>}
        {" "}Anything you have typed and not saved is kept and comes back after you sign in.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {phase.kind === "warn-idle" && <button type="button" className="btn btn-primary" onClick={() => void stay()}>Stay signed in</button>}
        <button type="button" className="btn" onClick={() => void signOutTimedOut(phase.kind === "warn-idle" ? "idle" : "ended")}>Sign out now</button>
      </div>
    </div>
  );
}
