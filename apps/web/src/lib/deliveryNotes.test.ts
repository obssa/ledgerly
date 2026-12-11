import { describe, expect, it } from "vitest";
import { deliveryNoteRefusal } from "./deliveryNotes";

describe("a delivery note the API would not print (153)", () => {
  it("says the API's own words", () => {
    expect(deliveryNoteRefusal(422, { message: "x", errors: { invoice: ["A void invoice has no delivery note."] } })).toBe("A void invoice has no delivery note.");
    expect(deliveryNoteRefusal(422, { errors: { sales_receipt: ["Only a posted cash sale prints a delivery note: post it first."] } }))
      .toBe("Only a posted cash sale prints a delivery note: post it first.");
  });

  it("falls back to plain words", () => {
    expect(deliveryNoteRefusal(422, null)).toBe("Only a posted invoice or cash sale prints a delivery note.");
    expect(deliveryNoteRefusal(404, { errors: { invoice: ["x"] } })).toBe("Not found.");
    expect(deliveryNoteRefusal(403, null)).toBe("Your role cannot print it.");
  });
});
