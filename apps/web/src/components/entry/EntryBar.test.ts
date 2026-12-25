import { describe, expect, it } from "vitest";
import { cancelTarget, isSaveKey } from "./EntryBar";

const key = (k: Partial<KeyboardEvent>) => ({ key: "Enter", ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...k });

describe("the save bar", () => {
  it("cancels to the page above", () => {
    expect(cancelTarget("/bills/new")).toBe("/bills");
    expect(cancelTarget("/bills/0b9c/edit")).toBe("/bills/0b9c");
    expect(cancelTarget("/invoices/0b9c/credit-note")).toBe("/invoices/0b9c");
    expect(cancelTarget("/journal/new")).toBe("/journal");
  });

  it("saves on Ctrl+Enter or Cmd+Enter only", () => {
    expect(isSaveKey(key({ ctrlKey: true }))).toBe(true);
    expect(isSaveKey(key({ metaKey: true }))).toBe(true);
    expect(isSaveKey(key({}))).toBe(false);
    expect(isSaveKey(key({ ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSaveKey(key({ key: "s", ctrlKey: true }))).toBe(false);
  });
});
