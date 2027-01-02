import { parse, parseRate, toString, type Scaled } from "@/lib/decimal";
import { groupAmount } from "@/lib/amountFormat";
import type { WithholdingBasis } from "@/lib/payments";

/*
 * 172: withholding tax on a document paid on the spot, the web's copy of the API's App\Domain\Tax\DocumentWithholding.
 * A bill's is taken when it is paid (Pay bills), an invoice's when the customer pays (Receive payment); an expense and a
 * cash sale are paid at once, so it is kept on them:
 *
 *   Expense:   what the company withheld from the supplier, owed to the tax authority (withholding payable); the
 *              supplier is paid the rest from the paying account.
 *   Cash sale: what the customer withheld, claimed back against profit tax (withholding receivable); the money account
 *              takes what came in. The sale's total does not change.
 *
 * 179: it is entered as lines, one for each tax withheld, added with "+ Add withholding" beside "+ Add line": the
 * withholding tax (one of the company's, or none named), what it is worked out on (the lines before VAT, until another
 * amount is typed) and the amount (the rate's part of that, until the certificate's own amount is typed). The lines add
 * up to what the document withheld; each shows under the Subtotal.
 */

export type SpotKind = "expense" | "sales_receipt";

/** The words of each: whose tax it is, the row after the total, the certificate, and the posting's withholding line. */
export const WITHHELD: Record<SpotKind, { label: string; rest: string; certificate: string; certificateHint: string; posting: string }> = {
  expense: {
    label: "Tax withheld from the supplier",
    rest: "Paid to the supplier",
    certificate: "Withholding receipt number",
    certificateHint: "The receipt given to the supplier",
    posting: "Cr Withholding tax payable",
  },
  sales_receipt: {
    label: "Tax withheld by the customer",
    rest: "Received",
    certificate: "Their certificate number",
    certificateHint: "Keep the certificate: it backs the credit against profit tax",
    posting: "Dr Withholding tax receivable",
  },
};

/** What a line with no tax named is called (the API's DocumentWithholding::PLAIN). */
export const PLAIN = "Tax withheld";
/** The most lines a document takes (the API's MAX_LINES). */
export const MAX_LINES = 10;

/** A withholding tax the form offers: one of the company's, its rate a fraction (0.03 is 3%). */
export interface WithholdingTax { id: string; code?: string; name: string; rate: string }

/** A withholding line as the form holds it. */
export interface WithheldLine {
  key: number;
  /** One of the company's withholding taxes; "" names none (a rate not listed): the line is called "Tax withheld". */
  taxRateId: string;
  /** What it is worked out on, as typed; null follows the document (its lines before VAT). */
  base: string | null;
  /** The tax withheld, as typed (the certificate's amount); null follows the base and the tax's rate. */
  amount: string | null;
}

/** A line as the API keeps it (document_withholdings). */
export interface SavedWithholding { line_no?: number; tax_rate_id: string | null; name: string; rate: string | null; base: string | null; amount: string }

const plain = (v: string) => v.replace(/[,\s]/g, "");
const AMOUNT = /^\d+(\.\d{1,2})?$/;
const typed = (v: string | null): v is string => v !== null && plain(v) !== "";

/** The amount typed, scaled; nothing (0) when empty or not an amount (the problem says why). */
export function withheldAmount(value: string): Scaled {
  const v = plain(value);
  return AMOUNT.test(v) ? parse(v) : 0n;
}

/** The rate's part of an amount, half a cent up, as the suggestion rounds: 3% of 2,000.00 is 60.00. */
export function withheldAt(base: Scaled, rate: string | null | undefined): Scaled {
  if (!rate || base <= 0n) return 0n;
  try {
    return (base * parseRate(rate) + 500_000n) / 1_000_000n;   // six decimals: 0.03 is 30000n
  } catch {
    return 0n;
  }
}

/** A rate as it is said: 0.03 is "3%", 0.025 is "2.5%"; nothing for none. */
export function percentOf(rate: string | null | undefined): string {
  if (rate === null || rate === undefined || rate === "") return "";
  const n = Number(rate) * 100;
  return Number.isFinite(n) ? `${+n.toFixed(4)}%` : "";
}

/** A line worked out: what it is called, on what, how much, and what is wrong with it as typed (the API's words). */
export interface WorkedLine {
  key: number;
  taxRateId: string | null;
  name: string;
  rate: string | null;
  /** What it is worked out on: typed, or the document's lines before VAT; null when a line with no tax names none. */
  base: Scaled | null;
  /** What the tax's rate gives on that: offered again once another amount is typed. Null with no tax named. */
  usual: Scaled | null;
  amount: Scaled;
  /** Nothing typed and nothing to work out yet: left out of the save, as a line with nothing in it is. */
  blank: boolean;
  problem: string | null;
  /** The field the problem is in. */
  at: "base" | "amount" | null;
}

