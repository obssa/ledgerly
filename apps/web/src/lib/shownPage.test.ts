import { describe, expect, it } from "vitest";
import { HIDDEN_PAGE, inShownPage, shownAll } from "./shownPage";

/** An element as far as these read it: the nearest ancestor (or itself) that the router keeps hidden, if any. */
const el = (hidden: boolean) => ({ closest: (s: string) => (s === HIDDEN_PAGE && hidden ? {} : null) }) as unknown as Element;

describe("the page on the screen", () => {
  it("is told apart from a page the router keeps hidden", () => {
    expect(inShownPage(el(false))).toBe(true);
    expect(inShownPage(el(true))).toBe(false);
  });

  it("finds only what is on it", () => {
    const shown = el(false);
    const root = { querySelectorAll: () => [el(true), shown, el(true)] } as unknown as ParentNode;
    expect(shownAll("form", root)).toEqual([shown]);
  });

  it("reads the mark React puts on a hidden page", () => {
    // React hides a kept page with style.setProperty("display", "none", "important"), written as below.
    expect(HIDDEN_PAGE).toBe('[style*="display: none"]');
    expect("display: none !important;".includes("display: none")).toBe(true);
  });
});
