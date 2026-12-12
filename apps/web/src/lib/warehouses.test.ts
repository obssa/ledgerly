import { describe, expect, it } from "vitest";
import { pickWarehouse, warehouseChoices, warehouseReplaced } from "./warehouses";

const all = [
  { id: "shop", name: "Bole shop", is_active: true },
  { id: "main", name: "Main warehouse", is_active: true, is_default: true },
  { id: "old", name: "Old store", is_active: false },
];

describe("the warehouse a form that moves goods starts on (151)", () => {
  const offered = warehouseChoices(all);

  it("offers the warehouses in use and marks the main one", () => {
    expect(offered).toEqual([{ id: "shop", name: "Bole shop" }, { id: "main", name: "Main warehouse", main: true }]);
  });

  it("keeps the draft's or the order's warehouse while it is in use", () => {
    expect(pickWarehouse(offered, "shop")).toBe("shop");
    expect(warehouseReplaced(offered, "shop")).toBe(false);
  });

  it("starts on the main warehouse when none is named", () => {
    expect(pickWarehouse(offered, null)).toBe("main");
    expect(pickWarehouse(offered)).toBe("main");
    expect(warehouseReplaced(offered, null)).toBe(false);
  });

  it("starts on the main warehouse, and says so, when the one named is archived (11 Dec 2026: it was swapped silently)", () => {
    expect(pickWarehouse(offered, "old")).toBe("main");
    expect(warehouseReplaced(offered, "old")).toBe(true);
  });

  it("starts on the first when none is marked, and on nothing when none is offered", () => {
    expect(pickWarehouse([{ id: "a", name: "A" }, { id: "b", name: "B" }])).toBe("a");
    expect(pickWarehouse([], "old")).toBeUndefined();
    expect(warehouseReplaced([], "old")).toBe(false);
  });
});