/**
 * One line worked out. The base is the one typed, or with a tax named the document's (`documentBase`: its lines before
 * VAT, what is not a purchase left out); the amount is the one typed, or the tax's rate on the base.
 */
export function workLine(line: WithheldLine, taxes: WithholdingTax[], documentBase: Scaled): WorkedLine {
  const tax = taxes.find((t) => t.id === line.taxRateId) ?? null;
  let problem: string | null = null;
  let at: WorkedLine["at"] = null;
  let base: Scaled | null = tax && documentBase > 0n ? documentBase : null;
  if (typed(line.base)) {
    const v = plain(line.base);
    if (AMOUNT.test(v) && parse(v) > 0n) base = parse(v);
    else {
      base = null;
      problem = "Enter what the tax is worked out on as an amount above zero, such as 2,000.00.";
      at = "base";
    }
  }
  const usual = tax && base !== null ? withheldAt(base, tax.rate) : null;
  let amount = usual ?? 0n;
  if (typed(line.amount)) {
    const v = plain(line.amount);
    amount = AMOUNT.test(v) ? parse(v) : 0n;
    if (problem === null && /^-/.test(v)) [problem, at] = ["The tax withheld is never below zero.", "amount"];
    else if (problem === null && !AMOUNT.test(v)) [problem, at] = ["Enter the tax withheld as an amount with up to 2 decimal places, such as 60.00.", "amount"];
  }
  const blank = problem === null && !typed(line.base) && !typed(line.amount) && amount === 0n;
  if (problem === null && !blank && amount <= 0n) [problem, at] = ["Enter the tax withheld, above zero, or remove the line.", "amount"];
  if (problem === null && base !== null && amount >= base) [problem, at] = ["The tax withheld is less than the amount it is worked out on.", "amount"];
  return { key: line.key, taxRateId: tax?.id ?? null, name: tax?.name ?? PLAIN, rate: tax?.rate ?? null, base, usual, amount, blank, problem, at };
}

/**
 * What is wrong with the whole of the tax withheld, in the API's words, or null: less than the total (the rest is what
 * moved through the money account), and none from a supplier with a withholding exemption certificate.
 */
export function withheldProblem(kind: SpotKind, amount: Scaled, total: Scaled, exempt = false): string | null {
  if (amount <= 0n) return null;
  if (kind === "expense" && exempt) return "This supplier holds a withholding exemption certificate: no tax is withheld.";
  if (amount >= total) {
    return kind === "expense"
      ? "The tax withheld is less than the total: the rest is what the supplier is paid."
      : "The tax withheld is less than the total: the rest is what the customer paid you.";
  }
  return null;
}

/** The lines of a form worked out together: each line, what they add up to, and what is wrong with the whole. */
export interface WorkedWithholding {
  lines: WorkedLine[];
  /** The lines to save: every line but the blank ones. */
  kept: WorkedLine[];
  /** What they add up to; a line that is wrong counts for nothing until it is put right. */
  amount: Scaled;
  problem: string | null;
  /** Something is to be put right before it saves: a line, or the whole. */
  wrong: boolean;
}

export function workWithholding(kind: SpotKind, lines: WithheldLine[], taxes: WithholdingTax[], documentBase: Scaled, total: Scaled, exempt = false): WorkedWithholding {
  const worked = lines.map((l) => workLine(l, taxes, documentBase));
  const kept = worked.filter((l) => !l.blank);
  const amount = kept.reduce((sum, l) => (l.problem === null ? sum + l.amount : sum), 0n);
  const problem = kept.length > MAX_LINES ? `A document takes up to ${MAX_LINES} withholding lines.` : withheldProblem(kind, amount, total, exempt);
  return { lines: worked, kept, amount, problem, wrong: problem !== null || worked.some((l) => l.problem !== null) };
}

/** What the form sends (`withholdings`): each line's tax, what it is worked out on and the amount, as plain decimals. */
export function withholdingsJson(work: WorkedWithholding, lines: WithheldLine[]): string {
  return JSON.stringify(work.kept.map((w) => {
    const l = lines.find((x) => x.key === w.key);
    return {
      tax_rate_id: w.taxRateId,
      // A figure the API would refuse goes as typed, so it says why in its own words.
      base: w.base !== null ? toString(w.base) : l && typed(l.base) ? plain(l.base) : null,
      amount: w.amount > 0n ? toString(w.amount) : l && typed(l.amount) ? plain(l.amount) : "0",
    };
  }));
}

/** What the totals show (components/DocumentTotals): a row for each line under the Subtotal, and after the Total what moved. */
export interface WithheldFigures {
  rows: { key: string; name: string; base: Scaled | null; amount: Scaled }[];
  amount: Scaled;
  rest: { label: string; amount: Scaled };
}

