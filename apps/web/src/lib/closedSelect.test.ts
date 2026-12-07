import { describe, expect, it } from "vitest";
import { treeLabel } from "./accountTree";
import { closedLabel, opensList, shownWhenClosed } from "./closedSelect";

const nb = " ";

describe("a closed account list", () => {
  it("shows the chosen account without the tree's indentation", () => {
    expect(closedLabel(treeLabel({ code: "11001", name: "CBE current", depth: 1 }))).toBe("11001 CBE current");
    expect(closedLabel(treeLabel({ code: "11001-1", name: "CBE savings", depth: 3 }))).toBe("11001-1 CBE savings");
    expect(closedLabel(`${nb.repeat(4)}11003 NIB_873 (Bank)`)).toBe("11003 NIB_873 (Bank)");
  });

  it("leaves words with nothing in front of them alone", () => {
    expect(closedLabel(treeLabel({ code: "1100", name: "Bank account", depth: 0 }))).toBeNull();
    expect(closedLabel("Choose an account")).toBeNull();
    expect(closedLabel("+ Add new")).toBeNull();
    expect(closedLabel("")).toBeNull();
    expect(closedLabel(nb.repeat(4))).toBeNull();   // only spaces: nothing to show instead
  });

  it("keeps the words inside a name as they are", () => {
    expect(closedLabel(`${nb.repeat(4)}6310 Mobile${nb}data  plan`)).toBe(`6310 Mobile${nb}data  plan`);
  });

  it("drops the indentation only in an account list", () => {
    expect(shownWhenClosed(`${nb.repeat(4)}1105 Savings`, true)).toBe("1105 Savings");
    expect(shownWhenClosed(`${nb.repeat(4)}1105 Savings`, false)).toBe(`${nb.repeat(4)}1105 Savings`);
    expect(shownWhenClosed("1100 Bank account", true)).toBe("1100 Bank account");
  });
});

describe("keys that open a list", () => {
  it("opens on Space, F4 and the arrows", () => {
    for (const k of [" ", "F4", "ArrowDown", "ArrowUp"]) expect(opensList(k)).toBe(true);
  });

  it("stays closed on typing, Tab, Escape, Shift and other keys", () => {
    for (const k of ["a", "1", "Enter", "Tab", "Escape", "Shift", "Control", "ArrowLeft", "Home", "Backspace"]) expect(opensList(k)).toBe(false);
  });
});
