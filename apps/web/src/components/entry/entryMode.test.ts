import { describe, expect, it } from "vitest";
import { cancelTarget } from "./EntryBar";
import { cameFrom, closeTarget, stepTrail, usablePage, type Step } from "./entryMode";

/** The trail after going through these pages in turn: [url, is it an entry page]. */
const walk = (...pages: [string, boolean][]) => pages.reduce<readonly Step[]>((t, [url, entry]) => stepTrail(t, url, entry), []);
const urls = (t: readonly Step[]) => t.map((s) => s.url);

describe("where a form goes back to", () => {
  it("is the page it was opened from, with its filters", () => {
    const t = walk(["/bills?status=open", false], ["/bills/new", true]);
    expect(cameFrom(t, "/bills/new")).toBe("/bills?status=open");
  });

  it("is a customer or a bill the form was opened from, not the list above it", () => {
    expect(cameFrom(walk(["/customers", false], ["/customers/c1", false], ["/invoices/new", true]), "/invoices/new")).toBe("/customers/c1");
    expect(cameFrom(walk(["/bills/b1", false], ["/bills/b1/edit", true]), "/bills/b1/edit")).toBe("/bills/b1");
  });

  it("is known before the form's own address is noted", () => {
    expect(cameFrom(walk(["/bills", false]), "/bills/new")).toBe("/bills");
  });

  it("goes back to the list once the form is closed, and the form leaves the trail", () => {
    const t = walk(["/bills", false], ["/bills/new", true], ["/bills", false]);
    expect(urls(t)).toEqual(["/bills"]);
  });

  it("goes back to a form a second form was opened from, then to where the first came from", () => {
    const open = walk(["/bills", false], ["/bills/new", true], ["/suppliers/new", true]);
    expect(cameFrom(open, "/suppliers/new")).toBe("/bills/new");
    const back = stepTrail(open, "/bills/new", true);
    expect(cameFrom(back, "/bills/new")).toBe("/bills");
  });

  it("forgets a form once it is saved, so a new one goes back to the record it was opened from", () => {
    const t = walk(["/bills", false], ["/bills/new", true], ["/bills/b1", false], ["/bills/new", true]);
    expect(cameFrom(t, "/bills/new")).toBe("/bills/b1");
  });

  it("keeps one place for a form whose address changes as it is filled in", () => {
    const t = walk(["/customers/c1", false], ["/payments/new?customer=c1", true], ["/payments/new?customer=c1&currency=USD", true]);
    expect(urls(t)).toEqual(["/customers/c1", "/payments/new?customer=c1&currency=USD"]);
    expect(cameFrom(t, "/payments/new")).toBe("/customers/c1");
  });

  it("does not change when the same page is noted again", () => {
    const t = walk(["/bills", false]);
    expect(stepTrail(t, "/bills", false)).toBe(t);
  });

  it("is bounded", () => {
    const many = Array.from({ length: 40 }, (_, i): [string, boolean] => [`/customers/c${i}`, false]);
    expect(walk(...many).length).toBeLessThanOrEqual(12);
  });

  it("is never another site, a sign-in page or the company chooser", () => {
    for (const bad of ["https://elsewhere.example/x", "//elsewhere.example/x", "/\\elsewhere.example", "javascript:alert(1)", "", "bills", "/sign-in", "/company?next=/bills", "/verify/abc", "/reset/abc", "/invite/abc", "/sign-up"]) {
      expect(usablePage(bad), bad).toBe(false);
      expect(walk([bad, false])).toEqual([]);
    }
    expect(usablePage("/companies")).toBe(true);
    expect(usablePage(42)).toBe(false);
  });
});

describe("Cancel and Close", () => {
  const above = cancelTarget;

  it("go back to where the form was opened from", () => {
    expect(closeTarget({ from: "/customers/c1", pathname: "/invoices/new", above })).toBe("/customers/c1");
    expect(closeTarget({ from: "/customers/c1", cancel: "/journal", pathname: "/journal/reclassify", above })).toBe("/customers/c1");
  });

  it("else go where the form says, or to the page above", () => {
    expect(closeTarget({ from: null, cancel: "/inventory", pathname: "/inventory/count", above })).toBe("/inventory");
    expect(closeTarget({ from: null, pathname: "/bills/b1/edit", above })).toBe("/bills/b1");
    expect(closeTarget({ from: "https://elsewhere.example", pathname: "/bills/new", above })).toBe("/bills");
    expect(closeTarget({ from: "/bills/new?x=1", pathname: "/bills/new", above })).toBe("/bills");
  });

  it("are not there for a form that has none", () => {
    expect(closeTarget({ from: "/customers/c1", cancel: false, pathname: "/bills/new", above })).toBe(false);
  });
});
