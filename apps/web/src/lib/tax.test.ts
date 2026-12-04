import { describe, expect, it } from "vitest";
import { RETURN_LABEL, ratePercent, rateFromPercent, refusalOf, returnTitle } from "./tax";

describe("tax returns", () => {
  it("are each labelled by their own kind", () => {
    expect([RETURN_LABEL.vat, RETURN_LABEL.withholding, RETURN_LABEL.tot]).toEqual(["VAT", "Withholding", "Turnover tax"]);
    expect([returnTitle("vat"), returnTitle("withholding"), returnTitle("tot")]).toEqual(["VAT return", "Withholding tax return", "Turnover tax return"]);
  });

  it("show the API's reason for refusing a period, with its field", () => {
    expect(refusalOf({ message: "A return covers up to a year, ending on or after it starts.", errors: { period_end: ["A return covers up to a year, ending on or after it starts."] } }))
      .toEqual({ refused: "A return covers up to a year, ending on or after it starts.", field: "period_end" });
    expect(refusalOf({ message: "Something" })).toEqual({ refused: "Something", field: null });
    expect(refusalOf(null)).toEqual({ refused: "This period cannot be shown.", field: null });
  });
});

describe("tax rates", () => {
  it("read as percentages, exactly", () => {
    expect(["0.150000", "0.075", "0.02", "0", "0.300000", "0.000125"].map(ratePercent)).toEqual(["15", "7.5", "2", "0", "30", "0.0125"]);
  });

  it("are entered as percentages and sent as the API's rate", () => {
    expect(rateFromPercent("15")).toBe("0.150000");
    expect(rateFromPercent("7.5 %")).toBe("0.075000");
    expect(rateFromPercent("2")).toBe("0.020000");
    expect(rateFromPercent("0")).toBe("0.000000");
    expect(rateFromPercent("0.0125")).toBe("0.000125");
    for (const bad of ["100", "-1", "abc", "", "1.23456"]) expect(rateFromPercent(bad)).toBeNull();
  });
});
