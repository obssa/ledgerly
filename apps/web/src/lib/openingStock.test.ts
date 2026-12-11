import { describe, expect, it } from "vitest";
import { openingStock } from "./openingStock";

const from = (fields: Record<string, string>) => (name: string) => fields[name.replace("opening.", "")] || undefined;
const always = { warehouse_id: "w1", date: "2026-11-10" };   // filled in before anything is typed

describe("openingStock", () => {
  it("is what was typed, without the commas", () => {
    expect(openingStock("inventory", "none", from({ ...always, quantity: "1,200", unit_cost: "45 000.50" })))
      .toEqual({ quantity: "1200", unit_cost: "45000.50", warehouse_id: "w1", date: "2026-11-10" });
  });

  it("is left out when nothing is on hand", () => {
    expect(openingStock("inventory", "none", from(always))).toBeUndefined();
    expect(openingStock("inventory", "none", from({ ...always, quantity: "0.00", unit_cost: "5" }))).toBeUndefined();
    expect(openingStock("service", undefined, from({ ...always, quantity: "3" }))).toBeUndefined();
  });

  it("a cost without a quantity goes to the API, which asks for the quantity", () => {
    expect(openingStock("inventory", "none", from({ ...always, unit_cost: "5" }))).toMatchObject({ quantity: "", unit_cost: "5" });
  });

  it("carries the batch or serial numbers only of a product tracked by them", () => {
    const typed = from({ ...always, quantity: "2", batch: "B-1", expires_on: "2027-01-31" });
    expect(openingStock("inventory", "none", typed)).not.toHaveProperty("batch");
    expect(openingStock("inventory", "serial", typed)).toMatchObject({ batch: "B-1" });
    expect(openingStock("inventory", "serial", typed)).not.toHaveProperty("expires_on");
    expect(openingStock("inventory", "batch", typed)).toMatchObject({ batch: "B-1", expires_on: "2027-01-31" });
  });
});
