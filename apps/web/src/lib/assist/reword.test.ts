import { describe, expect, it } from "vitest";
import type { OnDeviceModel } from "./onDevice";
import { answerFrom, figuresOf, fitted, keepsFigures, reword, simpler, type Piece } from "./reword";
import type { Day } from "./when";

const day: Day = { today: "2026-12-22", calendar: "gregorian", dateFormat: "DD/MM/YYYY" };

/** A stand-in for the browser's model: says what it is told to, and records what it was asked. */
function standIn(say: string | ((prompt: string) => string), room?: (prompt: string) => { needs: number; window: number } | null): OnDeviceModel & { asked: string[] } {
  const asked: string[] = [];
  return {
    asked,
    prompt: async (text) => {
      asked.push(text);
      return typeof say === "function" ? say(text) : say;
    },
    room: async (text) => room?.(text) ?? null,
    destroy: () => {},
  };
}
const json = (v: object) => JSON.stringify(v);

describe("the AI in the browser: rewording what was typed", () => {
  it("turns loose wording into an action the app's own reader understood, with what was typed", async () => {
    const m = standIn(json({ kind: "do", request: "new invoice for Selam Bakery 3 cakes at 450" }));
    const got = await reword(m, "can u bill selam bakery for 3 cakes, 450 each pls", day);
    expect(got?.request).toBe("new invoice for Selam Bakery 3 cakes at 450");
    expect(got?.understood.kind).toBe("create");
    if (got?.understood.kind !== "create") return;
    expect(got.understood.form).toBe("invoice");
    expect(got.understood.said.party?.toLowerCase()).toBe("selam bakery");
    expect(m.asked[0]).toContain("can u bill selam bakery for 3 cakes, 450 each pls");
  });

  it("drops a rewording that holds a figure or a date the person did not type", async () => {
    expect(await reword(standIn(json({ kind: "do", request: "new invoice for Selam Bakery 3 cakes at 500" })), "bill selam bakery 3 cakes 450 each", day)).toBeNull();
    expect(await reword(standIn(json({ kind: "do", request: "new expense fuel 300 yesterday" })), "fuel 300 cash", day)).toBeNull();
    expect(await reword(standIn(json({ kind: "do", request: "profit and loss for March" })), "how much did we make", day)).toBeNull();
  });

  it("offers no action whose name the person did not type, but may still search with the words", async () => {
    const got = await reword(standIn(json({ kind: "do", request: "new invoice for Selam Bakery 3 cakes at 450" })), "make an invoice 3 cakes 450 each", day);
    expect(got?.understood).toEqual({ kind: "guide" });
    expect(got?.request).toBe("new invoice for Selam Bakery 3 cakes at 450");
  });

  it("uses nothing from an answer of the wrong shape, an empty one, one that changes nothing, or a failure", async () => {
    expect(await reword(standIn("not json"), "where are my invoices", day)).toBeNull();
    expect(await reword(standIn(json({ kind: "maybe", request: "x y" })), "where are my invoices", day)).toBeNull();
    expect(await reword(standIn(json({ kind: "other", request: "tell me a joke" })), "tell me a joke", day)).toBeNull();
    expect(await reword(standIn(json({ kind: "question", request: "Where are my invoices?" })), "where are my invoices", day)).toBeNull();
    const failing: OnDeviceModel = { prompt: async () => { throw new Error("gone"); }, room: async () => null, destroy: () => {} };
    expect(await reword(failing, "where are my invoices", day)).toBeNull();
  });

  it("keeps a how-to question as words for the guide's search, never as an action", async () => {
    const got = await reword(standIn(json({ kind: "question", request: "how do I record a payment from a customer" })), "where do i put money a client gave me", day);
    expect(got).toEqual({ request: "how do I record a payment from a customer", understood: { kind: "guide" } });
  });

  it("reads figures as numbers, so 1,200.50 and 1200.5 are one figure", () => {
    expect([...figuresOf("1,200.50 and 3 and 1200.5")]).toEqual(["1200.5", "3"]);
    expect(keepsFigures("pay 1,200 to Abebe", "payment made to Abebe 1200")).toBe(true);
    expect(keepsFigures("pay 1,200 to Abebe", "payment made to Abebe 12000")).toBe(false);
  });
});

const pieces: Piece[] = [
  { id: "sales/payments-received#receive-a-payment", title: "Receive a payment", text: "Open Payments received and click New payment. Choose the customer, then tick the invoices it pays and click Save." },
  { id: "sales/payments-received#", title: "Payments received", text: "A payment reduces what the customer owes. Up to 3 invoices can be listed in this example." },
];

describe("the AI in the browser: answering from the guide", () => {
  it("answers from the pieces it is given, and says which they were", async () => {
    const m = standIn(json({ found: true, answer: "Open Payments received, click New payment, choose the customer, tick the invoices and click Save." }));
    expect(await answerFrom(m, "how do i put in money from a customer", pieces)).toEqual({
      found: true, text: "Open Payments received, click New payment, choose the customer, tick the invoices and click Save.", from: pieces.map((p) => p.id),
    });
    expect(m.asked[0]).toContain("Guide text 1: Receive a payment");
    expect(m.asked[0]).toContain("using only the guide text below");
  });

  it("says when the guide does not answer, and shows nothing holding a figure the guide does not", async () => {
    expect(await answerFrom(standIn(json({ found: false, answer: "" })), "what is the weather", pieces)).toEqual({ found: false });
    expect(await answerFrom(standIn(json({ found: true, answer: "Click New payment and enter 5,000 for the customer." })), "record a payment", pieces)).toBeNull();
    expect(await answerFrom(standIn(json({ found: true, answer: "Up to 3 invoices can be listed." })), "record a payment", pieces)).not.toBeNull();
    expect(await answerFrom(standIn("{"), "record a payment", pieces)).toBeNull();
  });

  it("cuts the pieces down until they fit in the model's room", async () => {
    const long: Piece[] = [{ ...pieces[0], text: "word ".repeat(400).trim() }, pieces[1]];
    const m = standIn("", (prompt) => ({ needs: prompt.length, window: 1500 }));
    const given = await fitted(m, "record a payment", long);
    expect(given[0].text.length).toBeLessThan(long[0].text.length);
    expect(given[0].text.endsWith("…")).toBe(true);
    // A browser that does not say how much room there is: given as they are.
    expect(await fitted(standIn(""), "record a payment", long)).toEqual(long);
  });

  it("says a piece more simply, and drops what adds a figure", async () => {
    expect(await simpler(standIn("Go to Payments received. Press New payment. Pick the customer and the invoices. Press Save."), pieces[0])).toBe(
      "Go to Payments received. Press New payment. Pick the customer and the invoices. Press Save.");
    expect(await simpler(standIn("Press New payment and type 250."), pieces[0])).toBeNull();
  });
});
