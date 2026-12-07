/**
 * Full text on hover for fields too narrow for what they hold (components/FullText.tsx): which fields get a tip, and
 * what their title should become. Pure, so it is tested on its own (fullText.test.ts).
 */

export interface TipField {
  /** "select", or the input's type ("text", "search", "email", "password"…). */
  kind: string;
  name: string;
  id: string;
  autocomplete: string;
  /** The field has a pattern or data-message: LiveValidation explains a wrong entry with its title. */
  explained: boolean;
  /** A list showing several rows, or taking several choices: nothing is cut off in one line. */
  multiple?: boolean;
}

const TEXT_KINDS = new Set(["select", "text", "search", "email", "url", "tel"]);
const SECRET = /secret|password|passcode|token|(^|[^a-z])otp([^a-z]|$)|one[-_]?time[-_]?code/i;

/** Whether a field may carry a full-text tip: single-line text and closed lists, never a secret or a code. */
export function tipsAllowed(f: TipField): boolean {
  if (!TEXT_KINDS.has(f.kind) || f.explained || f.multiple) return false;
  if (f.autocomplete === "one-time-code" || f.autocomplete.endsWith("password")) return false;
  return !SECRET.test(f.name) && !SECRET.test(f.id);
}

/** The title a field shows now, and the one this enhancer last gave it (its data-fulltext), when it gave one. */
export interface TipState {
  title: string;
  mine: string | null;
}

/**
 * What the field's title becomes: the full text while it does not fit, no title once it does. A title the page set
 * itself is never touched (and once the page changes the one given here, it is the page's). Null: leave it as it is.
 */
export function nextTip(state: TipState, text: string, overflows: boolean): TipState | { title: null; mine: null } | null {
  const pageOwns = state.title !== "" && state.title !== state.mine;
  if (pageOwns) return state.mine === null ? null : { title: state.title, mine: null };
  const want = overflows ? text.replace(/\s+/g, " ").trim() : "";
  if (want === "") return state.mine === null ? null : { title: null, mine: null };
  if (state.title === want && state.mine === want) return null;
  return { title: want, mine: want };
}
