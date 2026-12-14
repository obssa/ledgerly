/**
 * What an edit, a void or a reversal touches that the person confirms first: a completed bank reconciliation, a bank
 * statement line matched to the transaction, closed books. The API sends these facts with the transaction
 * (`edit_warnings`) and again, when something is not yet confirmed, as 409 NeedsConfirmation (`warnings`); the request
 * is then sent again with `acknowledge` naming each kind. This file is the wording of the pop-up and the small rules
 * around it, with no React in it. Dates are written by the caller's formatter (the company's date format), never
 * taken from the API's message text.
 */

/** The kinds a request may confirm, in the order they are said. */
export const ACK_KINDS = ["reconciled", "matched", "closed_period"] as const;
export type AckKind = (typeof ACK_KINDS)[number];

export interface EditWarning {
  kind: AckKind | string;
  account_code?: string | null;
  account_name?: string | null;
  reconciliation_id?: string | null;
  /** reconciled: the day the account is reconciled through. matched: the day the bank gave the statement line. */
  statement_date?: string | null;
  closed_until?: string | null;
  /** From a transaction's page: false when this person may not go ahead even after confirming (closed books, not an owner or admin). */
  can_proceed?: boolean;
  /** What to tell them then. */
  ask?: string | null;
  /**
   * closed_period only: the books are opened for this change and closed again, and it keeps its own date (an edit,
   * a deposit or transfer void, a statement line undone). Without it a void or reversal is dated the first open day.
   */
  reopens?: boolean;
}

/** What the person is about to do, for the words on the button and in the text. */
export type ConfirmVerb = "edit" | "void" | "reverse" | "undo";

/** The name of the field and of the query parameter that carry the confirmed kinds. */
export const ACK_FIELD = "acknowledge";
export const ACK_PARAM = "ack";

function isKind(value: unknown): value is AckKind {
  return typeof value === "string" && (ACK_KINDS as readonly string[]).includes(value);
}

/** The kinds of these warnings, each once, in the fixed order; anything unknown is left out. */
export function kindsOf(warnings: readonly EditWarning[] | null | undefined): AckKind[] {
  const present = new Set((warnings ?? []).map((w) => w.kind));
  return ACK_KINDS.filter((k) => present.has(k));
}

/** False when one of the warnings is not this person's to confirm. */
export function canProceed(warnings: readonly EditWarning[] | null | undefined): boolean {
  return (warnings ?? []).every((w) => w.can_proceed !== false);
}

/** The warnings an action asks about: a reversal is a new entry on an open day, so closed books are not asked of it. */
export function warningsFor(verb: ConfirmVerb, warnings: readonly EditWarning[] | null | undefined): EditWarning[] {
  return (warnings ?? []).filter((w) => isKind(w.kind) && !(verb === "reverse" && w.kind === "closed_period"));
}

/**
 * The confirmed kinds read from a page's query (`?ack=reconciled,closed_period`), or from repeated form values:
 * only the fixed kinds, each once. Anything else typed into the address is dropped.
 */
export function parseAcknowledged(value: string | readonly (string | File | null | undefined)[] | null | undefined): AckKind[] {
  const parts = typeof value === "string" ? value.split(",") : (value ?? []);
  const given = new Set(parts.map((p) => (typeof p === "string" ? p.trim() : "")));
  return ACK_KINDS.filter((k) => given.has(k));
}

/** `href` with the confirmed kinds added as its query, for the page the person goes on to. */
export function withAcknowledged(href: string, kinds: readonly AckKind[]): string {
  if (kinds.length === 0) return href;
  return `${href}${href.includes("?") ? "&" : "?"}${ACK_PARAM}=${kinds.join(",")}`;
}

/**
 * The same form data, sent again with what the person has now confirmed added to what they had confirmed before.
 * Nothing they typed is changed: the copy carries every field as it was sent, files included.
 */
export function acknowledgedCopy(data: FormData, warnings: readonly EditWarning[]): FormData {
  const copy = new FormData();
  const before: string[] = [];
  data.forEach((value, name) => {
    if (name === ACK_FIELD) {
      if (typeof value === "string") before.push(value);
    } else {
      copy.append(name, value);
    }
  });
  const all = new Set<string>([...before, ...kindsOf(warnings)]);
  for (const kind of ACK_KINDS) if (all.has(kind)) copy.append(ACK_FIELD, kind);
  return copy;
}

