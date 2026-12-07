import { groupAmount } from "./amountFormat";
import { parse, toString, type Scaled } from "./decimal";

/** One "other funds" line of a deposit as the form holds it (amounts as typed). */
export interface DepositLineInput {
  key: string;
  contact_id: string;
  account_id: string;
  description: string;
  method: string;
  reference: string;
  amount: string;
  location_id: string;
  class_id: string;
  project_id: string;
}

let next = 0;
/** A blank line, with a key of its own for React. */
export function newDepositLine(): DepositLineInput {
  next += 1;
  return { key: `l${Date.now().toString(36)}${next}`, contact_id: "", account_id: "", description: "", method: "", reference: "", amount: "", location_id: "", class_id: "", project_id: "" };
}

/** Whether a line has nothing in it yet (a blank row of the form): it is left out when the deposit is sent. */
export const blankDepositLine = (l: DepositLineInput) =>
  !l.account_id && !l.amount.trim() && !l.description.trim() && !l.contact_id && !l.reference.trim() && !l.method;

/** An amount as typed ("1,200.50", " 300 ") as a decimal string, or null when it is not one. */
export function cleanAmount(typed: string): string | null {
  const s = typed.replace(/[,\s]/g, "");
  return /^-?\d+(\.\d{1,2})?$/.test(s) ? s : null;
}

const scaled = (typed: string): Scaled => {
  const s = cleanAmount(typed);
  return s === null ? 0n : parse(s);
};

/**
 * The deposit's sums, as the totals block shows them: the payments chosen, the other funds, the cash back, and what goes
 * into the account (payments + other funds − cash back).
 */
export function depositTotals(payments: string[], lines: DepositLineInput[], cashBack: string): { payments: string; other: string; cashBack: string; total: string } {
  const p = payments.reduce((t, a) => t + scaled(a), 0n);
  const o = lines.reduce((t, l) => t + scaled(l.amount), 0n);
  const c = scaled(cashBack);
  return { payments: toString(p), other: toString(o), cashBack: toString(c), total: toString(p + o - c) };
}

/** The lines the API is sent (blank rows left out), in the API's shape. */
export function depositLinesBody(lines: DepositLineInput[]): Record<string, string>[] {
  return lines.filter((l) => !blankDepositLine(l)).map((l) => {
    const out: Record<string, string> = { account_id: l.account_id, amount: cleanAmount(l.amount) ?? l.amount.trim() };
    for (const k of ["contact_id", "description", "method", "reference", "location_id", "class_id", "project_id"] as const) {
      const v = l[k].trim();
      if (v) out[k] = v;
    }
    return out;
  });
}

/**
 * Which form rows the API's messages are about: it numbers only the lines sent (lines.0 is the first row that is not
 * blank), so its index is mapped back to the row's key.
 */
export function rowOfSentLine(lines: DepositLineInput[], index: number): string | null {
  return lines.filter((l) => !blankDepositLine(l))[index]?.key ?? null;
}

/** The lines a deposit had, back in the form for its edit, amounts grouped as typed ones are ("1,200.50"). */
export function depositLinesFrom(lines: { kind: string; contact_id: string | null; account: { id: string } | null; description: string | null; method: string | null;
  reference: string | null; amount: string; location_id: string | null; class_id: string | null; project_id: string | null }[]): DepositLineInput[] {
  return lines.filter((l) => l.kind === "other").map((l) => ({
    ...newDepositLine(), contact_id: l.contact_id ?? "", account_id: l.account?.id ?? "", description: l.description ?? "", method: l.method ?? "",
    reference: l.reference ?? "", amount: groupAmount(l.amount), location_id: l.location_id ?? "", class_id: l.class_id ?? "", project_id: l.project_id ?? "",
  }));
}
