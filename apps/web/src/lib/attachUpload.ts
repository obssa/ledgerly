import type { AttachmentKind } from "./api";

/** A file the upload route kept: what the list shows at once, before the page is read again. */
export type Uploaded = { id: string; file_name: string; size_bytes: number };

export type UploadAnswer = { flag: string; file: Uploaded | null };

/**
 * Sends one file to a document from the browser (app/(app)/attachments/upload), telling how far it has gone. The
 * route answers a fixed flag ("added", "large", "type" …: lib/attachFiles ATTACH_FLAGS); a file that never arrived
 * answers "failed". An XMLHttpRequest, because fetch cannot say how much of a file has been sent.
 */
export function uploadAttachment(kind: AttachmentKind, documentId: string, file: File, onProgress?: (fraction: number) => void): Promise<UploadAnswer> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/attachments/upload");
    // Asks for the flag itself; a plain form is answered by opening the document's page with it instead.
    xhr.setRequestHeader("Accept", "application/json");
    xhr.responseType = "json";
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress?.(Math.min(1, e.loaded / e.total));
    };
    xhr.onload = () => {
      const answer = xhr.response as { flag?: unknown; file?: Partial<Uploaded> | null } | null;
      const flag = typeof answer?.flag === "string" ? answer.flag : xhr.status === 413 ? "large" : "failed";
      const f = answer?.file;
      const file_ = f && typeof f.id === "string" && typeof f.file_name === "string" ? { id: f.id, file_name: f.file_name, size_bytes: Number(f.size_bytes) || file.size } : null;
      resolve({ flag, file: flag === "added" ? file_ : null });
    };
    xhr.onerror = () => resolve({ flag: "failed", file: null });
    xhr.onabort = () => resolve({ flag: "failed", file: null });
    const body = new FormData();
    body.append("kind", kind);
    body.append("document_id", documentId);
    body.append("file", file, file.name);
    xhr.send(body);
  });
}
