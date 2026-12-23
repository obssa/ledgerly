import { describe, expect, it } from "vitest";
import type { PostingPreview, PostingPreviewAccount } from "@/lib/api";
import { explainPosting } from "./posting";
import { plainText } from "./words";

const acct = (code: string, name: string, type: PostingPreviewAccount["type"], system_key: string | null = null, subtype: string | null = null): PostingPreviewAccount =>
  ({ id: `id-${code}`, code, name, type, subtype, system_key });
const AR = acct("1200", "Accounts receivable", "asset", "accounts_receivable", "receivable");
const AP = acct("2000", "Accounts payable", "liability", "accounts_payable", "payable");
const SALES = acct("4000", "Sales", "income", "sales", "sales");
const SERVICE = acct("4100", "Service income", "income", "service_income", "sales");
const VAT_OUT = acct("2200", "VAT payable", "liability", "vat_payable", "tax_payable");
const VAT_IN = acct("1400", "VAT receivable", "asset", "vat_receivable", "tax_receivable");
const COGS = acct("5000", "Cost of goods sold", "expense", "cogs", "cogs");
const STOCK = acct("1300", "Inventory", "asset", "inventory", "inventory");
const FUEL = acct("6120", "Fuel", "expense", null, "operating");
const CASH = acct("1010", "Cash on hand", "asset", "cash_on_hand", "cash");
const LOAN = acct("2500", "Bank loan", "liability", null, "loan");

const line = (account: PostingPreviewAccount, debit: string, credit: string, estimate = false) => ({ account, debit, credit, description: null, estimate });
const preview = (lines: PostingPreview["lines"], more: Partial<PostingPreview> = {}): PostingPreview => ({
  ready: true, problem: null, currency: "ETB", document_currency: "ETB", fx_rate: "1.000000", lines, debit: "0.00", credit: "0.00",
  estimate: lines.some((l) => l.estimate), ...more,
});
const words = (p: PostingPreview, action: "approve" | "post" = "approve") => explainPosting({ preview: p, action }).sentences.map(plainText);

describe("what will this do to my books: an entry in words", () => {
  it("says a stock sale on credit: who owes, the income, the VAT, and the cost of goods as an estimate", () => {
    const p = preview([
      line(AR, "2645.00", "0.00"), line(SALES, "0.00", "2300.00"), line(VAT_OUT, "0.00", "345.00"),
      line(COGS, "100.00", "0.00", true), line(STOCK, "0.00", "100.00", true),
    ]);
    expect(words(p)).toEqual([
      "Customers owe you 2,645.00 more.",
      "Income goes up by 2,300.00, in Sales.",
      "Costs go up by 100.00, in Cost of goods sold.",
      "VAT you owe goes up by 345.00.",
      "Stock on hand goes down by 100.00.",
      "The cost of the goods is an estimate, at today's average cost: it is fixed when the stock leaves, on approval.",
      "Nothing has been saved: this is what approving it would do today.",
    ]);
  });

  it("nets an account's lines and lists each income account when there are several", () => {
    const p = preview([line(AR, "1150.00", "0.00"), line(SALES, "0.00", "600.00"), line(SALES, "0.00", "200.00"), line(SERVICE, "0.00", "200.00"), line(VAT_OUT, "0.00", "150.00")]);
    expect(words(p)[1]).toBe("Income goes up by 1,000.00: Sales 800.00 and Service income 200.00.");
  });

  it("says a bill, an expense paid in cash and a credit note the right way round", () => {
    expect(words(preview([line(FUEL, "400.00", "0.00"), line(VAT_IN, "60.00", "0.00"), line(AP, "0.00", "460.00")]))).toEqual([
      "You owe suppliers 460.00 more.",
      "Costs go up by 400.00, in Fuel.",
      "VAT you can claim back goes up by 60.00.",
      "Nothing has been saved: this is what approving it would do today.",
    ]);
    expect(words(preview([line(FUEL, "300.00", "0.00"), line(CASH, "0.00", "300.00")]), "post")).toEqual([
      "Costs go up by 300.00, in Fuel.",
      "300.00 comes out of Cash on hand.",
      "Nothing has been saved: this is what posting it would do today.",
    ]);
    expect(words(preview([line(SALES, "500.00", "0.00"), line(VAT_OUT, "75.00", "0.00"), line(AR, "0.00", "575.00")])).slice(0, 3)).toEqual([
      "Customers owe you 575.00 less.",
      "Income goes down by 500.00, in Sales.",
      "VAT you owe goes down by 75.00.",
    ]);
  });

  it("names an account it has no words for, and says the rate of a foreign document", () => {
    const p = preview([line(CASH, "1000.00", "0.00"), line(LOAN, "0.00", "1000.00")], { document_currency: "USD", fx_rate: "56.500000" });
    expect(words(p)).toEqual([
      "1,000.00 goes into Cash on hand.",
      "Bank loan goes up by 1,000.00.",
      "The document is in USD; these amounts are in ETB, at its rate of 56.500000.",
      "Nothing has been saved: this is what approving it would do today.",
    ]);
  });

  it("says nothing of a draft that could not be posted: the page shows the problem", () => {
    expect(words(preview([], { ready: false, problem: "Choose a customer first." }))).toEqual([]);
  });
});
