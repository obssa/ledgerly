import { describe, expect, it } from "vitest";
import { countedLines } from "./stock";

describe("countedLines", () => {
  it("sends only the lines counted, with the batch and expiry of tracked products", () => {
    const f = new FormData();
    for (const [k, v] of [
      ["warehouse_id", "w1"], ["count_a", "1,250.50"], ["count_b", " "], ["batch_b", "MP-9"],
      ["count_c", "12"], ["batch_c", " MP-2 "], ["expires_c", "2027-06-30"],
      ["count_d", "3"], ["batch_d", "IMEI-1, IMEI-2"], ["count_e", "4"], ["batch_e", ""], ["expires_e", "2027-01-01"],
    ]) f.append(k, v);
    expect(countedLines(f)).toEqual([
      { item_id: "a", quantity: "1250.50" },
      { item_id: "c", quantity: "12", batch: "MP-2", expires_on: "2027-06-30" },
      { item_id: "d", quantity: "3", batch: "IMEI-1, IMEI-2" },
      { item_id: "e", quantity: "4" },
    ]);
  });
});
