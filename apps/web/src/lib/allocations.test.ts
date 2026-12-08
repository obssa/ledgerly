import { describe, expect, it } from "vitest";
import { typedById, typedList } from "./allocations";

describe("amounts typed against what is owed, kept by id", () => {
  it("keeps each amount with its own row when the list is drawn again", () => {
    const typed = typedById(["a", "b", "c"], ["100.00", "", "250.00"]);
    // b was settled in full by a credit and left the list; a new bill d came in.
    expect(typedList(typed, ["a", "c", "d"])).toEqual(["100.00", "250.00", ""]);
  });

  it("fills what a spread did not reach with nothing", () => {
    expect(typedById(["a", "b"], ["5.00"])).toEqual({ a: "5.00", b: "" });
    expect(typedList({}, ["a"])).toEqual([""]);
  });
});
