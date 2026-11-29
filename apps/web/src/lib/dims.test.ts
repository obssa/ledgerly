import { describe, expect, it } from "vitest";
import { pickDims } from "./dims";

const choices = { classes: [{ id: "c1", code: "RETAIL", name: "Retail" }], locations: [{ id: "l1", code: "HQ", name: "Head office" }] };

describe("pickDims", () => {
  it("takes the company's own class and location, with the header's words", () => {
    expect(pickDims({ class_id: "c1", location_id: "l1" }, choices)).toEqual({ dims: { class_id: "c1", location_id: "l1" }, labels: ["Class: Retail", "Location: Head office"] });
  });
  it("leaves out anything else in the URL", () => {
    expect(pickDims({ class_id: "x'; drop", location_id: ["l1"] }, choices)).toEqual({ dims: {}, labels: [] });
    expect(pickDims({}, choices)).toEqual({ dims: {}, labels: [] });
  });
});
