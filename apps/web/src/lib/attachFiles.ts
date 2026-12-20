/*
 * Files kept with a document (SECURITY.md S7, 063): what may be attached, said before a file is sent, and what the
 * upload route answered, in words. The API decides a file's type by its content and checks everything again; these
 * rules only spare a person a wait for a file that will be refused.
 */

export const ATTACH_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export const ATTACH_ACCEPT = ATTACH_TYPES.join(",");
export const ATTACH_MAX_BYTES = 10 * 1024 * 1024;
export const ATTACH_MAX_FILES = 20;
export const ATTACH_HINT = "PDF, PNG, JPEG or WebP, up to 10 MB each.";

const ATTACH_ENDINGS = /\.(pdf|png|jpe?g|webp)$/i;

/** "340 KB", "1.2 MB", "10 MB": a file's size as people read it. */
export function fileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 KB";
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export type FileRules = {
  /** The types taken, as a file input's `accept` (MIME types and ".csv"-style endings, separated by commas). */
  accept?: string;
  /** The most bytes one file may have. */
  maxBytes?: number;
};

/** Whether a file is one of the kinds an `accept` list names. A browser that gives no type is judged by the ending. */
export function accepted(file: { name: string; type: string }, accept: string | undefined): boolean {
  const wanted = (accept ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (wanted.length === 0) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return wanted.some((w) => {
    if (w.startsWith(".")) return name.endsWith(w);
    if (w.endsWith("/*")) return type.startsWith(w.slice(0, -1));
    return type === w;
  });
}

/** Why a chosen file will not be taken, before it is sent; null when it may go. */
export function fileProblem(file: { name: string; type: string; size: number }, rules: FileRules = {}): string | null {
  const max = rules.maxBytes ?? ATTACH_MAX_BYTES;
  if (file.size === 0) return "This file is empty.";
  if (file.size > max) return `Too large: ${fileSize(max)} at most.`;
  if (rules.accept !== undefined) return accepted(file, rules.accept) ? null : "Not a kind of file that is taken here.";
  // Attachments: a PDF or a picture. Some browsers give a scan no type, so the ending decides then.
  const known = (ATTACH_TYPES as readonly string[]).includes(file.type.toLowerCase());
  if (known || (file.type === "" && ATTACH_ENDINGS.test(file.name))) return null;
  return "Not a PDF, PNG, JPEG or WebP file.";
}

/**
 * The upload route's flag for a file that is not worth sending, because it would be refused: "none" for an empty one,
 * "large", "type". Null when it may go.
 */
export function problemFlag(file: { name: string; type: string; size: number }): string | null {
  if (file.size === 0) return "none";
  if (file.size > ATTACH_MAX_BYTES) return "large";
  return fileProblem(file) ? "type" : null;
}

/** How many more files a document takes, with those already kept and those waiting to go. */
export function roomLeft(kept: number, waiting: number): number {
  return Math.max(0, ATTACH_MAX_FILES - kept - waiting);
}

/** What happened to a file sent, by the fixed flag the upload route answers with. */
export const ATTACH_FLAGS: Record<string, { tone: "good" | "bad"; text: string }> = {
  added: { tone: "good", text: "Attached." },
  none: { tone: "bad", text: "Choose the file to attach." },
  type: { tone: "bad", text: "Attach a PDF, PNG, JPEG or WebP file (a scan or a photo of the receipt)." },
  script: { tone: "bad", text: "That PDF carries scripts or embedded files and was not kept: print it to PDF again, or attach a photo." },
  large: { tone: "bad", text: "A file of 10 MB at most." },
  full: { tone: "bad", text: "A document keeps at most 20 attachments: remove one first." },
  busy: { tone: "bad", text: "Many files were attached in the last hour: try again later." },
  demo: { tone: "bad", text: "Not available in the demo: files are not stored for the shared demo accounts." },
  forbidden: { tone: "bad", text: "Your role cannot attach files here." },
  failed: { tone: "bad", text: "The file did not arrive: check your connection and try again." },
};

/** The words for a flag; an unknown one reads as a file that did not arrive. */
export function flagText(flag: string): string {
  return (ATTACH_FLAGS[flag] ?? ATTACH_FLAGS.failed).text;
}

/** The first flag that is not "added": what to tell the person when several files went and one was refused. */
export function firstRefusal(flags: readonly string[]): string | null {
  return flags.find((f) => f !== "added") ?? null;
}

/** An address with the upload's flag added, keeping what it already carries ("?posted=0"). */
export function withAttachmentFlag(href: string, flag: string | null): string {
  if (!flag) return href;
  const [path, query = ""] = href.split("?");
  const q = new URLSearchParams(query);
  q.set("attachment", flag);
  return `${path}?${q.toString()}`;
}
