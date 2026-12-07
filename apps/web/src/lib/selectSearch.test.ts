import { describe, expect, it } from "vitest";
import { filterOptions, fold, highlight, matches, splitIndent, type ChoiceOption } from "./selectSearch";

const accounts: ChoiceOption[] = [
  { value: "", label: "Choose an account", pinned: true },
  { value: "__add_new__", label: "+ Add new", pinned: true },
  { value: "a1", label: "4000 Sales" },
  { value: "a2", label: "4100 Service income" },
  { value: "a3", label: "6800 Office supplies" },
  { value: "a4", label: "6810 Supplies – coffee bags" },
  { value: "a5", label: "1200 Accounts receivable", disabled: true },
];

describe("searching a dropdown list", () => {
  it("folds case, accents and punctuation", () => {
    expect(fold("  Café–Société  (Addis) ")).toBe("cafe–societe addis");
    expect(fold("VAT_payable.15%")).toBe("vat payable 15%");
  });

  it("matches every typed word, in any order, anywhere in the name or its group", () => {
    expect(matches({ label: "6800 Office supplies" }, "sup off")).toBe(true);
    expect(matches({ label: "6800 Office supplies" }, "68")).toBe(true);
    expect(matches({ label: "6800 Office supplies" }, "office rent")).toBe(false);
    expect(matches({ label: "Telebirr", group: "Mobile money" }, "mobile")).toBe(true);
  });

  it("shows everything, pinned first, while nothing is typed", () => {
    expect(filterOptions(accounts, "").map((o) => o.value)).toEqual(["", "__add_new__", "a1", "a2", "a3", "a4", "a5"]);
  });

  it("keeps + Add new on top but drops the empty choice once something is typed", () => {
    expect(filterOptions(accounts, "supplies").map((o) => o.value)).toEqual(["__add_new__", "a3", "a4"]);
  });

  it("puts names that start with what was typed ahead of the rest", () => {
    const list: ChoiceOption[] = [{ value: "1", label: "Abyssinia Coffee" }, { value: "2", label: "Coffee House" }, { value: "3", label: "Kaldi's Coffee" }];
    expect(filterOptions(list, "coff").map((o) => o.value)).toEqual(["1", "2", "3"]);
    expect(filterOptions(list, "ka").map((o) => o.value)).toEqual(["3"]);
    expect(filterOptions([{ value: "1", label: "Pay roll" }, { value: "2", label: "Rollover" }], "roll").map((o) => o.value)).toEqual(["1", "2"]);
    expect(filterOptions([{ value: "1", label: "Payroll" }, { value: "2", label: "Rollover" }], "roll").map((o) => o.value)).toEqual(["2", "1"]);
  });

  it("keeps grouped lists in their own order so each match stays under its heading", () => {
    const list: ChoiceOption[] = [{ value: "1", label: "Cash", group: "Assets" }, { value: "2", label: "Cash sales", group: "Income" }, { value: "3", label: "Petty cash", group: "Assets" }];
    expect(filterOptions(list, "cash").map((o) => o.value)).toEqual(["1", "2", "3"]);
  });

  it("keeps an account list's tree: each match under every account above it, in the list's order", () => {
    const tree: ChoiceOption[] = [
      { value: "", label: "Choose an account", pinned: true },
      { value: "exp", label: "6000 Expenses", depth: 0, disabled: true },
      { value: "office", label: "    6100 Office", depth: 1, parent: "exp" },
      { value: "paper", label: "        6110 Paper", depth: 2, parent: "office" },
      { value: "rent", label: "    6200 Rent", depth: 1, parent: "exp" },
      { value: "pay", label: "6500 Payroll", depth: 0 },
      { value: "papers", label: "    6510 Papers and permits", depth: 1, parent: "pay" },
    ];
    const shown = filterOptions(tree, "paper");
    expect(shown.map((o) => o.value)).toEqual(["exp", "office", "paper", "pay", "papers"]);
    // The main accounts are there for their place, not as matches; a greyed one stays greyed.
    expect(shown.map((o) => Boolean(o.context))).toEqual([true, true, false, true, false]);
    expect(shown[0].disabled).toBe(true);
    // No reordering by "starts with" in a tree: 6200 Rent stays under 6000.
    expect(filterOptions(tree, "6").map((o) => o.value)).toEqual(["exp", "office", "paper", "rent", "pay", "papers"]);
    expect(filterOptions(tree, "rent").map((o) => o.value)).toEqual(["exp", "rent"]);
    expect(filterOptions(tree, "").map((o) => o.value)).toEqual(["", "exp", "office", "paper", "rent", "pay", "papers"]);
  });

  it("bolds every place a typed word falls", () => {
    expect(highlight("6800 Office supplies", "off sup")).toEqual([
      { text: "6800 ", hit: false }, { text: "Off", hit: true }, { text: "ice ", hit: false }, { text: "sup", hit: true }, { text: "plies", hit: false },
    ]);
    expect(highlight("Sales", "")).toEqual([{ text: "Sales", hit: false }]);
  });
});

describe("a choice's indent", () => {
  it("is kept apart from its words, so a long name wraps under its own words", () => {
    const nb = " ";
    expect(splitIndent(`${nb.repeat(8)}6310 Mobile data`)).toEqual({ indent: nb.repeat(8), text: "6310 Mobile data" });
    expect(splitIndent("6300 Telephone and internet")).toEqual({ indent: "", text: "6300 Telephone and internet" });
    expect(splitIndent("  + Add new")).toEqual({ indent: nb + nb, text: "+ Add new" });
  });
});
