"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "@/components/Link";
import { FilePicker } from "@/components/document/FilePicker";
import { VoiceRecorder, type Voice } from "@/components/issues/VoiceRecorder";
import { answersFor, type IssueAnswer as Answer, type IssueStatus } from "@/lib/issues";

/** What the screenshot's file control turns away before it is sent; the report's route and the API check again. */
const PICTURE_RULES = { accept: "image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp", maxBytes: 5 * 1024 * 1024 };

/**
 * The reporter's answer on their own report. Fixed: confirm it, or reopen saying what is still wrong (a voice message
 * or a picture may go with it). Declined: close it, or reopen. Not started yet: withdraw it. The API checks again.
 */
export function IssueAnswer({ id, status, page }: { id: string; status: IssueStatus; page: string }) {
  const router = useRouter();
  const answers = answersFor(status);
  const [reopening, setReopening] = useState(false);
  const [body, setBody] = useState("");
  const [voice, setVoice] = useState<Voice | null>(null);
  const [picture, setPicture] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (answers.length === 0) return null;

  const send = async (answer: Answer) => {
    if (answer === "reopened" && body.trim().length < 3) {
      setProblem("Say what is still wrong.");
      return;
    }
    setBusy(true);
    setProblem(null);
    const form = new FormData();
    form.append("status", answer);
    if (answer === "reopened") {
      form.append("body", body.trim());
      if (voice) {
        form.append("voice", voice.blob, `voice.${voice.blob.type.includes("ogg") ? "ogg" : voice.blob.type.includes("mp4") ? "m4a" : "webm"}`);
        form.append("voice_ms", String(Math.round(voice.ms)));
      }
      if (picture) form.append("screenshot", picture, picture.name);
    }
    try {
      const res = await fetch(`/issue-reports/${encodeURIComponent(id)}/answer`, { method: "POST", body: form, redirect: "manual" });
      const answerBody = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setProblem(answerBody?.error ?? "It could not be saved just now: try again.");
        return;
      }
      if (voice) URL.revokeObjectURL(voice.url);
      setReopening(false);
      router.refresh();
    } catch {
      setProblem("It could not be saved: check the connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      {status === "fixed" && <p className="text-[13.5px] leading-relaxed">Support marked this fixed. <Link href={page} className="font-semibold text-brand hover:underline">Open the page</Link> and check it, then tell us.</p>}
      {status === "declined" && <p className="text-[13.5px] leading-relaxed">Support looked at this and will not change it, for the reason in the replies. Close it, or reopen it if you see it differently.</p>}
      {!reopening && (
        <div className="flex flex-wrap gap-2">
          {answers.includes("confirmed") && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send("confirmed")}>Yes, it is fixed</button>}
          {answers.includes("closed") && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send("closed")}>Close the report</button>}
          {answers.includes("reopened") && <button type="button" className="btn" disabled={busy} onClick={() => setReopening(true)}>Still not right</button>}
          {answers.includes("withdrawn") && <button type="button" className="btn" disabled={busy} onClick={() => void send("withdrawn")}>Withdraw the report</button>}
        </div>
      )}
      {reopening && (
        <div className="space-y-3 rounded-xl border border-line p-3">
          <div>
            <label htmlFor="reopen-body" className="field-label">What is still wrong?</label>
            <textarea id="reopen-body" className="field min-h-[72px]" maxLength={2000} required value={body} onChange={(e) => setBody(e.target.value)} />
          </div>
          <div>
            <p className="field-label">Voice message</p>
            <VoiceRecorder voice={voice} onChange={setVoice} />
          </div>
          <div>
            <label htmlFor="reopen-picture" className="field-label">A screenshot</label>
            <FilePicker id="reopen-picture" accept="image/png,image/jpeg,image/webp" rules={PICTURE_RULES} hint="PNG, JPEG or WebP, up to 5 MB." disabled={busy}
              onChange={(files) => setPicture(files[0] ?? null)} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void send("reopened")}>{busy ? "Sending…" : "Reopen the report"}</button>
            <button type="button" className="btn" disabled={busy} onClick={() => setReopening(false)}>Cancel</button>
          </div>
        </div>
      )}
      {problem && <p role="alert" className="rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem}</p>}
    </div>
  );
}
