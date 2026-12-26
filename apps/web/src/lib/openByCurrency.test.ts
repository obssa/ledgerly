import { describe, expect, it } from "vitest";
import type { OpenInCurrency } from "./api";
import { balanceRows, documentsHref, nothingInBase, nothingInBaseText, openOrders, openText, payHref, showsCurrencies } from "./openByCurrency";

const none = { count: 0, amount: "0.00" };
const row = (currency: string, over: Partial<OpenInCurrency> = {}): OpenInCurrency => ({
  currency, owed: { ...none, by_journal: 0 }, credits: { ...none, by_journal: 0 }, net: "0.00", quotes: none, orders: none, ...over,
});
const id = "0198a7c2-5d1e-7b3a-9f10-2c4e6a8b0d12";

describe("what is open in each currency", () => {
  const etb = row("ETB", { owed: { count: 1, amount: "1000.00", by_journal: 0 }, net: "1000.00" });
  const usd = row("USD", { owed: { count: 2, amount: "1200.00", by_journal: 0 }, credits: { count: 1, amount: "100.00", by_journal: 0 }, net: "1100.00",
    quotes: { count: 2, amount: "550.00" }, orders: { count: 1, amount: "600.00" } });
  const quotesOnly = row("EUR", { quotes: { count: 1, amount: "80.00" } });

  it("lists the currencies with something owed or waiting, and shows them one by one only when one is not the company's", () => {
    expect(balanceRows([etb, usd, quotesOnly]).map((r) => r.currency)).toEqual(["ETB", "USD"]);
    expect(balanceRows(undefined)).toEqual([]);
    expect(showsCurrencies([etb], "ETB")).toBe(false);
    expect(showsCurrencies([etb, usd], "ETB")).toBe(true);
  });

  it("says first when nothing is open in the company's currency but something is in another", () => {
    expect(nothingInBase([usd], "ETB")).toBe(true);
    expect(nothingInBase([etb, usd], "ETB")).toBe(false);
    expect(nothingInBase([], "ETB")).toBe(false);
    expect(nothingInBase([usd], "")).toBe(false);   // the company's currency not known: nothing to say
    const plain = row("USD", { owed: { count: 2, amount: "1200.00", by_journal: 0 } });
    expect(nothingInBaseText([plain], "ETB", "receivable")).toBe("Nothing open in ETB. Open in USD: 2 invoices, USD 1,200.00.");
    expect(nothingInBaseText([plain, row("EUR", { owed: { count: 1, amount: "300.00", by_journal: 0 } })], "ETB", "payable"))
      .toBe("Nothing open in ETB. Open in USD: 2 bills, USD 1,200.00; in EUR: 1 bill, EUR 300.00.");
  });

  it("says what is open and how many, amounts owed by journal and what is not applied included", () => {
    expect(openText(usd, "receivable")).toBe("2 invoices, USD 1,200.00, less USD 100.00 not applied");
    expect(openText(row("ETB", { owed: { count: 2, amount: "1250.00", by_journal: 1 } }), "payable")).toBe("1 bill and 1 amount owed by journal, ETB 1,250.00");
    expect(openText(row("ETB", { owed: { count: 2, amount: "50.00", by_journal: 2 } }), "receivable")).toBe("2 amounts owed by journal, ETB 50.00");
    expect(openText(row("USD", { credits: { count: 1, amount: "100.00", by_journal: 0 } }), "receivable")).toBe("USD 100.00 not applied");
  });

  it("leads to the payment form on the currency and to the name's open documents in it", () => {
    expect(payHref("receivable", id, "USD")).toBe(`/payments/new?customer=${id}&currency=USD`);
    expect(payHref("payable", id, "USD")).toBe(`/payments-made/new?supplier=${id}&currency=USD`);
    expect(documentsHref("receivable", id, "USD")).toBe(`/invoices?customer=${id}&currency=USD&open=1`);
    expect(documentsHref("payable", id, "EUR")).toBe(`/bills?supplier=${id}&currency=EUR&open=1`);
  });

  it("lists live quotes and open orders per currency, each with its list, and nothing when there are none", () => {
    expect(openOrders([etb, usd, quotesOnly], "receivable", id)).toEqual([
      { currency: "USD", items: [
        { label: "2 quotes, USD 550.00", href: `/quotes?customer=${id}&currency=USD` },
        { label: "1 sales order, USD 600.00", href: `/sales-orders?customer=${id}&currency=USD` },
      ] },
      { currency: "EUR", items: [{ label: "1 quote, EUR 80.00", href: `/quotes?customer=${id}&currency=EUR` }] },
    ]);
    expect(openOrders([usd], "payable", id)).toEqual([   // a supplier has no quotes
      { currency: "USD", items: [{ label: "1 purchase order, USD 600.00", href: `/purchase-orders?supplier=${id}&currency=USD` }] },
    ]);
    expect(openOrders([etb], "receivable", id)).toEqual([]);
    expect(openOrders(undefined, "payable", id)).toEqual([]);
  });
});
