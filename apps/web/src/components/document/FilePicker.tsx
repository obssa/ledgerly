"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { fileProblem, fileSize, type FileRules } from "@/lib/attachFiles";
import { CHIP_BUTTON, CrossIcon, FileChip, UploadIcon, dropZoneClass, isPicture } from "./FileParts";

const sameFile = (a: File, b: File) => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/** Puts files into a file input, as choosing them would. False where the browser cannot (very old ones). */
function setFiles(input: HTMLInputElement, files: File[]): boolean {
  try {
    const data = new DataTransfer();
    for (const f of files) data.items.add(f);
    input.files = data.files;
    return true;
  } catch {
    return false;
  }
}

/**
 * Choosing a file, or several, for a form: a frame to drop files on, a clear "Choose file" button, and each file
 * chosen as a chip with its size and a way to take it out again. A file that will not be taken (too large, the wrong
 * kind) says so in red at once and is left out of what the form sends, so nobody waits for a refusal.
 *
 * Under it is an ordinary file input with the form's own `name`, so the form sends the files exactly as it always
 * did; this only replaces the browser's grey button. With `multiple`, choosing again adds to what is chosen. A form
 * that clears itself after saving clears this too (components/ActionForm clearTyped tells the input).
 */
export function FilePicker({ id, name, accept, multiple = false, rules, problemOf, hint, describedBy, onChange, disabled = false }: {
  /** The input's id: a <label htmlFor> beside this names the control, and a click on it opens the chooser. */
  id: string;
  name?: string;
  accept?: string;
  multiple?: boolean;
  /** What is refused before it is sent. Left out: an attachment's rules (a PDF or a picture, 10 MB). */
  rules?: FileRules;
  /** The form's own check in place of `rules`: why this file will not be taken, or null when it may go. */
  problemOf?: (file: File) => string | null;
  /** Under the button: the kinds and size taken. */
  hint?: ReactNode;
  describedBy?: string;
  /** The files that will go, after each change (a refused one is not among them), for a form that sends them itself. */
  onChange?: (files: File[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setChosen] = useState<File[]>([]);
  const [over, setOver] = useState(false);
  const hintId = `${id}-hint`;
  const wrong = (f: File) => (problemOf ? problemOf(f) : fileProblem(f, rules));

  const put = (next: File[]) => {
    const el = input.current;
    if (!el) return;
    const kept = multiple ? next : next.slice(0, 1);
    // A refused file stays in the list, in red, and is taken out of what the form sends. Where the list cannot be
    // written back, the input keeps what the browser itself put there, and the server answers for it.
    const going = kept.filter((f) => wrong(f) === null);
    const written = setFiles(el, going);
    const held = Array.from(el.files ?? []);
    setChosen(written ? kept : held);
    onChange?.(written ? going : held);
  };

  const add = (more: File[]) => {
    if (more.length === 0) return;
    put(multiple ? [...files, ...more.filter((f) => !files.some((g) => sameFile(f, g)))] : more);
  };

  const drop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (!disabled) add(Array.from(e.dataTransfer.files));
  };

  return (
    <div>
      <div className={dropZoneClass(over, disabled)}
        onDragOver={(e) => { if (!disabled && e.dataTransfer.types.includes("Files")) { e.preventDefault(); setOver(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={drop}>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <button type="button" className="btn" disabled={disabled} onClick={() => input.current?.click()}>
            <UploadIcon /> {multiple ? "Choose files" : files.length > 0 ? "Choose another file" : "Choose file"}
          </button>
          <span className="text-[13px] text-muted">or drop {multiple ? "them" : "it"} here</span>
        </div>
        {hint && <p id={hintId} className="mt-1.5 text-[13px] text-muted">{hint}</p>}
        {/* The real control: named for the form, reached through the button above and through its label. */}
        <input ref={input} id={id} name={name} type="file" accept={accept} multiple={multiple} disabled={disabled} tabIndex={-1} className="sr-only"
          aria-describedby={[hint ? hintId : "", describedBy ?? ""].filter(Boolean).join(" ") || undefined}
          onChange={(e) => {
            const chosen = Array.from(e.currentTarget.files ?? []);
            // Emptied from outside (the form cleared itself after a save): nothing is chosen any more.
            if (chosen.length === 0) { setChosen([]); onChange?.([]); return; }
            // Choosing again adds to several files (the browser itself would drop the ones before); one file is replaced.
            put(multiple ? [...files, ...chosen.filter((f) => !files.some((g) => sameFile(f, g)))] : chosen);
          }} />
      </div>
      {files.length > 0 && (
        <ul className="mt-2 grid gap-1.5" aria-label={multiple ? "Files chosen" : "File chosen"}>
          {files.map((f) => (
            <FileChip key={`${f.name}-${f.size}-${f.lastModified}`} name={f.name} size={fileSize(f.size)} picture={isPicture(f)} problem={wrong(f)}
              action={<button type="button" className={CHIP_BUTTON} aria-label={`Remove ${f.name}`} disabled={disabled} onClick={() => put(files.filter((g) => g !== f))}><CrossIcon /></button>} />
          ))}
        </ul>
      )}
    </div>
  );
}
