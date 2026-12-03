import { describe, expect, it } from "vitest";
import { EDGE_PX, cardPlace } from "./menuCard";

describe("the menu's pages card", () => {
  it("opens level with the item pointed at, not at the top of the rail", () => {
    // Banking, a third of the way down a laptop's rail, with three pages.
    const { top, pointer } = cardPlace(260, 50, 200, 768);
    expect(top).toBe(260 - EDGE_PX);
    expect(pointer).toBe(25 + EDGE_PX);   // the middle of the item
  });

  it("moves up only as far as it must when the item is near the bottom", () => {
    const { top, pointer } = cardPlace(700, 50, 300, 768);
    expect(top).toBe(768 - 300 - EDGE_PX);
    expect(top + 300).toBeLessThanOrEqual(768 - EDGE_PX);
    expect(top + pointer).toBe(725);   // still points at the item's middle
  });

  it("never goes above the top edge, even for a card taller than the room", () => {
    expect(cardPlace(4, 50, 900, 768).top).toBe(EDGE_PX);
    expect(cardPlace(400, 50, 900, 768).top).toBe(EDGE_PX);
  });
});
