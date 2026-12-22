"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { countOnDevice } from "@/app/(app)/assist/actions";
import type { Day } from "@/lib/assist/when";
import { chooseOnDevice, onDeviceChoice, onDeviceStatus, startOnDevice, type OnDeviceModel } from "@/lib/assist/onDevice";
import { answerFrom, pieceOf, reword, simpler, SYSTEM, type Answered, type Reworded } from "@/lib/assist/reword";
import type { Section } from "@/lib/assist/sections";
import { useAssist } from "./store";

/*
 * The AI built into the browser, in the panel (the assistant, step 13). Offered once, where the deployment allows it
 * and the browser has it, and used only after the person says yes; the answer is kept for this browser. Everything the
 * model gives is checked (lib/assist/reword.ts) and shown as its own, beside the guide it came from. Without it, the
 * panel works exactly as before: nothing else depends on it.
 */

type Phase =
  | { kind: "unknown" }
  /** This browser has no model, or the deployment does not offer it. */
  | { kind: "none" }
  /** Not asked yet, or said yes in a browser that still has to fetch the model (which needs a click). */
  | { kind: "offer"; again: boolean }
  | { kind: "fetching"; share: number | null }
  | { kind: "ready" }
  | { kind: "off" }
  | { kind: "failed" };

let phase: Phase = { kind: "unknown" };
let model: OnDeviceModel | null = null;
let checking = false;
const listeners = new Set<() => void>();
const set = (next: Phase) => {
  phase = next;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

async function look(): Promise<void> {
  if (checking || phase.kind !== "unknown") return;
  checking = true;
  const status = await onDeviceStatus();
  const choice = onDeviceChoice();
  checking = false;
  if (status === "unavailable") return set({ kind: "none" });
  if (choice === "no") return set({ kind: "off" });
  if (choice === "yes" && status === "available") {
    model = await startOnDevice(SYSTEM);
    return set(model ? { kind: "ready" } : { kind: "failed" });
  }
  set({ kind: "offer", again: choice === "yes" });
}

/** From the person's click: Chrome fetches its model then, if it has to. */
async function turnOn(): Promise<void> {
  chooseOnDevice("yes");
  set({ kind: "fetching", share: null });
  model = await startOnDevice(SYSTEM, (share) => set({ kind: "fetching", share }));
  if (!model) return set({ kind: "failed" });
  set({ kind: "ready" });
  void countOnDevice();
}

function turnOff(): void {
  chooseOnDevice("no");
  model?.destroy();
  model = null;
  set({ kind: "off" });
}

/** Where the AI in the browser stands, looked up the first time the panel asks (nothing leaves the computer). */
export function useOnDevice(): { phase: Phase; model: OnDeviceModel | null } {
  const { onDevice } = useAssist();
  const now = useSyncExternalStore(subscribe, () => phase, () => phase);
  useEffect(() => {
    if (onDevice) void look();
  }, [onDevice]);
  return onDevice ? { phase: now, model: now.kind === "ready" ? model : null } : { phase: { kind: "none" }, model: null };
}

/** The offer, once: what it is, that nothing leaves the computer, and Yes or Not now. */
export function OnDeviceOffer() {
  const { phase: p } = useOnDevice();
  if (p.kind === "fetching") {
    return (
      <div role="status" className="mt-4 rounded-lg border border-line bg-canvas px-3 py-2.5 text-[13px]">
        Setting up the AI in this browser{p.share !== null ? `: ${Math.round(p.share * 100)}%` : "…"} Chrome fetches it once; you can keep working.
      </div>
    );
  }
  if (p.kind === "failed") {
    return <p role="status" className="mt-4 text-[12.5px] text-muted">The AI in this browser could not be started. The assistant works as before without it.</p>;
  }
  if (p.kind !== "offer") return null;
  return (
    <section aria-labelledby="on-device-offer" className="mt-4 rounded-lg border border-line bg-brand-tint/40 p-3 text-[13px] leading-relaxed">
      <h4 id="on-device-offer" className="text-[14px] font-bold">{p.again ? "Finish setting up the AI in this browser" : "Use the AI built into this browser?"}</h4>
      <p className="mt-1">
        It understands looser wording and writes short answers from the guide. It runs on this computer: nothing you type
        leaves it, and it never works out a figure or saves anything.
      </p>
      <p className="mt-1 text-[12px] text-muted">The first time, Chrome fetches it once (a few gigabytes). You can turn it off at any time.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className="btn btn-primary min-h-8 px-3 text-[13px]" onClick={() => void turnOn()}>{p.again ? "Finish setting up" : "Turn it on"}</button>
        <button type="button" className="btn min-h-8 px-3 text-[13px]" onClick={turnOff}>Not now</button>
      </div>
    </section>
  );
}

/** At the foot of the panel: whether it is on, and the way to change that. */
export function OnDeviceSwitch() {
  const { phase: p } = useOnDevice();
  if (p.kind === "ready") {
    return (
      <p className="mt-3 text-[12.5px] text-muted">
        The AI in this browser is on. <button type="button" className="font-semibold text-brand hover:underline" onClick={turnOff}>Turn it off</button>
      </p>
    );
  }
  if (p.kind === "off") {
    return (
      <p className="mt-3 text-[12.5px] text-muted">
        <button type="button" className="font-semibold text-brand hover:underline" onClick={() => set({ kind: "offer", again: false })}>Use the AI built into this browser</button>
      </p>
    );
  }
  return null;
}

/** What the model made of a question the app's own reader did not understand; null until there is something to show. */
export function useReworded(question: string, day: Day | null, wanted: boolean): Reworded | null {
  const { model: m } = useOnDevice();
  const [got, setGot] = useState<{ question: string; reworded: Reworded | null } | null>(null);
  useEffect(() => {
    if (!m || !day || !wanted) return;
    const stop = new AbortController();
    reword(m, question, day, stop.signal).then((reworded) => {
      if (!stop.signal.aborted) setGot({ question, reworded });
    });
    return () => stop.abort();
  }, [m, day, wanted, question]);
  return got?.question === question ? got.reworded : null;
}

/** "In short": the model's answer from the guide's best pieces, beside them, said to be its own. */
export function OnDeviceAnswer({ question, sections }: { question: string; sections: Section[] }) {
  const { model: m } = useOnDevice();
  const ids = sections.map((s) => s.id).join(" ");
  const [got, setGot] = useState<{ key: string; answered: Answered | null } | null>(null);
  const key = `${question}\n${ids}`;
  useEffect(() => {
    if (!m || !ids) return;
    const stop = new AbortController();
    answerFrom(m, question, sections.map(pieceOf), stop.signal).then((answered) => {
      if (!stop.signal.aborted) setGot({ key, answered });
    });
    return () => stop.abort();
    // The sections are named by their ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m, key]);
  if (!m || sections.length === 0) return null;
  const now = got?.key === key ? got.answered : undefined;
  if (now === undefined) return <p role="status" className="mt-3 text-[12.5px] text-muted">The AI in this browser is writing a short answer…</p>;
  if (now === null) return null;
  if (!now.found) return <p role="status" className="mt-3 text-[12.5px] text-muted">The AI in this browser found no answer to this in the guide.</p>;
  return (
    <section aria-labelledby="on-device-answer" className="mt-3 rounded-lg border border-line bg-brand-tint/40 p-3 text-[13.5px] leading-relaxed">
      <h4 id="on-device-answer" className="text-[12px] font-bold uppercase tracking-[0.08em] text-muted">In short</h4>
      <p className="mt-1 whitespace-pre-line">{now.text}</p>
      <p className="mt-1.5 text-[12px] text-muted">Written by the AI in this browser from the guide below. Check it there before you rely on it.</p>
    </section>
  );
}

/** Say it more simply: one piece of the guide in plainer words, on the person's click. */
export function SaySimpler({ section }: { section: Section }) {
  const { model: m } = useOnDevice();
  const [said, setSaid] = useState<{ id: string; text: string | null | "asking" } | null>(null);
  if (!m) return null;
  const now = said?.id === section.id ? said.text : undefined;
  return (
    <div className="mt-3">
      {now === undefined && (
        <button type="button" className="btn min-h-8 px-3 text-[13px]" onClick={() => {
          setSaid({ id: section.id, text: "asking" });
          simpler(m, pieceOf(section)).then((text) => setSaid({ id: section.id, text }));
        }}>Say it more simply</button>
      )}
      {now === "asking" && <p role="status" className="text-[12.5px] text-muted">Putting it more simply…</p>}
      {now === null && <p role="status" className="text-[12.5px] text-muted">The AI in this browser could not put this more simply. The guide&rsquo;s own words are below.</p>}
      {typeof now === "string" && now !== "asking" && (
        <section aria-label="More simply" className="rounded-lg border border-line bg-brand-tint/40 p-3 text-[13.5px] leading-relaxed">
          <p className="whitespace-pre-line">{now}</p>
          <p className="mt-1.5 text-[12px] text-muted">Written by the AI in this browser from the text below, which is what counts.</p>
        </section>
      )}
    </div>
  );
}
