import { describe, expect, it } from "vitest";
import { isOfficial, NO_RATE, rateOrigin } from "./rateHint";

describe("rateOrigin", () => {
  const day = (iso: string) => iso.split("-").reverse().join("/");

  it("names the company's own rate with its day", () => {
    expect(rateOrigin({ rate: "134.523333", rate_date: "2026-11-02", origin: "company", source_label: null, reference: false }, day))
      .toBe("The company's rate of 02/11/2026.");
  });

  it("treats an answer without an origin as the company's own", () => {
    expect(rateOrigin({ rate: "134.523333", rate_date: "2026-11-02" })).toBe("The company's rate of 2026-11-02.");
  });

  it("names an official rate with its source and day", () => {
    expect(rateOrigin({ rate: "161.493500", rate_date: "2026-12-09", origin: "official", source_label: "National Bank of Ethiopia, weighted average", reference: false }, day))
      .toBe("Official rate of 09/12/2026 (National Bank of Ethiopia, weighted average).");
  });

  it("calls the blended rate a reference rate, not an official one", () => {
    expect(rateOrigin({ rate: "0.120222", rate_date: "2026-11-02", origin: "official", source_label: "Frankfurter, blended from central bank rates", reference: true }, day))
      .toBe("Reference rate of 02/11/2026 (Frankfurter, blended from central bank rates).");
  });

  it("says nothing when there is no rate", () => {
    expect(rateOrigin(NO_RATE)).toBe("");
    expect(rateOrigin({ rate: "1", rate_date: null, origin: "official" })).toBe("");
  });
});

describe("isOfficial", () => {
  it("is true only for a rate the company did not enter", () => {
    expect(isOfficial({ rate: "161.49", rate_date: "2026-12-09", origin: "official" })).toBe(true);
    expect(isOfficial({ rate: "134.52", rate_date: "2026-11-02", origin: "company" })).toBe(false);
    expect(isOfficial({ rate: null, rate_date: null, origin: "official" })).toBe(false);
    expect(isOfficial(null)).toBe(false);
  });
});
