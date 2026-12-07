import { describe, expect, it } from "vitest";
import { formatTyped, groupAmount, isGrouped, padMoney, plainAmount } from "./amountFormat";

/** "12|34" → value "1234", caret 2: the bar is where the caret is. */
function at(s: string) {
  const caret = s.indexOf("|");
  return { value: s.replace("|", ""), caret: caret < 0 ? s.length : caret };
}
function show(r: { value: string; caret: number }) {
  return r.value.slice(0, r.caret) + "|" + r.value.slice(r.caret);
}
function typed(s: string) {
  const { value, caret } = at(s);
  return show(formatTyped(value, caret));
}

describe("amounts as they are typed", () => {
  it("groups the whole part by three and keeps the decimals as typed", () => {
    expect(formatTyped("1234567.5").value).toBe("1,234,567.5");
    expect(formatTyped("1234567").value).toBe("1,234,567");
    expect(formatTyped("123").value).toBe("123");
    expect(formatTyped("1000.123456").value).toBe("1,000.123456");
    expect(formatTyped("-1234.5").value).toBe("-1,234.5");
    expect(formatTyped("12345678901234567890").value).toBe("12,345,678,901,234,567,890");
  });

  it("never adds digits while typing", () => {
    expect(formatTyped("").value).toBe("");
    expect(formatTyped("-").value).toBe("-");
    expect(formatTyped(".").value).toBe(".");
    expect(formatTyped("0.").value).toBe("0.");
    expect(formatTyped("1000.").value).toBe("1,000.");
    expect(formatTyped("0.50").value).toBe("0.50");
  });

  it("tidies what is pasted", () => {
    expect(formatTyped("1,2,3").value).toBe("123");
    expect(formatTyped("1 234.5").value).toBe("1,234.5");
    expect(formatTyped("ETB 1,234.50").value).toBe("1,234.50");
    expect(formatTyped("1.2.3").value).toBe("1.23");
    expect(formatTyped("5-").value).toBe("5");
    expect(formatTyped("--5").value).toBe("-5");
    expect(formatTyped("007").value).toBe("7");
    expect(formatTyped("00").value).toBe("0");
    expect(formatTyped("-0012").value).toBe("-12");
  });

  it("keeps the caret beside the same digit", () => {
    expect(typed("1234|")).toBe("1,234|");
    expect(typed("1|234")).toBe("1|,234");
    expect(typed("12|34")).toBe("1,2|34");
    expect(typed("|1234")).toBe("|1,234");
    expect(typed("1,2345|67")).toBe("1,234,5|67");
    expect(typed("123,4|56.5")).toBe("123,4|56.5");
    expect(typed("12,3456|.5")).toBe("123,456|.5");
    expect(typed("0|5")).toBe("|5");
    expect(typed("05|")).toBe("5|");
    expect(typed("-|1234")).toBe("-|1,234");
  });

  it("deletes the digit beside a comma when only the comma was deleted", () => {
    // "1,|234" Backspace: the browser takes the comma; the 1 goes with it
    const back = formatTyped("1234", 1, { previous: "1,234", direction: "backward" });
    expect(show(back)).toBe("|234");
    // "1|,234" Delete: the 2 goes
    const fwd = formatTyped("1234", 1, { previous: "1,234", direction: "forward" });
    expect(show(fwd)).toBe("1|34");
    // "12,|345,678" Backspace
    expect(show(formatTyped("12345,678", 2, { previous: "12,345,678", direction: "backward" }))).toBe("1|,345,678");
    // an ordinary Backspace over a digit is left alone
    expect(show(formatTyped("1,24", 3, { previous: "1,234", direction: "backward" }))).toBe("12|4");
  });

  it("writes money with two decimals once the field is left", () => {
    expect(padMoney("1234567.5")).toBe("1,234,567.50");
    expect(padMoney("1234")).toBe("1,234.00");
    expect(padMoney(".5")).toBe("0.50");
    expect(padMoney("1,000.")).toBe("1,000.00");
    expect(padMoney("-12")).toBe("-12.00");
    expect(padMoney("1.005")).toBe("1.005"); // never rounded away; the check says it has too many decimals
    expect(padMoney("")).toBe("");
    expect(padMoney("-")).toBe("-");
    expect(padMoney("12", 0)).toBe("12");
    expect(padMoney("1234.5", 0)).toBe("1,234.5");
  });

  it("reads back without the separators", () => {
    expect(plainAmount("1,234,567.50")).toBe("1234567.50");
    expect(plainAmount("1 234")).toBe("1234");
    expect(isGrouped("1,234.50")).toBe(true);
    expect(isGrouped("-12,000")).toBe(true);
    expect(isGrouped("1234.50")).toBe(false);
    expect(isGrouped("1,2")).toBe(false);
    expect(isGrouped("Addis, Bole")).toBe(false);
  });
});

describe("stored amounts as a form opens with them", () => {
  it("groups them, decimals as stored", () => {
    expect(groupAmount("1234567.50")).toBe("1,234,567.50");
    expect(groupAmount("-12000")).toBe("-12,000");
    expect(groupAmount("2.5")).toBe("2.5");
    expect(groupAmount("0.00")).toBe("0.00");
    expect(groupAmount(1500)).toBe("1,500");
  });

  it("keeps an empty value empty, and reads back as stored", () => {
    expect(groupAmount("")).toBe("");
    expect(groupAmount(null)).toBe("");
    expect(groupAmount(undefined)).toBe("");
    expect(groupAmount("  ")).toBe("");
    expect(plainAmount(groupAmount("98765432.10"))).toBe("98765432.10");
  });
});
