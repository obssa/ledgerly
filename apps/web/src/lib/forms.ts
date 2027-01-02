import { DATE_PREFS_FIELD, TYPED, parseDate, pickDateFormat } from "./dates";
import { ApiError } from "./api";
import { confirmationOf, type EditWarning } from "./editWarnings";

/** What a form shows after a failed submit: one message, and the fields the API rejected. */
export interface FormState {
  error?: string;
  /** Something went right and is worth saying, such as "we sent you an email". */
  notice?: string;
  /** The API's name for a refusal the screen reacts to, such as "EmailNotVerified". */
  code?: string;
  fields?: Record<string, string[]>;
  /** A document saved with files still to send (112): the browser sends them to the upload route, then opens href. */
  next?: {
    kind: "invoice" | "bill" | "expense"; id: string; href: string;
    /** The document's own page, when href is another (the empty form of Save and new): opened instead if a file was not kept, which only it can say. */
    page?: string;
  };
  /**
   * The save changed nothing yet: it touches a reconciliation, a matched bank statement line or closed books, and the
   * person confirms first (409 NeedsConfirmation). The form shows the pop-up and sends the same data again with
   * `acknowledge` (components/ConfirmEdit.tsx). Never set together with `error`.
   */
  confirm?: EditWarning[];
}

/**
 * The question behind a 409 NeedsConfirmation, as a form state; null for any other failure. Every action's own
 * refusal() asks this before it reads a 409 as "someone else changed this".
 */
export function confirmStateFromError(error: unknown): FormState | null {
  if (!(error instanceof ApiError)) return null;
  const warnings = confirmationOf(error.status, error.body);
  return warnings && warnings.length > 0 ? { confirm: warnings } : null;
}

/**
 * Turns an API failure into a message for the person filling in the form. Validation (422), lockout (429)
 * and "already done" (409) messages come from the API and are meant to be shown; anything else gets a general
 * message, so server details never reach the page.
 */
export function formStateFromError(error: unknown): FormState {
  const ask = confirmStateFromError(error);
  if (ask) return ask;
  if (error instanceof ApiError && [409, 422, 429].includes(error.status)) {
    const body = (error.body ?? {}) as { message?: string; errors?: Record<string, string[]> };
    const fields = body.errors ?? {};
    const first = Object.values(fields)[0]?.[0];
    return { error: first ?? body.message ?? "Check the highlighted fields.", fields };
  }
  // A refusal with a name is written for the person: the email address is not confirmed yet, and so on.
  if (error instanceof ApiError && error.status === 403) {
    const body = (error.body ?? {}) as { message?: string; type?: string };
    if (body.type && body.message) return { error: body.message, code: body.type };
  }
  if (error instanceof ApiError && error.status === 0) {
    return { error: "This is the demo: there is no server to sign in to." };
  }
  // A fault in the API: it logged the error under a reference and sends only that, never the error itself.
  const reference = error instanceof ApiError ? referenceOf(error.body) : null;
  if (reference) return { error: serverFault(reference), code: "ServerError" };
  if (error instanceof ApiError && error.status === 404) {
    return { error: "Evenbooks could not find this: it may have been removed. Reload the page and try again." };
  }
  // The API or the server in front of it is down for a moment (502, 503, 504), or the connection failed.
  if (error instanceof ApiError ? UNAVAILABLE.includes(error.status) : isNetworkFailure(error)) {
    return { error: "Evenbooks could not be reached. Try again in a minute." };
  }
  if (error instanceof ApiError) {
    return { error: `Something went wrong on our side (error ${error.status}). Nothing was saved. Try again in a minute.`, code: "ServerError" };
  }
  // A fault in this app, before or after the API: logged here (the Node.js app log) under a reference of its own.
  const own = newReference();
  console.error(`[${own}] form failed:`, error);
  return { error: serverFault(own), code: "ServerError" };
}

const UNAVAILABLE = [502, 503, 504];

function serverFault(reference: string): string {
  return `Something went wrong on our side. Nothing was saved. Try again; if it happens again, send support the reference ${reference} from Help and support.`;
}

/** The API's reference of a fault (eight capitals and digits), or null: anything else in the answer is not shown. */
function referenceOf(body: unknown): string | null {
  const b = (body ?? {}) as { type?: unknown; reference?: unknown };
  return b.type === "ServerError" && typeof b.reference === "string" && /^[0-9A-F]{8}$/.test(b.reference) ? b.reference : null;
}

/** fetch() itself failed: no answer came back (refused, reset, timed out, name not found). */
function isNetworkFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const cause = (error as { cause?: { code?: unknown; message?: unknown } }).cause;
  const said = `${error.name} ${error.message} ${String(cause?.code ?? "")} ${String(cause?.message ?? "")}`;
  return /fetch failed|network|ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|socket|UND_ERR|AbortError|TimeoutError/i.test(said);
}

function newReference(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
}

/** Text from a form field; empty means not given. A date field (DateInput) gives its date as stored, "YYYY-MM-DD". */
export function text(form: FormData, name: string): string | undefined {
  const typed = form.get(`${name}${TYPED}`);
  if (typeof typed === "string") return typedDate(typed, form.get(DATE_PREFS_FIELD));
  const value = form.get(name);
  return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
}

/**
 * What was typed in a date field, read the company's way, as the stored "YYYY-MM-DD". What was typed is what counts,
 * with or without JavaScript; a date that cannot be read is passed on as typed, for the API to refuse with its message.
 */
function typedDate(typed: string, prefs: FormDataEntryValue | null): string | undefined {
  const t = typed.trim();
  if (t === "") return undefined;
  const [format, calendar] = (typeof prefs === "string" ? prefs : "").split("|");
  return parseDate(t, { dateFormat: pickDateFormat(format), calendar: calendar === "ethiopian" ? "ethiopian" : "gregorian" }) ?? t;
}
