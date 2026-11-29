import { describe, expect, it } from "vitest";
import { dimensionCode } from "./dimensions";

describe("dimensionCode", () => {
  it("takes the name's first word in capitals", () => {
    expect(dimensionCode("Retail shop", [])).toBe("RETAIL");
    expect(dimensionCode("  café export ", [])).toBe("CAFE");
    expect(dimensionCode("Wholesale-and-distribution centre", [])).toBe("WHOLESALEAND");
  });
  it("adds a number when the code is taken, whatever its case", () => {
    expect(dimensionCode("Retail", ["retail"])).toBe("RETAIL-2");
    expect(dimensionCode("Retail", ["RETAIL", "RETAIL-2"])).toBe("RETAIL-3");
  });
  it("falls back to NEW for a name with no letters or digits", () => {
    expect(dimensionCode("—", [])).toBe("NEW");
  });
});
