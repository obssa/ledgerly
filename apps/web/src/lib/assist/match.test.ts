import { describe, expect, it } from "vitest";
import { fit, look, prepare, unitFor, type Named } from "./match";
import { understand } from "./parse";
import type { Understood } from "./intents";

const customers: Named[] = [
  { id: "c1", name: "Abebe Kebede", also: "0012345678" },
  { id: "c2", name: "Abebe Trading PLC" },
  { id: "c3", name: "Selam Bakery" },
  { id: "c4", name: "Nile Traders" },
  { id: "c5", name: "Hana" },
];
const suppliers: Named[] = [{ id: "s1", name: "Total Ethiopia" }, { id: "s2", name: "Ethio Telecom" }, { id: "s3", name: "Awash Supplies" }];
const items: Named[] = [
  { id: "i1", name: "Coffee beans", also: "CB-01" },
  { id: "i2", name: "Coffee cup" },
  { id: "i3", name: "Consulting" },
  { id: "i4", name: "Diesel" },
  { id: "i5", name: "Office chair" },
];
const accounts: Named[] = [{ id: "a1", name: "Rent expense", also: "6100" }, { id: "a2", name: "Cash on hand", also: "1000" }, { id: "a3", name: "Petty cash", also: "1010" }];

const names = (l: { choices: { name: string }[] }) => l.choices.map((c) => c.name);
const said = (text: string) => {
  const u: Understood = understand(text, { today: "2026-12-22", calendar: "gregorian", dateFormat: "DD/MM/YYYY" });
  if (u.kind !== "create") throw new Error(`not a new record: ${text}`);
  return u.said;
};

describe("how well a name fits what was said", () => {
  it("ranks the name as typed above a name that only holds it", () => {
    expect(fit("hana", customers[4])).toBe(4);
    expect(fit("Abebe Kebede", customers[0])).toBe(4);
    expect(fit("abebe", customers[0])).toBe(2);
    expect(fit("kebede abebe", customers[0])).toBe(3);
    expect(fit("abebe trad", customers[1])).toBe(2);
    expect(fit("selam bakrey", customers[2])).toBe(1);
    expect(fit("selam cafe", customers[2])).toBe(0);
    expect(fit("", customers[0])).toBe(0);
  });

  it("knows a customer by a tax number and a product or an account by its code, whole", () => {
    expect(fit("0012345678", customers[0])).toBe(4);
    expect(fit("00123", customers[0])).toBe(0);
    expect(fit("cb-01", items[0])).toBe(4);
    expect(fit("6100", accounts[0])).toBe(4);
  });

  it("does not take a short word for the beginning of a longer one, nor a slip in a short word", () => {
    expect(fit("to", suppliers[0])).toBe(0);
    expect(fit("totl", suppliers[0])).toBe(0);
    expect(fit("ethopia", suppliers[0])).toBe(1);
  });
});

describe("looking a name up", () => {
  it("is sure of the only one that fits, and of the one that is the name as typed", () => {
    expect(look("selam", customers)).toMatchObject({ sure: true, choices: [{ id: "c3", name: "Selam Bakery" }] });
    expect(look("hana", [...customers, { id: "c6", name: "Hana Trading" }])).toMatchObject({ sure: true, choices: [{ id: "c5" }, { id: "c6" }] });
  });

  it("is never sure between two that fit: both are given, for the person to choose", () => {
    const found = look("abebe", customers);
    expect(found.sure).toBe(false);
    expect(names(found)).toEqual(["Abebe Kebede", "Abebe Trading PLC"]);
    expect(found.choices[0].note).toBe("0012345678");
    const twice = look("Hana", [{ id: "x", name: "Hana" }, { id: "y", name: "Hana" }]);
    expect(twice.sure).toBe(false);
    expect(twice.choices).toHaveLength(2);
  });

  it("gives nothing when nothing fits, and at most five", () => {
    expect(look("zebra", customers)).toEqual({ said: "zebra", sure: false, choices: [] });
    expect(look("shop", Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, name: `Shop ${i}` }))).choices).toHaveLength(5);
  });
});