/** The warnings of a 409 NeedsConfirmation answer; null when the answer is anything else. */
export function confirmationOf(status: number, body: unknown): EditWarning[] | null {
  if (status !== 409 || typeof body !== "object" || body === null) return null;
  const b = body as { type?: unknown; warnings?: unknown };
  if (b.type !== "NeedsConfirmation" || !Array.isArray(b.warnings)) return null;
  return b.warnings.filter((w): w is EditWarning => typeof w === "object" && w !== null && isKind((w as { kind?: unknown }).kind));
}

/** "This transaction is reconciled", "This period is closed", or both; a matched statement line is said when it is all there is. */
export function confirmTitle(warnings: readonly EditWarning[]): string {
  const kinds = kindsOf(warnings);
  const closed = kinds.includes("closed_period");
  if (kinds.includes("reconciled")) return closed ? "This transaction is reconciled and its period is closed" : "This transaction is reconciled";
  if (kinds.includes("matched")) return closed ? "This transaction is matched to a bank statement and its period is closed" : "This transaction is matched to a bank statement";
  return closed ? "This period is closed" : "Confirm this change";
}

function accountOf(w: EditWarning, start = true): string {
  const name = [w.account_code, w.account_name].filter(Boolean).join(" ");
  return name === "" ? (start ? "The account" : "the account") : `${start ? "Bank" : "bank"} account ${name}`;
}

/** One plain line per fact, naming the account and the date as the company writes dates. */
export function confirmFacts(warnings: readonly EditWarning[], date: (iso: string) => string): string[] {
  const lines: string[] = [];
  for (const kind of ACK_KINDS) {
    for (const w of warnings.filter((x) => x.kind === kind)) {
      const line = kind === "reconciled"
        ? `${accountOf(w)} is reconciled${w.statement_date ? ` through ${date(w.statement_date)}` : ""}.`
        : kind === "matched"
        ? `A bank statement line of ${accountOf(w, false)}${w.statement_date ? `, dated ${date(w.statement_date)},` : ""} is matched to this transaction.`
        : `The books are closed${w.closed_until ? ` through ${date(w.closed_until)}` : ""}.`;
      if (!lines.includes(line)) lines.push(line);
    }
  }
  return lines;
}

/** What going ahead does, one line per thing it touches. */
export function confirmEffects(warnings: readonly EditWarning[], verb: ConfirmVerb): string[] {
  const kinds = kindsOf(warnings);
  const lines: string[] = [];
  if (kinds.includes("reconciled")) {
    lines.push(verb === "edit"
      ? "The reconciliation stays as it is. It is marked as changed only if the amount, the account or the date on the bank side changes."
      : `The reconciliation stays as it is, and is marked as changed: this transaction comes off it when you ${verb} it.`);
  }
  if (kinds.includes("matched")) {
    lines.push(verb === "edit"
      ? "The statement line stays matched if the bank side is unchanged. Otherwise it goes back to be reviewed."
      : "The statement line goes back to be reviewed.");
  }
  if (kinds.includes("closed_period")) {
    const reopens = verb === "edit" || verb === "undo" || warnings.some((w) => w.kind === "closed_period" && w.reopens);
    lines.push(reopens
      ? "The books are opened for this change and closed again, and that is recorded."
      : "The closed period's figures stay as reported: the reversal is dated the first open day, and that is recorded.");
  }
  return lines;
}

/** "Yes, edit it", "Yes, void it", "Yes, reverse it", "Yes, undo it". */
export function proceedLabel(verb: ConfirmVerb): string {
  return `Yes, ${verb} it`;
}

/** What to say in place of the proceed button when the person may not go ahead. */
export function askInstead(warnings: readonly EditWarning[]): string {
  return warnings.find((w) => w.can_proceed === false && w.ask)?.ask
    ?? "Only an owner or admin can change a transaction in a closed period. Ask an owner or admin.";
}

/** What the form says the person confirmed, for the request's body: `{ acknowledge: [...] }`, or nothing. */
export function acknowledgeOf(form: FormData): { acknowledge?: AckKind[] } {
  const kinds = parseAcknowledged(form.getAll(ACK_FIELD));
  return kinds.length > 0 ? { acknowledge: kinds } : {};
}
