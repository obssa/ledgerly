import { cookies } from "next/headers";
import { ApiError, api, apiBaseUrl } from "./api";
import type { IssueEvent, IssueFile, IssueStatus } from "./issues";

/*
 * The staff console (SECURITY.md S8): Evenbooks' own support staff, apart from customers. Their sign-in lives in its
 * own HttpOnly cookie, sent only to /staff pages, and is a token the API's database checks on every call; the API also
 * answers staff routes only from allow-listed addresses (the visitor's, passed on by this server).
 */

export const STAFF_COOKIE = "ledgerly_staff";

export const STAFF_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "strict" as const,
  path: "/staff",
  maxAge: 8 * 60 * 60,
};

export async function staffToken(): Promise<string | null> {
  const value = (await cookies()).get(STAFF_COOKIE)?.value ?? "";
  return /^[0-9a-f]{64}$/.test(value) ? value : null;
}

export interface StaffCompany { id: string; legal_name: string; trading_name: string | null; country_code: string; status: string; created_at: string }

export interface StaffSessionView {
  session: { id: string; expires_at: string; reason: string };
  company: { id: string; legal_name: string; trading_name: string | null; country_code: string; base_currency: string; status: string;
    conversion_date: string | null; books_closed_until: string | null; created_at: string };
  documents: { type: string; status: string; n: number }[];
  journal_entries: { n: number; last: string | null };
  trial_balance: { code: string; name: string; type: string; debit: string; credit: string }[];
  audit: { action: string; subject_type: string; actor_type: string; reason: string | null; created_at: string }[];
}

export const staffApi = {
  signIn: (body: { email: string; password: string; code?: string }) => api<{ token: string; expires_at: string }>("staff/login", { method: "POST", body }),
  setup: (token: string) => api<{ email: string; name: string; code_required: boolean; secret: string | null; otpauth_uri: string | null }>("staff/setup", { query: { token } }),
  completeSetup: (body: { token: string; password: string; secret?: string; code?: string }) => api<{ set_up: boolean }>("staff/setup", { method: "POST", body }),
  me: (token: string) => api<{ name: string; email: string }>("staff/me", { token }),
  signOut: (token: string) => api<unknown>("staff/logout", { token, method: "POST", body: {} }),
  companies: (token: string, search: string) => api<{ data: StaffCompany[] }>("staff/companies", { token, query: { search } }),
  startSession: (token: string, body: { company_id: string; reason: string; minutes?: number }) => api<{ id: string }>("staff/sessions", { token, method: "POST", body }),
  session: (token: string, id: string) => api<StaffSessionView>(`staff/sessions/${encodeURIComponent(id)}`, { token }),
  endSession: (token: string, id: string) => api<unknown>(`staff/sessions/${encodeURIComponent(id)}/end`, { token, method: "POST", body: {} }),
  // Report an issue (127): every company's reports, one with its files and thread, and the staff's answer.
  issues: (token: string, q: { group?: string; search?: string; page?: string }) =>
    api<{ data: StaffIssueRow[]; total: number; page: number }>("staff/issues", { token, query: q }),
  issue: (token: string, id: string) => api<StaffIssue>(`staff/issues/${encodeURIComponent(id)}`, { token }),
  updateIssue: (token: string, id: string, body: { status?: "in_progress" | "fixed" | "declined"; body?: string }) =>
    api<{ id: string; status: IssueStatus; emailed: boolean }>(`staff/issues/${encodeURIComponent(id)}`, { token, method: "POST", body }),
  // 166: questions the assistant could not answer, counted together over 90 days, without the company or the person.
  assistQuestions: (token: string, q: { search?: string; page?: string }) =>
    api<{ data: StaffAssistQuestion[]; total: number; page: number }>("staff/assist-questions", { token, query: q }),
  // A lost authenticator (145, SECURITY.md S8d): the account an email belongs to, then the reset. The email goes in the body.
  findAccount: (token: string, email: string) => api<StaffAccount>("staff/accounts/find", { token, method: "POST", body: { email } }),
  resetAuthenticator: (token: string, body: { email: string; reason: string; checked: string }) =>
    api<StaffAuthenticatorReset>("staff/accounts/reset-authenticator", { token, method: "POST", body }),
};

/** A customer's account as the confirm step of a reset names it: who it is and where they work, nothing that signs in. */
export interface StaffAccount {
  name: string; email: string; authenticator: boolean; recovery_codes: number;
  companies: { name: string; role: string }[]; own_account: boolean;
}

export interface StaffAuthenticatorReset {
  reset: boolean; name: string; email: string; sign_ins_ended: number; recovery_codes_removed: number; companies_told: number; emailed: boolean;
}

/** What the reset form shows next: the account to confirm, or what was done. `typed` fills the form again after Back or a refusal. */
export interface StaffResetState {
  error?: string;
  typed?: { email: string; reason: string; checked: string };
  account?: StaffAccount;
  done?: StaffAuthenticatorReset;
}

/** A question the assistant could not answer (166): its latest wording, how often and in how many companies, where. */
export interface StaffAssistQuestion {
  question: string; asked: number; companies: number; pages: string[]; last_asked: string;
}

export interface StaffIssueRow {
  id: string; number: number; company_id: string; company_name: string; reporter_name: string; status: IssueStatus;
  page_path: string; page_title: string | null; tab_label: string | null; note: string | null;
  has_screenshot: boolean; has_voice: boolean; created_at: string; updated_at: string;
}

export interface StaffIssue extends Omit<StaffIssueRow, "has_screenshot" | "has_voice"> {
  context: Record<string, unknown> | null;
  files: IssueFile[];
  events: IssueEvent[];
}

/** A report's screenshot or voice message, for a staff token (the API checks it and the address). */
export async function staffFile(token: string, path: string): Promise<Response> {
  const base = apiBaseUrl();
  if (!base) throw new ApiError(0, "LEDGERLY_API_URL is not set (demo mode)");
  const visitor = await import("./visitor").then((m) => m.visitorHeaders()).catch(() => ({}));
  const res = await fetch(new URL(`/api/v1/${path.replace(/^\//, "")}`, base), {
    headers: { Accept: "application/json", ...visitor, Authorization: `Bearer ${token}` },
    cache: "no-store",
  });
  if (!res.ok) throw new ApiError(res.status, res.statusText);
  return res;
}
