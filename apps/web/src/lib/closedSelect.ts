import { splitIndent } from "./selectSearch";

/**
 * A closed account list shows only the chosen account, so the tree's indentation (treeLabel's non-breaking spaces)
 * there is just a gap before its words: "    1105 Savings". Open, the indentation shows where each account sits.
 * Pure, so it is tested on its own (closedSelect.test.ts); ClosedSelects applies it to the page.
 */

/** An option's words as a closed list shows them, without the leading indentation; null when there is none to drop. */
export function closedLabel(text: string): string | null {
  const { indent, text: words } = splitIndent(text);
  return indent === "" || words === "" ? null : words;
}

/** The words a closed list shows for its chosen option: an account list's without its indentation, any other as they are. */
export function shownWhenClosed(text: string, inTree: boolean): string {
  return inTree ? closedLabel(text) ?? text : text;
}

/**
 * Whether a key pressed on a closed list may open the browser's own list: Space, F4, and ↑/↓ with or without Alt (they
 * open a list on some systems and step through it on others). A typed letter does not: it opens the search box, which
 * reads each option's own text, or finds a choice by its first letters, which match better without the indentation.
 */
export function opensList(key: string): boolean {
  return key === " " || key === "F4" || key === "ArrowDown" || key === "ArrowUp";
}