describe("what was said about a new record, looked up", () => {
  it("finds who it is for and each line's product", () => {
    const p = prepare(said("new invoice for Selam 5 bags of coffee beans at 1200 and 2 office chairs at 4,000"), { parties: customers, items });
    expect(p.party).toMatchObject({ sure: true, choices: [{ id: "c3" }] });
    expect(p.items.map((i) => i?.choices[0]?.id)).toEqual(["i1", "i5"]);
    expect(p.said.lines).toEqual([{ quantity: "5", unit: "bags", item: "coffee beans", price: "1200.00" }, { quantity: "2", item: "office chairs", price: "4000.00" }]);
  });

  it("asks which, for a name two customers share and a word two products share", () => {
    const p = prepare(said("invoice Abebe 3 coffee at 250"), { parties: customers, items });
    expect(p.party?.sure).toBe(false);
    expect(names(p.party!)).toEqual(["Abebe Kebede", "Abebe Trading PLC"]);
    expect(p.items[0]?.sure).toBe(false);
    expect(names(p.items[0]!)).toEqual(["Coffee beans", "Coffee cup"]);
  });

  it("splits a name that runs on into what the line is for", () => {
    const quote = prepare(said("quote selam coffee beans 5 bags"), { parties: customers, items });
    expect(quote.said.party).toBe("selam");
    expect(quote.party).toMatchObject({ sure: true, choices: [{ id: "c3" }] });
    expect(quote.said.lines).toEqual([{ quantity: "5", unit: "bags", item: "coffee beans" }]);
    expect(quote.items[0]).toMatchObject({ sure: true, choices: [{ id: "i1" }] });

    const bill = prepare(said("bill total diesel 200 litres at 78.5"), { parties: suppliers, items });
    expect(bill.said.party).toBe("total");
    expect(bill.party?.choices[0].id).toBe("s1");
    expect(bill.said.lines).toEqual([{ quantity: "200", unit: "litres", item: "diesel", price: "78.50" }]);
  });

  it("puts right a customer and a product said the other way round", () => {
    const p = prepare(said("invoice consulting 5000 for hana"), { parties: customers, items });
    expect(p.said.party).toBe("hana");
    expect(p.party).toMatchObject({ sure: true, choices: [{ id: "c5" }] });
    expect(p.said.lines).toEqual([{ price: "5000.00", item: "consulting" }]);
    expect(p.items[0]?.choices[0].id).toBe("i3");
    // The usual way round is left as said.
    const usual = prepare(said("invoice Hana 5000 for consulting"), { parties: customers, items });
    expect(usual.said.party).toBe("Hana");
    expect(usual.said.lines).toEqual([{ price: "5000.00", item: "consulting" }]);
  });

  it("leaves a name nobody has as it was said, with nothing found", () => {
    const p = prepare(said("invoice Zebra Works 2 office chairs at 4000"), { parties: customers, items });
    expect(p.said.party).toBe("Zebra Works");
    expect(p.party).toEqual({ said: "Zebra Works", sure: false, choices: [] });
    expect(p.items[0]?.choices[0].id).toBe("i5");
  });

  it("finds a journal's accounts by name or by code", () => {
    const p = prepare(said("journal entry: debit rent 5,000 credit 1000 5,000 for November rent"), { accounts });
    expect(p.accounts.map((a) => a.choices[0]?.id)).toEqual(["a1", "a2"]);
    expect(p.accounts.every((a) => a.sure)).toBe(true);
    const cash = prepare(said("debit rent 500 credit cash 500"), { accounts });
    expect(cash.accounts[1].sure).toBe(false);
    expect(names(cash.accounts[1])).toEqual(["Cash on hand", "Petty cash"]);
  });

  it("puts a bill line on an accrual or a loan, as well as an expense", () => {
    // What a bill line may go to (namesOf("categories")): the expenses and the balance sheet accounts a bill accepts.
    const categories: Named[] = [{ id: "e1", name: "Rent expense", also: "6100" }, { id: "e2", name: "Telephone and internet", also: "6300" },
      { id: "l1", name: "Accrued expenses", also: "2100" }, { id: "l2", name: "Loans", also: "2500" }, { id: "q1", name: "Owner drawings", also: "3300" }];
    const accrued = prepare(said("bill from Ethio Telecom 25,000 to accrued expenses"), { parties: suppliers, items, categories });
    expect(accrued.party?.choices[0].id).toBe("s2");
    expect(accrued.categories[0]?.choices[0].id).toBe("l1");
    expect(accrued.said.lines).toEqual([{ price: "25000.00", item: "accrued expenses" }]);
    expect(prepare(said("bill ethio telecom 25,000 accrued expenses"), { parties: suppliers, items, categories }).categories[0]?.choices[0].id).toBe("l1");
    const loan = prepare(said("bill awash supplies 30,000 for loans"), { parties: suppliers, items, categories });
    expect(loan.categories[0]?.choices[0].id).toBe("l2");
    // An expense said by its name still goes there.
    const rent = prepare(said("expense 5,000 for rent"), { items, categories });
    expect(rent.categories[0]?.choices[0].id).toBe("e1");
  });

  it("says a list it may not read was refused, and changes nothing that was said", () => {
    const text = said("invoice Abebe 3 coffee at 250");
    const p = prepare(text, { parties: null, items: null });
    expect(p.said).toEqual(text);
    expect(p.party).toEqual({ said: "Abebe", sure: false, choices: [], refused: true });
    expect(p.items[0]).toEqual({ said: "coffee", sure: false, choices: [], refused: true });
  });
});

describe("a unit as said", () => {
  const units = [{ id: "u1", name: "Bag" }, { id: "u2", name: "Carton of 12" }];
  it("is the product's own unit, another unit of it, or not one of its units", () => {
    expect(unitFor("kg", "kg", units)).toBe("");
    expect(unitFor("bags", "kg", units)).toBe("u1");
    expect(unitFor("Bag", "kg", units)).toBe("u1");
    expect(unitFor("crates", "kg", units)).toBeNull();
    expect(unitFor("", "kg", units)).toBeNull();
  });
});
