/*
 * A draft that was saved but could not be posted. Every entry form saves first and posts second, so a rule of the
 * books that refuses the posting (a closed period, the approval limit) leaves the draft, and its
 * page says why. The reason goes to that page in a short-lived HttpOnly cookie (lib/session keepRefusal), never as
 * text in the address, and only for the document it was about.
 */

type Failure = { status?: unknown; body?: unknown };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The longest reason kept: one line of the page. */
const LONGEST = 300;

function failure(error: unknown): Failure | null {
  return typeof error === "object" && error !== null && "status" in error ? (error as Failure) : null;
}

/** One line, as a person reads it: no line breaks or control characters, cut to the longest kept. */
function line(text: string): string {
  const flat = text.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return flat.length > LONGEST ? `${flat.slice(0, LONGEST - 1).trimEnd()}…` : flat;
}

/**
 * Why the API refused to post, in its own words (a rule of the books, or a field it checks when posting); for a role
 * that may not post, our words. "" when it gave nothing a person can act on (the server or the line failed).
 */
export function refusalReason(error: unknown): string {
  const failed = failure(error);
  if (!failed) return "";
  if (failed.status === 403) return "Your role cannot post this.";
  if (failed.status !== 422 && failed.status !== 409) return "";
  if (failed.status === 409) return "Someone else changed it just now. Open it again, then post it.";
  const message = (failed.body as { message?: unknown } | null | undefined)?.message;
  if (typeof message !== "string") return "";
  // It follows "Saved as a draft, not posted." as a sentence of its own, and some of the API's start small.
  const said = line(message);
  return said.charAt(0).toUpperCase() + said.slice(1);
}

/** Refused because whoever made the document may not post one this large: someone else has to. */
export function aboveApprovalLimit(error: unknown): boolean {
  const failed = failure(error);
  return failed?.status === 422 && (failed.body as { type?: unknown } | null | undefined)?.type === "AboveApprovalLimit";
}

/** What the cookie holds: the document and the reason. Null when there is nothing to keep. */
export function packRefusal(id: string, reason: string): string | null {
  const kept = line(reason);
  return UUID.test(id) && kept !== "" ? `${id.toLowerCase()}:${kept}` : null;
}

/** The reason kept for this document; null when the cookie is about another one, or is not ours. */
export function unpackRefusal(value: string | null | undefined, id: string): string | null {
  if (!value || !UUID.test(id)) return null;
  const at = value.indexOf(":");
  if (at !== 36 || value.slice(0, at).toLowerCase() !== id.toLowerCase()) return null;
  const reason = line(value.slice(at + 1));
  return reason === "" ? null : reason;
}

/** The line on a draft's page after a posting that was refused. */
export function notPostedLine(reason: string | null): string {
  return reason ? `Saved as a draft, not posted. ${reason}` : "Saved as a draft but not posted. Click Post to see why.";
}

/** The line on the page of an invoice or bill that went for approval because it is above its maker's limit. */
export const SENT_FOR_APPROVAL = "Above the approval limit, so it was saved and sent for approval. Someone other than you approves and posts it.";

/** What the page's own Post button answers when the document went for approval instead. */
export const SENT_NOTICE = "Above the approval limit: sent for approval. Someone other than you approves and posts it.";