/** The rows of the lines given, against the document's total. Null when nothing is withheld. */
export function withheldRows(kind: SpotKind, lines: { key?: string | number; name: string; base: Scaled | null; amount: Scaled }[], total: Scaled): WithheldFigures | null {
  const rows = lines.filter((l) => l.amount > 0n).map((l, i) => ({ key: String(l.key ?? i + 1), name: l.name, base: l.base, amount: l.amount }));
  const amount = rows.reduce((sum, r) => sum + r.amount, 0n);
  return amount > 0n ? { rows, amount, rest: { label: WITHHELD[kind].rest, amount: total - amount } } : null;
}

/** A saved document's rows: its lines, or for an amount saved before lines were kept, one row, "Tax withheld". */
export function savedWithheld(kind: SpotKind, doc: { total: string; withholding?: string | null; withholdings?: SavedWithholding[] | null }): WithheldFigures | null {
  const whole = parse(doc.withholding ?? "0");
  if (whole <= 0n) return null;
  const lines = (doc.withholdings ?? []).map((l, i) => ({ key: l.line_no ?? i + 1, name: l.name || PLAIN, base: l.base === null ? null : parse(l.base), amount: parse(l.amount) }));
  return withheldRows(kind, lines.length > 0 ? lines : [{ name: PLAIN, base: null, amount: whole }], parse(doc.total));
}

/**
 * A saved document's lines, for its form. A line's amount follows its tax again when it is what the rate gives, and its
 * base follows the document when it is the document's (`documentBase`), so changing the lines changes it with them; any
 * other figure stays as it was typed. An amount saved before lines were kept is one line with no tax named.
 */
export function linesOfSaved(doc: { withholding?: string | null; withholdings?: SavedWithholding[] | null }, documentBase: Scaled | null = null): WithheldLine[] {
  const saved = doc.withholdings ?? [];
  if (saved.length === 0) {
    return doc.withholding && parse(doc.withholding) > 0n ? [{ key: 1, taxRateId: "", base: null, amount: groupAmount(doc.withholding) }] : [];
  }
  return saved.map((l, i) => {
    const base = l.base === null ? null : parse(l.base);
    const follows = l.tax_rate_id !== null && base !== null && withheldAt(base, l.rate) === parse(l.amount);
    return {
      key: i + 1,
      taxRateId: l.tax_rate_id ?? "",
      base: base === null || (l.tax_rate_id !== null && base === documentBase) ? null : groupAmount(l.base),
      amount: follows ? null : groupAmount(l.amount),
    };
  });
}

/**
 * The line the country's rule suggests: its tax among the company's (by code, else by rate), on the parts of the
 * document above their thresholds (`on`), for the amount suggested. Left to follow the document where it would give the
 * same figures; otherwise the figures are set as typed.
 */
export function suggestedLine(key: number, rule: { code: string | null; rate: string | null }, taxes: WithholdingTax[], on: Scaled, amount: Scaled, documentBase: Scaled): WithheldLine {
  const tax = taxes.find((t) => rule.code !== null && t.code === rule.code) ?? taxes.find((t) => rule.rate !== null && Number(t.rate) === Number(rule.rate));
  const exact = tax !== undefined && withheldAt(on, tax.rate) === amount;
  return {
    key,
    taxRateId: tax?.id ?? "",
    base: tax !== undefined && on === documentBase ? null : groupAmount(toString(on)),
    amount: exact ? null : groupAmount(toString(amount)),
  };
}

/** A document line as the basis needs it: its amount before tax after the document's discount, and what it is. */
export interface BasisLine {
  subtotal: Scaled;
  /** A product that is goods (stock, non-stock, a bundle), or with no product a line on stock, cost of sales or a fixed asset. */
  goods: boolean;
  /** False for an expense's line that is not a purchase (a loan repaid, tax paid to the authority): outside the base. */
  purchased: boolean;
}

export const GOODS_ITEM_TYPES = ["inventory", "non_inventory", "bundle"];
export const GOODS_ACCOUNT_SUBTYPES = ["inventory", "cogs", "fixed_asset"];

/** Whether a line is goods for the thresholds, as the API's WithholdingBase decides. */
export const isGoods = (itemType: string | null | undefined, accountSubtype: string | null | undefined): boolean =>
  itemType ? GOODS_ITEM_TYPES.includes(itemType) : GOODS_ACCOUNT_SUBTYPES.includes(accountSubtype ?? "");

/**
 * What the tax is worked out on, as goods and services (the API's WithholdingBase::ofDocuments): the subtotal less what
 * is not a purchase, never below zero; the goods part at most that.
 */
export function documentBasis(lines: BasisLine[]): WithholdingBasis {
  let all = 0n;
  let other = 0n;
  let goods = 0n;
  for (const l of lines) {
    all += l.subtotal;
    if (!l.purchased) other += l.subtotal;
    else if (l.goods) goods += l.subtotal;
  }
  const base = all - other < 0n ? 0n : all - other;
  const g = goods > base ? base : goods;
  return { goods: toString(g), services: toString(base - g) };
}
