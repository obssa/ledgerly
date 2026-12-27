import { describe, expect, it } from "vitest";
import { customerBody, DELIVERY_SAME, EXEMPT_SHOWN } from "./customers";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("customerBody", () => {
  it("sends the fields on the form, clears emptied ones and keeps amounts as decimal strings", () => {
    expect(customerBody(form([
      ["name", " Sheger Grand Hotel "], ["tax_id", ""], ["email", "ap@sheger.example"], ["payment_terms_days", "15"],
      ["credit_limit", "250,000.00"],
    ]))).toEqual({ name: "Sheger Grand Hotel", tax_id: null, email: "ap@sheger.example", payment_terms_days: 15, credit_limit: "250000.00" });
  });

  it("sends the usual term, and none as null so the days they had stay", () => {
    expect(customerBody(form([["payment_terms_id", "t60"]]))).toEqual({ payment_terms_id: "t60" });
    expect(customerBody(form([["payment_terms_id", ""]]))).toEqual({ payment_terms_id: null });
  });

  it("builds addresses without empty parts and with an upper-case country", () => {
    expect(customerBody(form([["address.line1", "Bole Road"], ["address.city", "Addis Ababa"], ["address.line2", ""], ["address.country", "et"]]))).toEqual({
      address: { line1: "Bole Road", city: "Addis Ababa", country: "ET" },
    });
  });

  it("keeps a delivery address of the customer's own, and clears it when it is the same as the billing address", () => {
    expect(customerBody(form([["delivery_address.line1", "Warehouse 4"], ["delivery_address.city", "Adama"], ["delivery_address.country", "et"]]))).toEqual({
      delivery_address: { line1: "Warehouse 4", city: "Adama", country: "ET" },
    });
    expect(customerBody(form([[DELIVERY_SAME, "1"]]))).toEqual({ delivery_address: {} });
    // Ticked again after an address was typed: the fields are still sent, out of sight, and are not kept.
    expect(customerBody(form([[DELIVERY_SAME, "1"], ["delivery_address.line1", "Warehouse 4"], ["delivery_address.country", "ET"]]))).toEqual({ delivery_address: {} });
    // The country starts as the billing one: with nothing else typed there is no delivery address.
    expect(customerBody(form([["delivery_address.line1", ""], ["delivery_address.country", "ET"]]))).toEqual({ delivery_address: {} });
  });

  it("sends a phone holding only a calling code as none", () => {
    expect(customerBody(form([["phone", "+251 "]]))).toEqual({ phone: null });
    expect(customerBody(form([["phone", " +44 20 7946 0958 "]]))).toEqual({ phone: "+44 20 7946 0958" });
  });

  it("reads the exemption box only when it was shown, and an empty credit limit as none", () => {
    expect(customerBody(form([[EXEMPT_SHOWN, "1"], ["credit_limit", ""]]))).toEqual({ tax_exempt: false, credit_limit: null });
    expect(customerBody(form([[EXEMPT_SHOWN, "1"], ["tax_exempt", "on"], ["tax_exempt_reason", "Embassy"]]))).toEqual({ tax_exempt: true, tax_exempt_reason: "Embassy" });
  });
});

describe("price list", () => {
  it("sends the list chosen, and none as null", () => {
    expect(customerBody(form([["price_list_id", "pl-1"]]))).toEqual({ price_list_id: "pl-1" });
    expect(customerBody(form([["price_list_id", ""]]))).toEqual({ price_list_id: null });
  });
});
