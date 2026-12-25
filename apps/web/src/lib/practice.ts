/**
 * Your companies (the spec's accountant practice, module 12): every company a person belongs to in one list, each
 * with what needs attention there. Each company's notices are read by its own request (GET assist/insights with its
 * id), so the API checks the person's membership and role in that company and its row-level security holds as on
 * any other page; nothing here reads across companies.
 */
import type { Insight } from "./api";

/** What a company's row shows: its notices, or why there are none to show. */
export type CompanyHealth =
  | { state: "read"; items: Insight[] }
  /** The company has the assistant switched off (Settings, Assistant), which these notices belong to. */
  | { state: "off" }
  /** The person's role there does not include reports (or the assistant). */
  | { state: "role" }
  /** The company asks this person for an authenticator app before its books open (its sign-in rule). */
  | { state: "mfa" }
  /** The request failed (a timeout, the server busy): the company is still listed and can be opened. */
  | { state: "failed" };

/** At most this many companies are read at once, so a long list does not take every worker of the server. */
export const AT_ONCE = 4;

/**
 * Runs the tasks, at most `n` at a time, and gives one promise per task in the order given, so each row can wait for
 * its own company while the page itself is already drawn.
 */
export function limited<T>(tasks: (() => Promise<T>)[], n: number): Promise<T>[] {
  let running = 0;
  const waiting: (() => void)[] = [];
  const next = () => {
    running--;
    waiting.shift()?.();
  };
  return tasks.map((task) => new Promise<T>((resolve, reject) => {
    const run = () => {
      running++;
      task().then(resolve, reject).finally(next);
    };
    if (running < Math.max(1, n)) run();
    else waiting.push(run);
  }));
}

/** The row for a refusal or failure: a company with the assistant off, a role without reports, or anything else. */
export function healthOfError(error: unknown): CompanyHealth {
  const status = (error as { status?: unknown } | null)?.status;
  const type = ((error as { body?: { type?: unknown } } | null)?.body)?.type;
  if (status === 403 && type === "AssistantOff") return { state: "off" };
  if (status === 403 && type === "MfaEnrolmentRequired") return { state: "mfa" };
  if (status === 403) return { state: "role" };
  return { state: "failed" };
}

/** How many notices are urgent and how many are to look at. */
export function countsOf(items: Insight[]): { bad: number; warn: number } {
  return { bad: items.filter((i) => i.tone === "bad").length, warn: items.filter((i) => i.tone !== "bad").length };
}

/**
 * Where to go after switching company: a path of this site only ("/banking/3"), never another site ("//x.com",
 * "/\\x.com", "https://…"); anything else opens the company's overview.
 */
export function samePath(value: unknown): string {
  if (typeof value !== "string" || value.length > 300 || !value.startsWith("/") || /^\/[/\\]/.test(value) || /[\s\\]/.test(value)) return "/";
  try {
    const url = new URL(value, "https://evenbooks.invalid");
    return url.origin === "https://evenbooks.invalid" ? `${url.pathname}${url.search}${url.hash}` : "/";
  } catch {
    return "/";
  }
}

/** A role as the chooser names it ("Owner", "Accountant"); a role it does not know is shown as given, capitalised. */
const ROLE_NAMES: Record<string, string> = { owner: "Owner", admin: "Admin", accountant: "Accountant", bookkeeper: "Bookkeeper", sales: "Sales",
  purchasing: "Purchasing", approver: "Approver", viewer: "Viewer", custom: "Custom role" };

export function roleName(role: string | null | undefined): string | null {
  if (!role) return null;
  return ROLE_NAMES[role] ?? role.charAt(0).toUpperCase() + role.slice(1).replace(/_/g, " ");
}

/** The chooser's order: the company open in this browser first, then by name. */
export function chooserOrder<T extends { id: string; name: string }>(companies: T[], current: string | null): T[] {
  return [...companies].sort((a, b) => (a.id === current ? -1 : b.id === current ? 1 : a.name.localeCompare(b.name, "en", { sensitivity: "base" })));
}

/** Whether a company matches what was typed in the chooser's search: every word, in its name, currency or role. */
export function matchesSearch(company: { name: string; currency: string; role?: string | null; country?: string | null }, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const text = [company.name, company.currency, roleName(company.role) ?? "", company.country ?? ""].join(" ").toLowerCase();
  return words.every((w) => text.includes(w));
}
