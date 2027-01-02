import { describe, expect, it } from "vitest";
import { cardSummary, cardsKey, minimisedCards, withCard } from "./lineCards";
import { DRAFT_PREFIX } from "./formDraft";

describe("the cards of lines a person keeps minimised", () => {
  it("are kept for the person, the company and the kind of form, apart from unfinished forms", () => {
    expect(cardsKey("c1:u1", "bill")).toBe("eb-cards:c1:u1:bill");
    expect(cardsKey("c1:u1", "bill")).not.toBe(cardsKey("c1:u1", "expense"));
    expect(cardsKey("c1:u1", "bill")).not.toBe(cardsKey("c2:u1", "bill"));
    // Signing out forgets unfinished forms by their prefix: a way of looking at a form is not one of them.
    expect(cardsKey("c1:u1", "bill").startsWith(DRAFT_PREFIX)).toBe(false);
  });

  it("are none when nothing is stored, or what is stored is not a list of names", () => {
    expect(minimisedCards(null)).toEqual([]);
    expect(minimisedCards("")).toEqual([]);
    expect(minimisedCards("not json")).toEqual([]);
    expect(minimisedCards('{"category":true}')).toEqual([]);
    expect(minimisedCards('["category", 3, "", null, "item", "category"]')).toEqual(["category", "item"]);
  });

  it("gain the card minimised and lose the one opened again", () => {
    const one = withCard(null, "item", true);
    expect(one).toBe('["item"]');
    const two = withCard(one, "category", true);
    expect(two).toBe('["category","item"]');
    expect(withCard(two, "category", true)).toBe(two);
    expect(withCard(two, "item", false)).toBe('["category"]');
    expect(withCard(one, "category", false)).toBe(one);
  });

  it("keep nothing once every card is open again", () => {
    expect(withCard('["item"]', "item", false)).toBeNull();
    expect(withCard(null, "item", false)).toBeNull();
    expect(withCard("not json", "item", false)).toBeNull();
  });
});

describe("what a minimised card says", () => {
  it("counts its lines and says what they come to", () => {
    expect(cardSummary(3, "ETB 12,500.00")).toBe("3 lines · ETB 12,500.00");
    expect(cardSummary(1, "USD 40.00")).toBe("1 line · USD 40.00");
  });

  it("says so when it has none", () => {
    expect(cardSummary(0, "ETB 0.00")).toBe("No lines yet");
  });
});
