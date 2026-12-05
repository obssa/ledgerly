"use client";

import { useEffect, useRef, useState } from "react";
import { voiceLength } from "@/lib/issues";
import { recordingType } from "./capture";

export type Voice = { blob: Blob; ms: number; url: string };

const MAX_MS = 180_000;

/**
 * A voice message: Record, speak, Stop (it stops by itself at three minutes), listen back, record again or remove it.
 * The microphone is asked for only when Record is pressed, and let go as soon as the recording stops.
 */
export function VoiceRecorder({ voice, onChange }: { voice: Voice | null; onChange: (voice: Voice | null) => void }) {
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const started = useRef(0);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => {
      window.clearInterval(timer.current);
      if (recorder.current?.state === "recording") recorder.current.stop();
    };
  }, []);

  const start = async () => {
    setProblem(null);
    const type = recordingType();
    if (!type || !navigator.mediaDevices?.getUserMedia) {
      setProblem("This browser cannot record here: type a note instead.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setProblem("The microphone was not allowed. Allow it in the browser's address bar, or type a note instead.");
      return;
    }
    const chunks: Blob[] = [];
    const rec = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 48_000 });
    rec.ondataavailable = (e) => { if (e.data.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      window.clearInterval(timer.current);
      for (const t of stream.getTracks()) t.stop();
      setRecording(false);
      const ms = Math.min(Date.now() - started.current, MAX_MS);
      const blob = new Blob(chunks, { type: type.split(";")[0] });
      if (blob.size === 0 || ms < 500) {
        setProblem("Nothing was recorded: press Record and speak.");
        return;
      }
      if (voice) URL.revokeObjectURL(voice.url);
      onChange({ blob, ms, url: URL.createObjectURL(blob) });
    };
    recorder.current = rec;
    started.current = Date.now();
    setElapsed(0);
    rec.start(1000);
    setRecording(true);
    timer.current = window.setInterval(() => {
      const ms = Date.now() - started.current;
      setElapsed(ms);
      if (ms >= MAX_MS && rec.state === "recording") rec.stop();
    }, 250);
  };

  const stop = () => { if (recorder.current?.state === "recording") recorder.current.stop(); };
  const remove = () => {
    if (voice) URL.revokeObjectURL(voice.url);
    onChange(null);
  };

  return (
    <div>
      {recording ? (
        <div className="flex items-center gap-3 rounded-xl border border-bad/40 bg-bad-tint px-3 py-2">
          <span aria-hidden="true" className="size-2.5 animate-pulse rounded-full bg-bad" />
          <span className="num text-[14px] font-semibold text-bad" aria-live="off">{voiceLength(elapsed)}</span>
          <span className="text-[12.5px] text-muted">of {voiceLength(MAX_MS)}</span>
          <button type="button" className="btn ml-auto" onClick={stop}>Stop</button>
        </div>
      ) : voice ? (
        <div className="flex flex-wrap items-center gap-2">
          <audio controls src={voice.url} className="h-10 min-w-0 flex-1" aria-label="Your voice message" />
          <span className="num text-[12.5px] text-muted">{voiceLength(voice.ms)}</span>
          <button type="button" className="btn" onClick={() => void start()}>Record again</button>
          <button type="button" className="btn" onClick={remove}>Remove</button>
        </div>
      ) : (
        <button type="button" className="btn w-full justify-center" onClick={() => void start()}>
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
          Record a voice message
        </button>
      )}
      {problem && <p role="status" className="mt-1.5 text-[12.5px] font-semibold text-warn">{problem}</p>}
    </div>
  );
}
