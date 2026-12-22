import { parse, toString, type Scaled } from "@/lib/decimal";
import { formatAmount } from "@/lib/format";

/**
 * Explain this report (step 7 of the assistant): plain words written from the figures a report page already has, with
 * no call of its own and no model. A sentence is a list of parts: words, and figures that keep their exact value (and,
 * where the report has one, the link to the lines behind it), so each figure said is the report's own and can be
 * checked against it.
 */
export type Part =
  | string
  /** An amount from the report, as the report has it ("84200.00"). `signed`: written with + or −, as a change is. */
  | { amount: string; href?: string | null; signed?: boolean; /** An income or expense account's code: "Why?" asks what is behind its change. */ why?: string }
  /** A percentage worked out from the report's figures, one decimal ("13.2"). */
  | { percent: string }
  /** A date of the report (ISO), written the way the company writes dates. */
  | { date: string };

export type Sentence = Part[];

export interface Explanation {
  /** What the words are about: "Profit and loss", "AR ageing". */
  report: string;
  sentences: Sentence[];
}

export const amount = (value: string | Scaled, href?: string | null): Part => ({ amount: typeof value === "bigint" ? toString(value) : toString(parse(value)), ...(href ? { href } : {}) });
export const signed = (value: Scaled, href?: string | null, why?: string): Part => ({ amount: toString(value), signed: true, ...(href ? { href } : {}), ...(why ? { why } : {}) });
export const day = (iso: string): Part => ({ date: iso.slice(0, 10) });

export const sum = (values: (string | null | undefined)[]): Scaled => values.reduce<Scaled>((s, v) => s + (v ? parse(v) : 0n), 0n);
export const abs = (v: Scaled): Scaled => (v < 0n ? -v : v);

/** `part` as a percentage of `whole`, to one decimal, rounded half away from zero; null when the whole is nil. */
export function percentOf(part: Scaled, whole: Scaled): string | null {
  if (whole === 0n) return null;
  const neg = (part < 0n) !== (whole < 0n) && part !== 0n;
  const p = abs(part) * 1000n;
  const w = abs(whole);
  const tenths = (p + w / 2n) / w;
  return `${neg ? "-" : ""}${tenths / 10n}.${tenths % 10n}`;
}

export const percent = (part: Scaled, whole: Scaled): Part | null => {
  const p = percentOf(part, whole);
  return p === null ? null : { percent: p };
};

/** Each part as plain text: for tests, and for a screen reader's copy. Dates stay as given. */
export function plainText(sentence: Sentence): string {
  return sentence.map((p) => {
    if (typeof p === "string") return p;
    if ("amount" in p) {
      const s = formatAmount(p.amount);
      return p.signed && !s.startsWith("−") && parse(p.amount) !== 0n ? `+${s}` : s;
    }
    if ("percent" in p) return `${p.percent.replace("-", "−")}%`;
    return p.date;
  }).join("");
}

/** "A, B and C". */
export function listOf(items: Sentence[]): Sentence {
  const out: Sentence = [];
  items.forEach((item, i) => {
    if (i > 0) out.push(i === items.length - 1 ? " and " : ", ");
    out.push(...item);
  });
  return out;
}

/** A sentence without the parts left empty, ending with a full stop. */
export function said(...parts: (Part | Part[] | null | false | undefined)[]): Sentence {
  const out = parts.flatMap((p) => (p === null || p === false || p === undefined ? [] : Array.isArray(p) ? p : [p]));
  const last = out[out.length - 1];
  if (typeof last === "string") {
    if (!/[.!?]$/.test(last)) out[out.length - 1] = `${last}.`;
  } else out.push(".");
  return out;
}

/** "rose 2,000.00 (12.5%)", "fell …", "did not change": a change and its percentage of where it started. */
export function moved(now: Scaled, before: Scaled, up = "rose", down = "fell"): Part[] {
  const d = now - before;
  if (d === 0n) return ["did not change"];
  // A percentage of a nil or negative start says nothing useful: the change alone.
  const p = before > 0n ? percentOf(abs(d), before) : null;
  return [`${d > 0n ? up : down} `, amount(abs(d)), ...(p !== null ? [" (", { percent: p }, ")"] as Part[] : [])];
}
