import { describe, expect, it } from "vitest";
import { isShort, stockNeeds } from "./onHand";

describe("what a form wants against what is on hand", () => {
  it("adds up the lines of a product, in its own unit", () => {
    expect(stockNeeds([
      { itemId: "laptop", quantity: "1" }, { itemId: "laptop", quantity: "2.5" },
      { itemId: "coffee", quantity: "3", factor: "12.000000" }, { itemId: "coffee", quantity: "1" },
    ])).toEqual({ laptop: "3.50", coffee: "37.00" });
  });
  it("leaves out a line with no product, or a quantity still being typed", () => {
    expect(stockNeeds([{ itemId: "", quantity: "4" }, { itemId: "laptop", quantity: "" }, { itemId: "laptop", quantity: "1." }])).toEqual({});
  });
  it("is short only when more is wanted than the warehouse has", () => {
    const on = (on_hand: string) => ({ on_hand, elsewhere: "9.00", reserved: "0.00" });
    expect(isShort(on("0.00"), "1.00")).toBe(true);      // the report of 11 Dec 2026: a laptop sold with none in stock
    expect(isShort(on("10.00"), "9.99")).toBe(false);    // compared as numbers, not as text
    expect(isShort(on("5.00"), "5.00")).toBe(false);
    expect(isShort(on("-1.00"), "0.50")).toBe(true);
    expect(isShort(on("0.00"))).toBe(false);
    expect(isShort(on("0.00"), "0.00")).toBe(false);
  });
});
