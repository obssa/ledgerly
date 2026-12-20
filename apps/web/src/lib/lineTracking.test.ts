import { describe, expect, it } from "vitest";
import type { Dimension } from "./api";
import { lineTracking } from "./lineTracking";

const dims = [
  { id: "c1", kind: "class", code: "RET", name: "Retail" },
  { id: "c2", kind: "class", code: "EXP", name: "Export" },
  { id: "l1", kind: "location", code: "BOLE", name: "Bole" },
] as Dimension[];

describe("lineTracking", () => {
  it("names the line's own class and location", () => {
    expect(lineTracking(dims, { class_id: "c2", location_id: "l1" })).toBe("Class Export · Location Bole");
  });
  it("takes the document's when the line has none", () => {
    expect(lineTracking(dims, { class_id: null }, { class_id: "c1", location_id: "l1" })).toBe("Class Retail · Location Bole");
    expect(lineTracking(dims, { class_id: "c2" }, { class_id: "c1" })).toBe("Class Export");
  });
  it("is empty when nothing is set or the id is not the company's", () => {
    expect(lineTracking(dims, {})).toBe("");
    expect(lineTracking(dims, { class_id: "other" })).toBe("");
  });
});
