import { describe, expect, it } from "vitest";
import { isBarePrefix, isOnlyCallingCode, normalisePhone, phoneOrEmpty, normaliseWebsite, phoneProblem, problemFor, websiteProblem, type FieldFacts } from "./validate";

const f = (over: Partial<FieldFacts>): FieldFacts => ({ kind: "text", value: "", required: false, label: "Name", ...over });

describe("problemFor", () => {
  it("asks for a required field by its label, and leaves optional empty fields alone", () => {
    expect(problemFor(f({ required: true, label: "Legal name" }))).toBe("Enter the legal name");
    expect(problemFor(f({ required: true, label: "TIN" }))).toBe("Enter the TIN");
    expect(problemFor(f({ required: true, kind: "select", label: "Country" }))).toBe("Choose the country");
    expect(problemFor(f({ required: true, label: "" }))).toBe("This is required");
    expect(problemFor(f({ required: true, value: "   " }))).toBe("Enter the name");
    expect(problemFor(f({ label: "Website (optional)", validate: "website" }))).toBeNull();
  });

  it("checks emails", () => {
    expect(problemFor(f({ kind: "email", value: "abebe@" }))).toBe("Enter an email like name@example.com");
    expect(problemFor(f({ kind: "email", value: "abebe@coffee.et" }))).toBeNull();
  });

  it("accepts a website without https://", () => {
    expect(problemFor(f({ validate: "website", value: "example.com" }))).toBeNull();
    expect(problemFor(f({ kind: "url", value: "www.coffee.com.et/about" }))).toBeNull();
    expect(problemFor(f({ validate: "website", value: "not a site" }))).toBe("Enter a website like example.com");
    expect(problemFor(f({ validate: "website", value: "ftp://example.com" }))).toBe("Enter a website like example.com");
  });

  it("treats a phone field holding only its country code as empty", () => {
    expect(problemFor(f({ validate: "phone", value: "+251 ", dial: "251" }))).toBeNull();
    expect(problemFor(f({ validate: "phone", value: "+251 ", dial: "251", required: true, label: "Phone" }))).toBe("Enter the phone");
    expect(problemFor(f({ validate: "phone", value: "+251 91", dial: "251" }))).toBe("This number is too short");
    expect(problemFor(f({ validate: "phone", value: "+251 911 234 567", dial: "251" }))).toBeNull();
    expect(problemFor(f({ kind: "tel", value: "call me" }))).toMatch(/^Enter a phone number like/);
  });

  it("checks lengths, numbers and patterns", () => {
    expect(problemFor(f({ value: "ab", minLength: 3 }))).toBe("Use at least 3 characters");
    expect(problemFor(f({ value: "abcd", maxLength: 3 }))).toBe("Use at most 3 characters");
    expect(problemFor(f({ kind: "number", value: "x" }))).toBe("Enter a number");
    expect(problemFor(f({ inputMode: "decimal", value: "5", min: "10" }))).toBe("Enter 10 or more");
    expect(problemFor(f({ inputMode: "decimal", value: "1,500", max: "1000" }))).toBe("Enter 1000 or less");
    expect(problemFor(f({ inputMode: "decimal", value: "abc" }))).toBeNull(); // amounts without limits are the API's to read
    expect(problemFor(f({ value: "123", pattern: "[0-9]{10}", message: "A TIN is 10 digits" }))).toBe("A TIN is 10 digits");
    expect(problemFor(f({ value: "0012345678", pattern: "[0-9]{10}" }))).toBeNull();
    expect(problemFor(f({ value: "x", pattern: "[" }))).toBeNull();
  });

  it("leaves fields that check themselves, or are switched off, to themselves", () => {
    expect(problemFor(f({ validate: "self", value: "32/13/2026" }))).toBeNull();
    expect(problemFor(f({ validate: "self", required: true, label: "Date" }))).toBe("Enter the date");
    expect(problemFor(f({ validate: "off", required: true }))).toBeNull();
  });
});

describe("normaliseWebsite", () => {
  it("adds https:// to a bare address", () => {
    expect(normaliseWebsite("example.com")).toBe("https://example.com");
    expect(normaliseWebsite(" http://example.com ")).toBe("http://example.com");
    expect(normaliseWebsite("")).toBe("");
    expect(websiteProblem("localhost:3000")).toBeNull();
  });
});

describe("normalisePhone", () => {
  it("writes numbers the international way for the country", () => {
    expect(normalisePhone("0911 234 567", "251")).toBe("+251 911 234 567");
    expect(normalisePhone("911234567", "251")).toBe("+251 911234567");
    expect(normalisePhone("00254 712 345 678", "251")).toBe("+254 712 345 678");
    expect(normalisePhone("254712345678", "254")).toBe("+254712345678");
    expect(normalisePhone("+44 20 7946 0958", "251")).toBe("+44 20 7946 0958");
    expect(normalisePhone("020 7946 0958", "44")).toBe("+44 20 7946 0958");
    expect(normalisePhone("(212) 555-0100", "1")).toBe("+1 (212) 555-0100");
    expect(normalisePhone("0911 234 567")).toBe("0911 234 567");
    expect(normalisePhone("", "251")).toBe("");
  });

  it("knows a field holding only the code", () => {
    expect(isBarePrefix("+251 ", "251")).toBe(true);
    expect(isBarePrefix("+1 268", "1 268")).toBe(true);
    expect(isBarePrefix("+251 9", "251")).toBe(false);
    expect(phoneProblem("+1 268 464 1234", "1 268")).toBeNull();
  });

  it("reads any country's calling code alone as no number, whatever the country picked", () => {
    for (const code of ["+", "+251", "+251 ", " +44 ", "+1 268"]) expect(isOnlyCallingCode(code)).toBe(true);
    for (const number of ["", "251", "+251 9112", "+251 911 234 567", "0911 234 567"]) expect(isOnlyCallingCode(number)).toBe(false);
    expect(phoneOrEmpty("+251 ")).toBe("");
    expect(phoneOrEmpty("+251 911 234 567")).toBe("+251 911 234 567");
  });
});
