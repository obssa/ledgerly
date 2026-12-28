import { describe, expect, it } from "vitest";
import type { PaymentMethod } from "./api";
import { isKind, kindsOnly, methodKey, offeredMethods, startingMethod, withMethod } from "./paymentMethods";

const m = (id: string, name: string, works_like: PaymentMethod["works_like"], over: Partial<PaymentMethod> = {}): PaymentMethod =>
  ({ id, name, works_like, active: true, built_in: false, ...over });

// An Ethiopian company: the six built in, its country's two, one of its own and one switched off.
const methods: PaymentMethod[] = [
  m("b1", "Bank transfer", "bank_transfer", { built_in: true }), m("b2", "Card", "card", { built_in: true }),
  m("b3", "Cash", "cash", { built_in: true }), m("b4", "Cheque", "cheque", { built_in: true }),
  m("b5", "Mobile money", "mobile_money", { built_in: true }), m("b6", "Other", "other", { built_in: true }),
  m("o1", "Telebirr", "mobile_money"), m("o2", "CBE Birr", "mobile_money"), m("o3", "Dashen cheque", "cheque"),
  m("o4", "Old wallet", "mobile_money", { active: false }),
];

describe("the payment methods a form offers (173)", () => {
  it("lists those switched on, the built-in ones first in the forms' order, then the company's own by name", () => {
    expect(offeredMethods(methods).map((x) => x.name)).toEqual([
      "Bank transfer", "Cash", "Cheque", "Mobile money", "Card", "Other", "CBE Birr", "Dashen cheque", "Telebirr",
    ]);
  });

  it("takes only the kinds the form takes: no cheque in a batch", () => {
    const batch = offeredMethods(methods, ["bank_transfer", "cash", "mobile_money", "card", "other"]);
    expect(batch.some((x) => x.works_like === "cheque")).toBe(false);
    expect(batch.map((x) => x.name)).toContain("Telebirr");
  });

  it("keeps the method a row already has, switched off since", () => {
    expect(offeredMethods(methods).map((x) => x.id)).not.toContain("o4");
    expect(offeredMethods(methods, undefined, "o4").map((x) => x.id)).toContain("o4");
  });

  it("falls back on the six kinds, with no id, when the company's list is not to hand", () => {
    const kinds = offeredMethods([], ["cash", "cheque"]);
    expect(kinds).toEqual(kindsOnly(["cash", "cheque"]));
    expect(kinds.map((x) => [x.id, x.name, methodKey(x)])).toEqual([["", "Cash", "kind:cash"], ["", "Cheque", "kind:cheque"]]);
    expect(methodKey(methods[0])).toBe("b1");
  });

  it("starts on the method kept, else the built-in of the kind asked for, else the first", () => {
    const offered = offeredMethods(methods, undefined, "o4");
    expect(startingMethod(offered, "o1", "cash")?.name).toBe("Telebirr");
    expect(startingMethod(offered, "o4")?.name).toBe("Old wallet");
    expect(startingMethod(offered, null, "mobile_money")?.name).toBe("Mobile money");
    expect(startingMethod(offered, "gone", "cash")?.name).toBe("Cash");
    expect(startingMethod(offered)?.name).toBe("Bank transfer");
    expect(startingMethod(kindsOnly(), null, "cheque")?.works_like).toBe("cheque");
  });

  it("puts a method added or renamed in the list once", () => {
    const added = withMethod(methods, m("o5", "Telebirr business", "mobile_money"));
    expect(added.filter((x) => x.id === "o5")).toHaveLength(1);
    const renamed = withMethod(added, m("o5", "Telebirr merchant", "mobile_money"));
    expect(renamed.filter((x) => x.id === "o5").map((x) => x.name)).toEqual(["Telebirr merchant"]);
    expect(isKind("mobile_money")).toBe(true);
    expect(isKind("telebirr")).toBe(false);
  });
});
