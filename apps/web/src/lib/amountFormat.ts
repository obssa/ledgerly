/**
 * Amounts and quantities as they are typed: "1234567.5" shows as "1,234,567.5" while it is typed, and a money field
 * shows "1,234,567.50" once it is left (components/AmountFormat.tsx does this on every amount field). Western digits
 * only. Nothing here rounds or adds digits while typing: what was typed is kept, only grouped. Every place that reads
 * an amount strips the commas before parsing it (lib/decimal.ts stays strict and refuses them).
 */

export interface Typed {
  value: string;
  caret: number;
}

/** How the value last changed, when it was a deletion: lets a deleted comma take the digit beside it. */
export interface Deletion {
  previous: string;
  direction: "backward" | "forward";
}

const isDigit = (ch: string) => ch >= "0" && ch <= "9";

/** "1,234.50" → "1234.50": the value without its thousands separators (or spaces), ready for parse(). */
export function plainAmount(value: string): string {
  return value.replace(/[,\s]/g, "");
}

/** A value written with thousands separators the way this file writes them ("1,234.5", "-12,000"). */
export function isGrouped(value: string): boolean {
  return /^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(value);
}

/**
 * The typed value with thousands separators, and where the caret goes so it stays beside the same digit. Keeps a
 * leading "-", the digits, and the first "." with whatever was typed after it; anything else (pasted spaces or
 * commas, letters, a second ".") is dropped. Leading zeros go ("007" → "7", "0.5" stays).
 */
export function formatTyped(value: string, caret: number = value.length, deletion?: Deletion): Typed {
  let raw = value;
  let c = Math.max(0, Math.min(caret, raw.length));

  // A deletion that only took a comma (Backspace just after one): take the digit beside it as well, as the person meant.
  if (deletion && raw !== deletion.previous && raw.length < deletion.previous.length && plainAmount(raw) === plainAmount(deletion.previous)) {
    if (deletion.direction === "backward") {
      let i = c - 1;
      while (i >= 0 && !isDigit(raw[i])) i--;
      if (i >= 0) { raw = raw.slice(0, i) + raw.slice(i + 1); c = i; }
    } else {
      let i = c;
      while (i < raw.length && !isDigit(raw[i])) i++;
      if (i < raw.length) raw = raw.slice(0, i) + raw.slice(i + 1);
    }
  }

  let negative = false;
  let dot = false;
  const whole: string[] = [];
  const decimals: string[] = [];
  let before = 0; // kept characters before the caret
  let kept = 0;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    let keep = false;
    if (ch === "-" && kept === 0 && !negative) { negative = true; keep = true; }
    else if (isDigit(ch)) { (dot ? decimals : whole).push(ch); keep = true; }
    else if (ch === "." && !dot) { dot = true; keep = true; }
    if (keep) {
      kept++;
      if (i < c) before++;
    }
  }

  // Leading zeros: "05" → "5", "00" → "0"; the caret moves back for each one it was after.
  const sign = negative ? 1 : 0;
  while (whole.length > 1 && whole[0] === "0") {
    whole.shift();
    if (sign < before) before--;
  }

  let out = "";
  let at = before === 0 ? 0 : -1;
  let n = 0;
  const push = (ch: string) => {
    out += ch;
    n++;
    if (n === before) at = out.length;
  };
  if (negative) push("-");
  whole.forEach((d, j) => {
    if (j > 0 && (whole.length - j) % 3 === 0) out += ",";
    push(d);
  });
  if (dot) push(".");
  decimals.forEach(push);
  return { value: out, caret: at < 0 ? out.length : at };
}

/**
 * A stored amount or quantity as a field shows it when a form opens ("1234567.50" → "1,234,567.50"): grouped as if
 * typed, its decimals as stored. Empty (or no value) stays empty. For forms that hold their fields' values themselves,
 * which AmountFormat cannot group until they are edited.
 */
export function groupAmount(value: string | number | null | undefined): string {
  const v = value === null || value === undefined ? "" : String(value).trim();
  return v === "" ? "" : formatTyped(v).value;
}

/**
 * A money field once it is left: grouped, and written with `places` decimals ("1234.5" → "1,234.50", ".5" → "0.50").
 * More decimals than that are kept as typed (the check under the field says so), never rounded away. An empty field,
 * or one with no digits ("-"), is left as it is.
 */
export function padMoney(value: string, places = 2): string {
  const typed = formatTyped(value).value;
  const m = /^(-?)([\d,]*)(?:\.(\d*))?$/.exec(typed);
  if (!m || (m[2] === "" && (m[3] ?? "") === "")) return typed;
  const decimals = (m[3] ?? "").padEnd(places, "0");
  return `${m[1]}${m[2] || "0"}${decimals ? `.${decimals}` : ""}`;
}
