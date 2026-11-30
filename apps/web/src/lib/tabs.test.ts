import { describe, expect, it } from "vitest";
import { pickTab, tabHref } from "./tabs";

const TABS = [{ key: "overview", label: "Overview" }, { key: "time", label: "Time" }, { key: "edit", label: "Edit" }] as const;

describe("page tabs", () => {
  it("opens the tab the address names, or the first", () => {
    expect(pickTab(TABS, "time")).toBe("time");
    expect(pickTab(TABS, ["edit", "time"])).toBe("edit");
    expect(pickTab(TABS, undefined)).toBe("overview");
    // A tab this role does not see (Edit for a viewer), or one gone since (Sell after the asset is sold): the first.
    expect(pickTab(TABS.slice(0, 2), "edit")).toBe("overview");
  });

  it("keeps the page's other query and drops ?tab for the first tab", () => {
    expect(tabHref("/projects/p1", { from: "2026-01-01", tab: "time" }, "overview", "overview")).toBe("/projects/p1?from=2026-01-01");
    expect(tabHref("/projects/p1", { from: "2026-01-01" }, "time", "overview")).toBe("/projects/p1?from=2026-01-01&tab=time");
    expect(tabHref("/projects/p1", {}, "overview", "overview")).toBe("/projects/p1");
    expect(tabHref("/x", { a: ["1", "2"], b: undefined }, "edit", "overview")).toBe("/x?a=1&a=2&tab=edit");
  });
});
