import { describe, expect, it } from "vitest";
import { nextTip, tipsAllowed, type TipField } from "./fullText";

const field = (f: Partial<TipField>): TipField => ({ kind: "text", name: "", id: "", autocomplete: "", explained: false, ...f });

describe("which fields get a full-text tip", () => {
  it("takes closed lists and single-line text boxes", () => {
    for (const kind of ["select", "text", "search", "email", "url", "tel"]) expect(tipsAllowed(field({ kind }))).toBe(true);
    for (const kind of ["password", "hidden", "checkbox", "date", "number", "file"]) expect(tipsAllowed(field({ kind }))).toBe(false);
  });

  it("leaves lists of several rows or choices alone", () => {
    expect(tipsAllowed(field({ kind: "select", multiple: true }))).toBe(false);
  });

  it("leaves fields LiveValidation explains with their title alone", () => {
    expect(tipsAllowed(field({ explained: true }))).toBe(false);
  });

  it("never shows a secret or a sign-in code", () => {
    expect(tipsAllowed(field({ name: "client_secret" }))).toBe(false);
    expect(tipsAllowed(field({ id: "api-token" }))).toBe(false);
    expect(tipsAllowed(field({ name: "otp" }))).toBe(false);
    expect(tipsAllowed(field({ name: "code", autocomplete: "one-time-code" }))).toBe(false);
    expect(tipsAllowed(field({ name: "current", autocomplete: "current-password" }))).toBe(false);
    expect(tipsAllowed(field({ name: "footprint" }))).toBe(true);
  });
});

describe("the tip a field shows", () => {
  const none = { title: "", mine: null };

  it("shows the full text while it does not fit, without the tree's indent", () => {
    expect(nextTip(none, "    6300 Telephone and internet", true)).toEqual({ title: "6300 Telephone and internet", mine: "6300 Telephone and internet" });
  });

  it("does nothing while the text fits and no tip was given", () => {
    expect(nextTip(none, "Rent", false)).toBeNull();
    expect(nextTip(none, "   ", true)).toBeNull();
  });

  it("takes its tip away once the text fits or is cleared", () => {
    const tipped = { title: "A long description", mine: "A long description" };
    expect(nextTip(tipped, "A long description", false)).toEqual({ title: null, mine: null });
    expect(nextTip(tipped, "", true)).toEqual({ title: null, mine: null });
  });

  it("follows the text as it changes, and leaves a current tip as it is", () => {
    const tipped = { title: "A long description", mine: "A long description" };
    expect(nextTip(tipped, "A longer description", true)).toEqual({ title: "A longer description", mine: "A longer description" });
    expect(nextTip(tipped, "A long description", true)).toBeNull();
  });

  it("never replaces a title the page set itself", () => {
    expect(nextTip({ title: "Choose the bank account", mine: null }, "1100 Commercial Bank of Ethiopia", true)).toBeNull();
    // The page changed the title given here: it is the page's now.
    expect(nextTip({ title: "Locked by the period close", mine: "Old text" }, "Old text", true)).toEqual({ title: "Locked by the period close", mine: null });
  });
});
