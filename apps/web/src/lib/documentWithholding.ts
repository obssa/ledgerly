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
 *
 * 180: a bill and an invoice carry it the same way, on the document's date: the payable or the receivable, and what is
 * due, are the total less the tax withheld. A credit note or a supplier credit gives back its part of what the document
 * it corrects withheld, worked out by the API (creditWithholding() shows it before it is saved).
 *
 * It may also be typed as a line of the bill or the expense itself: withholding payable, below zero (2 Jan 2027,
 * lib/purchaseAccounts typedWithheld). It counts as any other tax withheld, under the line's own description, and goes
 * to the API among the lines, which keeps it here; the form shows it again as the line it was typed as (wasTyped).
 */

export type WithheldKind = "expense" | "sales_receipt" | "bill" | "invoice" | "credit_note" | "vendor_credit";

/** The words of each: whose tax it is, the row after the total, the certificate, and the posting's withholding line. */
export const WITHHELD: Record<WithheldKind, { label: string; says: string; rest: string; certificate: string; certificateHint: string; posting: string }> = {
  expense: {
    label: "Tax withheld from the supplier",
    says: "It is owed to the tax authority, and the supplier is paid the rest.",
    rest: "Paid to the supplier",
    certificate: "Withholding receipt number",
    certificateHint: "The receipt given to the supplier",
    posting: "Cr Withholding tax payable",
  },
  sales_receipt: {
    label: "Tax withheld by the customer",
    says: "It is claimed back against profit tax, and the rest is what came in.",
    rest: "Received",
    certificate: "Their certificate number",
    certificateHint: "Keep the certificate: it backs the credit against profit tax",
    posting: "Dr Withholding tax receivable",
  },
  bill: {
    label: "Tax withheld from the supplier",
    says: "It is owed to the tax authority from the bill's date, and the supplier is owed the rest.",
    rest: "Owed to the supplier",
    certificate: "Withholding receipt number",
    certificateHint: "The receipt given to the supplier",
    posting: "Cr Withholding tax payable",
  },
  invoice: {
    label: "Tax the customer withholds",
    says: "It is claimed back against profit tax from the invoice's date, and the customer owes the rest.",
    rest: "Due from the customer",
    certificate: "Their certificate number",
    certificateHint: "Keep the certificate: it backs the credit against profit tax",
    posting: "Dr Withholding tax receivable",
  },
  credit_note: {
    label: "Tax withheld given back",
    says: "The credit gives back its part of the tax withheld on the invoice.",
    rest: "Credit to the customer",
    certificate: "",
    certificateHint: "",
    posting: "Cr Withholding tax receivable",
  },
  vendor_credit: {
    label: "Tax withheld given back",
    says: "The credit gives back its part of the tax withheld on the bill.",
    rest: "Credit from the supplier",
    certificate: "",
    certificateHint: "",
    posting: "Dr Withholding tax payable",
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

/** Tax withheld typed as a line of the bill or the expense: what it says, the account's name, and the amount without its minus. */
export interface TypedWithholding { key: number; description: string; account: string; amount: Scaled }

/** What a typed one is called, as the API names it: its description, or the account's name when it says nothing of its own. */
export const typedName = (l: { description: string; account: string }): string => {
  const said = l.description.trim().slice(0, 120).trim();
  return said === "" || said === PLAIN ? l.account : said;
};

/** Whether a saved line of withholding was typed as a line of the document (the API's isTyped): no tax named, and a name of its own. */
export const wasTyped = (l: { tax_rate_id: string | null; name: string }): boolean => l.tax_rate_id === null && l.name !== "" && l.name !== PLAIN;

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
  /** Typed as a line of the document: its key there, below zero so it is never one of the withholding lines' own. */
  typed?: true;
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
export function withheldProblem(kind: WithheldKind, amount: Scaled, total: Scaled, exempt = false): string | null {
  if (amount <= 0n) return null;
  if ((kind === "expense" || kind === "bill") && exempt) return "This supplier holds a withholding exemption certificate: no tax is withheld.";
  if (amount >= total) {
    const rest = kind === "expense" ? "the supplier is paid." : kind === "bill" ? "is owed to the supplier." : kind === "invoice" ? "the customer owes you." : "the customer paid you.";
    return `The tax withheld is less than the total: the rest is what ${rest}`;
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

/** Said when tax withheld is the only thing on a bill or an expense, in the API's words. */
export const NOTHING_BOUGHT = "Add the line the tax is withheld from: tax withheld is taken off what is bought.";

/** `typedLines`: the tax withheld typed as lines of the document, after the ones added with Add withholding, as the API keeps them. */
export function workWithholding(kind: WithheldKind, lines: WithheldLine[], taxes: WithholdingTax[], documentBase: Scaled, total: Scaled, exempt = false, typedLines: TypedWithholding[] = []): WorkedWithholding {
  const worked = lines.map((l) => workLine(l, taxes, documentBase));
  const kept = [...worked.filter((l) => !l.blank), ...typedLines.map((l): WorkedLine => ({
    key: -l.key, taxRateId: null, name: typedName(l), rate: null, base: null, usual: null, amount: l.amount, blank: false, problem: null, at: null, typed: true }))];
  const amount = kept.reduce((sum, l) => (l.problem === null ? sum + l.amount : sum), 0n);
  const problem = typedLines.length > 0 && total === 0n ? NOTHING_BOUGHT
    : kept.length > MAX_LINES ? `A document takes up to ${MAX_LINES} withholding lines.` : withheldProblem(kind, amount, total, exempt);
  return { lines: worked, kept, amount, problem, wrong: problem !== null || worked.some((l) => l.problem !== null) };
}

/** What the form sends (`withholdings`): each line's tax, what it is worked out on and the amount, as plain decimals. One typed as a line goes among the lines. */
export function withholdingsJson(work: WorkedWithholding, lines: WithheldLine[]): string {
  return JSON.stringify(work.kept.filter((w) => !w.typed).map((w) => {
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
export function withheldRows(kind: WithheldKind, lines: { key?: string | number; name: string; base: Scaled | null; amount: Scaled }[], total: Scaled): WithheldFigures | null {
  const rows = lines.filter((l) => l.amount > 0n).map((l, i) => ({ key: String(l.key ?? i + 1), name: l.name, base: l.base, amount: l.amount }));
  const amount = rows.reduce((sum, r) => sum + r.amount, 0n);
  return amount > 0n ? { rows, amount, rest: { label: WITHHELD[kind].rest, amount: total - amount } } : null;
}

/** A saved document's lines as its certificate lists them when there is more than one (components/WithholdingCertificate). */
export function certificateLines(lines: SavedWithholding[] | null | undefined): { key: string; name: string; rate: string | null; base: Scaled | null; amount: Scaled }[] {
  return (lines ?? []).map((l, i) => ({ key: String(l.line_no ?? i + 1), name: l.name || PLAIN, rate: l.rate ?? null, base: l.base === null ? null : parse(l.base), amount: parse(l.amount) }));
}

/** A saved document's rows: its lines, or for an amount saved before lines were kept, one row, "Tax withheld". */
export function savedWithheld(kind: WithheldKind, doc: { total: string; withholding?: string | null; withholdings?: SavedWithholding[] | null }): WithheldFigures | null {
  const whole = parse(doc.withholding ?? "0");
  if (whole <= 0n) return null;
  const lines = (doc.withholdings ?? []).map((l, i) => ({ key: l.line_no ?? i + 1, name: l.name || PLAIN, base: l.base === null ? null : parse(l.base), amount: parse(l.amount) }));
  return withheldRows(kind, lines.length > 0 ? lines : [{ name: PLAIN, base: null, amount: whole }], parse(doc.total));
}

/**
 * 180: what a credit of `total` gives back of the tax withheld on the document it corrects: that document's lines in
 * proportion to the part of its total credited, each rounded to the cent (half a cent up). Never more than is left after
 * its other credits (`so`), and all that is left when this credit takes the last of the total and every credit before
 * it gave its part back (`without` is nothing). The API works out the same (DocumentWithholding::inProportion) when
 * the credit is saved; this shows it on the form first.
 */
export function creditWithholding(
  original: { total: string; withholding?: string | null; withholdings?: SavedWithholding[] | null },
  total: Scaled,
  so: { withholding: string; total: string; without?: string | null } | null = null,
): { name: string; base: Scaled | null; amount: Scaled }[] {
  const kept = parse(original.withholding ?? "0");
  const whole = parse(original.total);
  if (kept <= 0n || whole <= 0n || total <= 0n) return [];
  const given = parse(so?.withholding ?? "0");
  const credited = parse(so?.total ?? "0");
  const left = kept - given;
  if (left <= 0n) return [];
  const part = (of: Scaled) => (of * total * 2n + whole) / (whole * 2n);
  const source = (original.withholdings ?? []).length > 0
    ? (original.withholdings ?? []).map((l) => ({ name: l.name || PLAIN, base: l.base === null ? null : part(parse(l.base)), amount: part(parse(l.amount)) }))
    : [{ name: PLAIN, base: null as Scaled | null, amount: part(kept) }];
  let rows = source.filter((r) => r.amount > 0n);
  const sum = rows.reduce((t, r) => t + r.amount, 0n);
  const last = credited + total >= whole && parse(so?.without ?? "0") === 0n;
  const target = last || sum > left ? left : sum;
  let diff = target - sum;
  if (rows.length === 0 && target > 0n) {
    rows = [{ name: PLAIN, base: null, amount: target }];
    diff = 0n;
  }
  while (diff !== 0n && rows.length > 0) {
    const last = rows[rows.length - 1];
    const changed = last.amount + diff;
    if (changed > 0n) {
      rows[rows.length - 1] = { ...last, amount: changed };
      diff = 0n;
    } else {
      rows = rows.slice(0, -1);
      diff = changed;
    }
  }
  if (rows.length === 0 || rows.reduce((t, r) => t + r.amount, 0n) >= total) return [];
  return rows.map((r) => ({ ...r, base: r.base !== null && r.amount < r.base ? r.base : null }));
}

/** What the credit form is given about the tax withheld on the document it corrects (180). */
export interface CreditWithheld {
  original: { total: string; withholding?: string | null; withholdings?: SavedWithholding[] | null };
  /** What the document's other posted credits already gave back of it, credited of its total, and credited giving none of it back. */
  so: { withholding: string; total: string; without?: string | null } | null;
  /** Whether "Give back the tax withheld" starts ticked. */
  reverse: boolean;
}

/**
 * What the credit form needs (180), or null when the document withheld nothing or its credits already gave it all back.
 * A new credit starts ticked while the document still has something due (the API's reversedByDefault): once it is paid
 * in full the certificate usually stands. `own` is the credit being changed: it starts as it was saved, and a posted one
 * is left out of what the other credits gave back.
 */
export function creditWithheldOf(
  original: { total: string; amount_due?: string | null; withholding?: string | null; withholdings?: SavedWithholding[] | null; withholding_credited?: { withholding: string; total: string; without?: string | null } | null },
  own: { withholding?: string | null; total: string; posted: boolean } | null = null,
): CreditWithheld | null {
  const kept = parse(original.withholding ?? "0");
  if (kept <= 0n) return null;
  const least = (v: Scaled) => (v < 0n ? 0n : v);
  let given = parse(original.withholding_credited?.withholding ?? "0");
  let credited = parse(original.withholding_credited?.total ?? "0");
  let without = parse(original.withholding_credited?.without ?? "0");
  if (own?.posted) {
    given = least(given - parse(own.withholding ?? "0"));
    credited = least(credited - parse(own.total));
    if (parse(own.withholding ?? "0") <= 0n) without = least(without - parse(own.total));
  }
  if (kept - given <= 0n) return null;
  return {
    original: { total: original.total, withholding: original.withholding, withholdings: original.withholdings },
    so: { withholding: toString(given), total: toString(credited), without: toString(without) },
    reverse: own ? parse(own.withholding ?? "0") > 0n : parse(original.amount_due ?? "0") > 0n,
  };
}

/**
 * A saved document's lines, for its form. A line's amount follows its tax again when it is what the rate gives, and its
 * base follows the document when it is the document's (`documentBase`), so changing the lines changes it with them; any
 * other figure stays as it was typed. An amount saved before lines were kept is one line with no tax named. With
 * `typedApart`, those typed as lines of the document are left out: the form shows them among its lines.
 */
export function linesOfSaved(doc: { withholding?: string | null; withholdings?: SavedWithholding[] | null }, documentBase: Scaled | null = null, typedApart = false): WithheldLine[] {
  const saved = doc.withholdings ?? [];
  if (saved.length === 0) {
    return doc.withholding && parse(doc.withholding) > 0n ? [{ key: 1, taxRateId: "", base: null, amount: groupAmount(doc.withholding) }] : [];
  }
  return saved.filter((l) => !(typedApart && wasTyped(l))).map((l, i) => {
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

/**
 * What the certificate number of tax withheld is called on each side: a customer's certificate, or the receipt the
 * company gives a supplier. Kept here, in a plain module, because the document pages (rendered on the server) read it
 * as well as the pop-up: a value read out of a client component's file is not there on the server.
 */
export const CERTIFICATE_WORDS = {
  theirs: { title: "Their certificate number", label: "Their certificate number", enter: "Enter certificate number", change: "Change certificate number",
    why: "The customer's withholding certificate often arrives with their payment or after it." },
  ours: { title: "Withholding receipt number", label: "Withholding receipt number", enter: "Enter receipt number", change: "Change receipt number",
    why: "The number of the withholding receipt you give the supplier." },
} as const;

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
