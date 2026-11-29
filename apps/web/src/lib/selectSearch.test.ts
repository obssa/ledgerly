import { describe, expect, it } from "vitest";
import { filterOptions, fold, highlight, matches, type ChoiceOption } from "./selectSearch";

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

  it("bolds every place a typed word falls", () => {
    expect(highlight("6800 Office supplies", "off sup")).toEqual([
      { text: "6800 ", hit: false }, { text: "Off", hit: true }, { text: "ice ", hit: false }, { text: "sup", hit: true }, { text: "plies", hit: false },
    ]);
    expect(highlight("Sales", "")).toEqual([{ text: "Sales", hit: false }]);
  });
});
