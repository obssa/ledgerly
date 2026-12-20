"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition, type DragEvent } from "react";
import type { Attachment, AttachmentKind } from "@/lib/api";
import { ATTACH_ACCEPT, ATTACH_FLAGS, ATTACH_HINT, fileProblem, fileSize, flagText, roomLeft } from "@/lib/attachFiles";
import { uploadAttachment } from "@/lib/attachUpload";
import { removeAttachment } from "@/app/(app)/attachments/actions";
import { CHIP_BUTTON, CrossIcon, FileChip, UploadIcon, dropZoneClass, isPicture } from "./FileParts";

type Kept = Pick<Attachment, "id" | "file_name" | "size_bytes"> & { added_by?: string };
type Going = { key: string; name: string; size: number; picture: boolean; progress: number | null; problem: string | null };

let seq = 0;

/**
 * The files kept with a document (SECURITY.md S7, 063), and adding more: drop them on the frame or choose them, several
 * at once. Each file goes at once and shows how far it has gone; one that is refused (too large, not a PDF or a
 * picture, a twenty-first file) says why in red and can be dismissed. Each file kept is a link that opens it, with
 * its size and who added it, and Remove for whoever may.
 *
 * `refresh` (the document's own page): the page is read again after a change, so its history and counts follow. On a
 * form it is left off: the form's own fields must not be disturbed while it is being filled in.
 */
export function AttachFiles({ kind, documentId, files, canAdd, flag, refresh = true, inputId = "attach-files" }: {
  kind: AttachmentKind;
  documentId: string;
  files: Kept[];
  /** This member may add and remove files here. */
  canAdd: boolean;
  /** What happened to a file sent before this page opened (the upload route's fixed flag). */
  flag?: string;
  refresh?: boolean;
  inputId?: string;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [kept, setKept] = useState<Kept[]>(files);
  const [from, setFrom] = useState(files);
  const [going, setGoing] = useState<Going[]>([]);
  const [over, setOver] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [, startTransition] = useTransition();
  const busy = useRef(false);
  const waiting = useRef<{ key: string; file: File }[]>([]);

  // The page was read again: its list is the truth.
  if (files !== from) {
    setFrom(files);
    setKept(files);
  }

  const patch = (key: string, change: Partial<Going>) => setGoing((all) => all.map((g) => (g.key === key ? { ...g, ...change } : g)));

  const run = async () => {
    if (busy.current) return;
    busy.current = true;
    let added = false;
    // One at a time, in the order chosen: the list keeps that order, and a slow line is not shared between them.
    for (let next = waiting.current.shift(); next; next = waiting.current.shift()) {
      const { key, file } = next;
      patch(key, { progress: 0 });
      const answer = await uploadAttachment(kind, documentId, file, (fraction) => patch(key, { progress: fraction }));
      if (answer.flag === "added") {
        added = true;
        setGoing((all) => all.filter((g) => g.key !== key));
        const made = answer.file;
        if (made) setKept((all) => (all.some((k) => k.id === made.id) ? all : [...all, made]));
      } else {
        patch(key, { progress: null, problem: flagText(answer.flag) });
      }
    }
    busy.current = false;
    if (added && refresh) router.refresh();
  };

  const add = (chosen: File[]) => {
    if (chosen.length === 0) return;
    setProblem(null);
    const active = going.filter((g) => !g.problem).length;
    let room = roomLeft(kept.length, active);
    const rows: Going[] = [];
    for (const file of chosen) {
      const key = `f${++seq}`;
      const wrong = fileProblem(file) ?? (room <= 0 ? ATTACH_FLAGS.full.text : null);
      rows.push({ key, name: file.name, size: file.size, picture: isPicture(file), progress: null, problem: wrong });
      if (!wrong) {
        room--;
        waiting.current.push({ key, file });
      }
    }
    setGoing((all) => [...all, ...rows]);
    void run();
  };

  const drop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    add(Array.from(e.dataTransfer.files));
  };

  const remove = (id: string) => {
    setRemoving(id);
    setProblem(null);
    startTransition(async () => {
      const form = new FormData();
      form.set("id", id);
      if (!refresh) form.set("quiet", "1");
      const answer = await removeAttachment(undefined, form);
      setRemoving(null);
      if (answer.error) setProblem(answer.error);
      else setKept((all) => all.filter((k) => k.id !== id));
    });
  };

  // A file still on its way when the page is left would be lost without a word: the browser asks first.
  const sending = going.some((g) => g.progress !== null);
  useEffect(() => {
    if (!sending) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [sending]);

  const notice = flag ? ATTACH_FLAGS[flag] : undefined;

  return (
    <div>
      {notice && (
        <p role={notice.tone === "good" ? "status" : "alert"} className={`mb-2.5 rounded-lg px-3 py-2 text-[13px] font-semibold ${notice.tone === "good" ? "bg-good-tint text-good" : "bg-bad-tint text-bad"}`}>{notice.text}</p>
      )}
      {problem && <p role="alert" className="mb-2.5 rounded-lg bg-bad-tint px-3 py-2 text-[13px] font-semibold text-bad">{problem}</p>}
      {kept.length === 0 && going.length === 0
        ? <p className="text-sm text-muted">No files yet.{canAdd ? " Keep a scan, a receipt or a signed copy with it." : ""}</p>
        : (
          <ul className="grid gap-1.5" aria-label="Files">
            {kept.map((a) => (
              <FileChip key={a.id} name={a.file_name} size={`${fileSize(a.size_bytes)}${a.added_by ? ` · ${a.added_by}` : ""}`} picture={isPicture({ name: a.file_name })}
                href={`/attachments/${encodeURIComponent(a.id)}`}
                action={canAdd ? (
                  <button type="button" className={`${CHIP_BUTTON} hover:!bg-bad-tint hover:!text-bad`} aria-label={`Remove ${a.file_name}`} disabled={removing !== null} onClick={() => remove(a.id)}>
                    <CrossIcon />
                  </button>
                ) : undefined} />
            ))}
            {going.map((g) => (
              <FileChip key={g.key} name={g.name} size={fileSize(g.size)} picture={g.picture} problem={g.problem} progress={g.problem ? null : g.progress ?? 0}
                action={g.problem ? (
                  <button type="button" className={CHIP_BUTTON} aria-label={`Dismiss ${g.name}`} onClick={() => setGoing((all) => all.filter((x) => x.key !== g.key))}><CrossIcon /></button>
                ) : undefined} />
            ))}
          </ul>
        )}
      {canAdd && (
        <div className={`mt-3 ${dropZoneClass(over)}`}
          onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
          onDrop={drop}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <button type="button" className="btn" onClick={() => input.current?.click()}><UploadIcon /> Choose files</button>
            <span className="text-[13px] text-muted">or drop them here</span>
          </div>
          <p id={`${inputId}-hint`} className="mt-1.5 text-[13px] text-muted">{ATTACH_HINT}</p>
          {/* No name: these go to the upload route as they are chosen, never with the form they may sit in. */}
          <input ref={input} id={inputId} type="file" multiple accept={ATTACH_ACCEPT} tabIndex={-1} className="sr-only" aria-label="Choose files to attach" aria-describedby={`${inputId}-hint`}
            onChange={(e) => { add(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = ""; }} />
        </div>
      )}
      {/* Said to a screen reader as each file arrives or is refused. */}
      <p role="status" aria-live="polite" className="sr-only">
        {going.some((g) => g.progress !== null) ? "Sending files…" : going.some((g) => g.problem) ? "Some files were not attached." : ""}
      </p>
    </div>
  );
}
