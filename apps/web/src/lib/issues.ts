/**
 * Report an issue (API schema 127): what a signed-in person sends about the page in front of them (a screenshot they
 * may mark up, a voice message, a note, and the page's link with its tab), and follows under My reports. Evenbooks
 * support answers; once a report is fixed (or declined) its reporter confirms it, or reopens it saying what is still wrong.
 */

export type IssueStatus = "new" | "in_progress" | "fixed" | "declined" | "reopened" | "confirmed" | "closed" | "withdrawn";
export type IssueGroup = "open" | "check" | "closed";
export type IssueAnswer = "confirmed" | "closed" | "reopened" | "withdrawn";

export interface IssueReportRow {
  id: string;
  number: number;
  status: IssueStatus;
  page_path: string;
  page_title: string | null;
  tab_label: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  has_screenshot: boolean;
  has_voice: boolean;
}

export interface IssueReportList {
  data: IssueReportRow[];
  counts: Record<IssueGroup, number>;
  enabled: boolean;
}

export interface IssueFile {
  id: string;
  event_id: string | null;
  kind: "screenshot" | "voice";
  content_type: string;
  size_bytes: number;
  duration_ms: number | null;
  created_at: string;
}

export interface IssueEvent {
  id: string;
  actor: "reporter" | "staff";
  author_name: string;
  from_status: IssueStatus | null;
  to_status: IssueStatus | null;
  body: string | null;
  created_at: string;
}

export interface IssueReport {
  id: string;
  number: number;
  status: IssueStatus;
  page_path: string;
  page_title: string | null;
  tab_label: string | null;
  note: string | null;
  context: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
  files: IssueFile[];
  events: IssueEvent[];
  can: { confirm: boolean; close: boolean; reopen: boolean; withdraw: boolean };
}

export interface IssueStatusSummary {
  enabled: boolean;
  awaiting: number;
}

export const ISSUE_STATUS: Record<IssueStatus, { label: string; tone: "neutral" | "good" | "warn" | "bad" | "brand" }> = {
  new: { label: "Sent", tone: "neutral" },
  in_progress: { label: "Being fixed", tone: "brand" },
  fixed: { label: "Fixed: please check", tone: "warn" },
  declined: { label: "Not changed", tone: "warn" },
  reopened: { label: "Reopened", tone: "bad" },
  confirmed: { label: "Fixed and confirmed", tone: "good" },
  closed: { label: "Closed", tone: "neutral" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export const ISSUE_GROUPS: { key: IssueGroup; label: string }[] = [
  { key: "open", label: "With support" },
  { key: "check", label: "To check" },
  { key: "closed", label: "Done" },
];

/** "R-12": the number support and the reporter both use. */
export const issueRef = (n: number): string => `R-${n}`;

/** Query parameters never kept in a report's link: they may carry a one-time secret. The API drops them too. */
const SECRET_PARAMS = new Set(["token", "code", "signature", "secret", "password", "key"]);

/** The page as a path inside the app, with its query (the open tab) and #part, without secrets. */
export function cleanPagePath(pathname: string, search: string, hash: string): string {
  const params = new URLSearchParams(search);
  for (const name of [...params.keys()]) if (SECRET_PARAMS.has(name.toLowerCase())) params.delete(name);
  const query = params.toString();
  const path = (pathname.startsWith("/") && !pathname.startsWith("//") ? pathname : "/").replace(/\\/g, "/");
  return `${path}${query ? `?${query}` : ""}${hash.length > 1 ? hash : ""}`.slice(0, 2000);
}

/** The answers a reporter has on a report, as the API allows them (it checks again). */
export function answersFor(status: IssueStatus): IssueAnswer[] {
  switch (status) {
    case "fixed": return ["confirmed", "reopened"];
    case "declined": return ["closed", "reopened"];
    case "new": return ["withdrawn"];
    default: return [];
  }
}

/** "1:05": a voice message's length. */
export function voiceLength(ms: number | null | undefined): string {
  const s = Math.max(0, Math.round((ms ?? 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** What an error from the API means to the reporter, in a sentence (the route handler passes on only this). */
export function sendError(status: number, body: unknown): string {
  const errors = (body as { errors?: Record<string, string[]> } | null)?.errors;
  const first = errors ? Object.values(errors).flat()[0] : undefined;
  if (status === 401) return "You were signed out: sign in again and send it.";
  if (status === 403) return (body as { type?: string } | null)?.type === "DemoAccount"
    ? "Reports cannot be sent from the shared demo."
    : "Report an issue is switched off for this company.";
  if (status === 413) return "The screenshot or voice message is too large: record a shorter message.";
  if (status === 422 && first) return first;
  if (status === 404) return "That report is not found.";
  return "It could not be sent just now: try again in a moment.";
}
