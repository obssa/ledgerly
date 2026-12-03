/** The space kept between the menu's pages card and the window's top and bottom edges. */
export const EDGE_PX = 8;

/**
 * Where the menu's pages card goes: level with the item it belongs to, moved up only as far as it must to stay inside
 * the rail (a long list, or an item near the bottom). Returns the card's top and where its pointer meets the item's
 * middle, both measured from the top of the rail.
 */
export function cardPlace(itemTop: number, itemHeight: number, cardHeight: number, railHeight: number) {
  const top = Math.max(EDGE_PX, Math.min(itemTop - EDGE_PX, railHeight - cardHeight - EDGE_PX));
  return { top, pointer: itemTop + itemHeight / 2 - top };
}
