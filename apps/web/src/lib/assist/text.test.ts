import { describe, expect, it } from "vitest";
import { ASSIST_VOCABULARY } from "@/content/assist-bundle";
import { oneSlip, plain, reader, stem } from "./text";

describe("how the assistant reads words", () => {
  it("brings a word's forms to one", () => {
    for (const [forms, one] of [
      [["invoice", "invoices", "invoiced", "invoicing"], "invoic"],
      [["copy", "copies", "copied"], "copy"],
      [["ship", "shipped", "shipping"], "ship"],
      [["categorise", "categorize", "categorised", "categorizing"], "categoris"],
      [["address", "addresses"], "address"],
      [["batch", "batches"], "batch"],
    ] as [string[], string][]) {
      for (const f of forms) expect(stem(f), f).toBe(one);
    }
  });

  it("leaves short words, numbers and words that only look like a form alone", () => {
    expect(stem("tax")).toBe("tax");
    expect(stem("vat")).toBe("vat");
    expect(stem("2026")).toBe("2026");
    expect(stem("status")).toBe("status");
    expect(stem("analysis")).toBe("analysis");
    expect(stem("need")).toBe("need");
    expect(stem("billing")).toBe("bill");
    expect(stem("adding")).toBe("add");
  });

  it("reads text as plain lower-case words", () => {
    expect(plain("The customer's P&L — café, 15%!")).toBe("the customer p and l cafe 15%");
  });

  const r = reader(ASSIST_VOCABULARY);

  it("reads other words for the same thing as one", () => {
    expect(r.read("vendor")).toEqual(r.read("supplier"));
    expect(r.read("my clients")).toEqual(r.read("customers"));
    expect(r.read("income statement")).toEqual(r.read("profit and loss"));
    expect(r.read("P&L")).toEqual(r.read("profit and loss"));
    expect(r.read("purchase invoice")).toEqual(r.read("bill"));
    expect(r.read("log in")).toEqual(r.read("sign in"));
  });

  it("keeps a phrase's own words, so one word of it still finds it", () => {
    expect(r.read("income statement")).toEqual(["profit", "loss"]);
  });

  it("uses the vocabulary's own forms and kept words", () => {
    expect(r.read("paid")).toEqual(r.read("pay"));
    expect(r.read("settings")).toEqual(["setting"]);
    expect(r.read("setting")).not.toEqual(r.read("set"));
  });

  it("leaves small words out of what a question is about, and keeps them as its kind", () => {
    expect(r.read("How do I record a payment, please?")).toEqual(r.read("record payment"));
    expect(r.small("Who can approve a bill?")).toEqual(["who", "can"]);
    expect(r.small("Why can't I delete it?")).toEqual(["why", "not", "i", "it"]);
    expect(r.small("I cannot sign in")).toContain("not");
    expect(r.small("it doesn't balance")).toContain("not");
  });

  it("keeps the few common words that change what is asked", () => {
    expect(r.read("turn off reminders")).toContain("off");
    expect(r.read("new invoice")).toContain("new");
    expect(r.read("no tax")).toContain("no");
  });

  it("still reads a question made of small words only", () => {
    expect(r.read("what is this").length).toBeGreaterThan(0);
  });

  it("knows which single words stand for another, so a mistyped one can be found", () => {
    expect(r.same.get("vendor")).toBe(r.read("supplier").join(" "));
  });

  it("tells one typing slip from a different word", () => {
    expect(oneSlip("invoice", "invoive")).toBe(true);    // a letter wrong
    expect(oneSlip("invoice", "invoce")).toBe(true);     // one missing
    expect(oneSlip("invoice", "invoicee")).toBe(true);   // one extra
    expect(oneSlip("journal", "jounral")).toBe(true);    // two swapped
    expect(oneSlip("invoice", "invoice")).toBe(false);
    expect(oneSlip("invoice", "invocie s")).toBe(false);
    expect(oneSlip("bill", "bank")).toBe(false);
    expect(oneSlip("receipt", "recipe")).toBe(false);
  });
});
