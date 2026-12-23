import type { PostingPreview, PostingPreviewAccount } from "@/lib/api";
import { parse, type Scaled } from "@/lib/decimal";
import { abs, amount, listOf, said, type Explanation, type Part, type Sentence } from "./words";

/**
 * "What will this do to my books?" (the assistant, step 11) in words: the journal a draft would post, said as what it
 * changes ("Customers owe you 11,500.00 more. Income goes up by 10,000.00, in Sales. VAT you owe goes up by 1,500.00").
 * Each account's lines are netted first, so a figure said is the account's whole movement in the preview. Amounts are
 * the company's own currency, as the entry is.
 */

/** What an account is, in the words a business owner uses; null for an account said by its name. */
type Kind = "receivable" | "payable" | "money" | "stock" | "vat_owed" | "vat_claim" | "wht_claim" | "wht_owed" | "income" | "cost" | null;

function kindOf(a: PostingPreviewAccount | null): Kind {
  if (!a) return null;
  switch (a.system_key) {
    case "accounts_receivable": return "receivable";
    case "accounts_payable": return "payable";
    case "bank": case "cash_on_hand": case "undeposited_funds": return "money";
    case "inventory": return "stock";
    case "vat_payable": return "vat_owed";
    case "vat_receivable": return "vat_claim";
    case "withholding_receivable": return "wht_claim";
    case "withholding_payable": return "wht_owed";
  }
  if (a.subtype === "receivable") return "receivable";
  if (a.subtype === "payable") return "payable";
  if (a.subtype === "bank" || a.subtype === "cash" || a.subtype === "mobile_money") return "money";
  if (a.subtype === "inventory") return "stock";
  if (a.type === "income") return "income";
  if (a.type === "expense") return "cost";
  return null;
}

interface Moved { account: PostingPreviewAccount | null; kind: Kind; /** Debit less credit. */ net: Scaled; estimate: boolean }

/** Up for an increase of the account's own side: debit for assets and costs, credit for the rest. */
const debitSide = (a: PostingPreviewAccount | null) => !a || a.type === "asset" || a.type === "expense";
const nameOf = (a: PostingPreviewAccount | null) => a?.name ?? "An account";

export function explainPosting(o: { preview: PostingPreview; /** What the person presses to post it. */ action: "approve" | "post" }): Explanation {
  const p = o.preview;
  const report = "What this does to your books";
  if (!p.ready) return { report, sentences: [] };

  // Each account once, in the order it first appears.
  const byAccount = new Map<string, Moved>();
  p.lines.forEach((l, i) => {
    const key = l.account?.id ?? `line-${i}`;
    const m = byAccount.get(key) ?? { account: l.account, kind: kindOf(l.account), net: 0n, estimate: false };
    m.net += parse(l.debit) - parse(l.credit);
    m.estimate = m.estimate || l.estimate;
    byAccount.set(key, m);
  });
  const moved = [...byAccount.values()].filter((m) => m.net !== 0n);
  const up = (m: Moved) => (debitSide(m.account) ? m.net > 0n : m.net < 0n);
  const out: Sentence[] = [];
  const of = (kind: Kind) => moved.filter((m) => m.kind === kind);

  // Who owes whom first, then income and costs, then tax, money and stock, then anything else.
  for (const m of of("receivable")) out.push(said("Customers owe you ", amount(abs(m.net)), up(m) ? " more" : " less"));
  for (const m of of("payable")) out.push(said("You owe suppliers ", amount(abs(m.net)), up(m) ? " more" : " less"));

  const group = (kind: "income" | "cost", label: string) => {
    const rows = of(kind);
    if (!rows.length) return;
    const total = rows.reduce((s, m) => s + (up(m) ? abs(m.net) : -abs(m.net)), 0n);
    const where: Part[] = rows.length === 1
      ? [", in ", nameOf(rows[0].account)]
      : [": ", ...listOf(rows.map((m) => [`${nameOf(m.account)} `, amount(abs(m.net)), ...(up(m) ? [] : [" less"])]))];
    const verb = kind === "cost" ? "go" : "goes";
    out.push(said(`${label} ${verb} ${total < 0n ? "down" : "up"} by `, amount(abs(total)), where));
  };
  group("income", "Income");
  group("cost", "Costs");

  const tax: [Kind, string][] = [["vat_owed", "VAT you owe"], ["vat_claim", "VAT you can claim back"], ["wht_claim", "Withholding tax you can claim back"], ["wht_owed", "Withholding tax you must pay over"]];
  for (const [kind, label] of tax) for (const m of of(kind)) out.push(said(`${label} goes ${up(m) ? "up" : "down"} by `, amount(abs(m.net))));

  for (const m of of("money")) out.push(said(amount(abs(m.net)), up(m) ? ` goes into ${nameOf(m.account)}` : ` comes out of ${nameOf(m.account)}`));
  for (const m of of("stock")) out.push(said("Stock on hand goes ", up(m) ? "up" : "down", " by ", amount(abs(m.net))));
  for (const m of of(null)) out.push(said(`${nameOf(m.account)} goes ${up(m) ? "up" : "down"} by `, amount(abs(m.net))));

  if (p.document_currency && p.document_currency !== p.currency) {
    out.push(said(`The document is in ${p.document_currency}; these amounts are in ${p.currency}, at its rate of ${p.fx_rate}`));
  }
  if (p.estimate) out.push(said("The cost of the goods is an estimate, at today's average cost: it is fixed when the stock leaves, on ", o.action === "approve" ? "approval" : "posting"));
  out.push(said(`Nothing has been saved: this is what ${o.action === "approve" ? "approving" : "posting"} it would do today`));
  return { report, sentences: out };
}
