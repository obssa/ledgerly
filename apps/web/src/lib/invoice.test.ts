import { describe, expect, it } from "vitest";
import { exemptRateFor, invoiceBody, invoiceRecipients, parseLines, savedEmailIfOther, splitEmails } from "./invoice";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("invoiceBody", () => {
  it("sends the header, the lines from their JSON field, and leaves empty optional fields out", () => {
    const lines = JSON.stringify([{ description: " Coffee ", quantity: "240", unit_price: "1,150.00", account_id: "a1", tax_rate_id: "vat15" }]);
    expect(invoiceBody(form([
      ["contact_id", "c1"], ["issue_date", "2026-11-02"], ["due_date", ""], ["currency", "ETB"], ["lines", lines], ["notes", ""],
    ]))).toEqual({
      contact_id: "c1", issue_date: "2026-11-02", currency: "ETB", prices_include_tax: false,
      lines: [{ description: "Coffee", quantity: "240", unit_price: "1150.00", account_id: "a1", tax_rate_id: "vat15" }],
    });
  });

  it("keeps the rate and the typed number when given, and VAT-inclusive prices", () => {
    expect(invoiceBody(form([["fx_rate", "134.5233"], ["number", "A-000123"], ["prices_include_tax", "on"], ["lines", "[]"]]))).toMatchObject({
      fx_rate: "134.5233", number: "A-000123", prices_include_tax: true, lines: [],
    });
  });

  it("leaves the next number shown unsent when it is kept, so the server takes the next free one; a typed one is sent", () => {
    const kept = invoiceBody(form([["number", "INV-2027-0022"], ["number_suggested", "INV-2027-0022"], ["lines", "[]"]]));
    expect(kept).not.toHaveProperty("number");
    expect(kept).not.toHaveProperty("number_suggested");
    expect(invoiceBody(form([["number", "202601-22"], ["number_suggested", "INV-2027-0022"], ["lines", "[]"]]))).toMatchObject({ number: "202601-22" });
  });

  it("sends an expense's payment method with the kind it works like, and the kind alone without one (173)", () => {
    expect(invoiceBody(form([["payment_method", "mobile_money"], ["payment_method_id", "pm-telebirr"], ["payment_method_choice", "pm-telebirr"], ["lines", "[]"]])))
      .toMatchObject({ payment_method: "mobile_money", payment_method_id: "pm-telebirr" });
    const kindOnly = invoiceBody(form([["payment_method", "cash"], ["payment_method_id", ""], ["lines", "[]"]]));
    expect(kindOnly).toMatchObject({ payment_method: "cash" });
    expect(kindOnly).not.toHaveProperty("payment_method_id");
    expect(kindOnly).not.toHaveProperty("payment_method_choice");
  });

  it("sends Amounts are, and inclusive as prices that include tax", () => {
    expect(invoiceBody(form([["tax_mode", "out_of_scope"], ["lines", "[]"]]))).toMatchObject({ tax_mode: "out_of_scope", prices_include_tax: false });
    expect(invoiceBody(form([["tax_mode", "inclusive"], ["lines", "[]"]]))).toMatchObject({ tax_mode: "inclusive", prices_include_tax: true });
    expect(invoiceBody(form([["tax_mode", "anything"], ["lines", "[]"]]))).not.toHaveProperty("tax_mode");
  });

  it("sends the class, location and custom fields of the document, and each line's service date, class and location", () => {
    const lines = JSON.stringify([{ description: "Roasting", quantity: "1", unit_price: "10", account_id: "a1", service_date: "2026-10-31", class_id: "c1", location_id: "", tax_rate_id: "" }]);
    expect(invoiceBody(form([["class_id", "c9"], ["location_id", ""], ["custom_fields.PO number", " HGK-77 "], ["lines", lines]]))).toMatchObject({
      class_id: "c9", custom_fields: { "PO number": "HGK-77" },
      lines: [{ description: "Roasting", quantity: "1", unit_price: "10", account_id: "a1", tax_rate_id: null, service_date: "2026-10-31", class_id: "c1" }],
    });
    expect(invoiceBody(form([["lines", "[]"]]))).not.toHaveProperty("custom_fields");
  });

  it("sends the addresses, email and shipping shown on the form, an emptied one as null, and leaves out those not shown", () => {
    const body = invoiceBody(form([["billing_address", " Bole Road\nAddis Ababa "], ["email_to", "ap@hotel.example"], ["email_cc", ""], ["ship_via", "Ethiopian Cargo"], ["lines", "[]"]]));
    expect(body).toMatchObject({ billing_address: "Bole Road\nAddis Ababa", email_to: "ap@hotel.example", email_cc: null, ship_via: "Ethiopian Cargo" });
    expect(body).not.toHaveProperty("shipping_address");
  });

  it("sends the term with the due date it set, and no term when none is chosen", () => {
    expect(invoiceBody(form([["payment_terms_id", "t30"], ["due_date", "2026-12-02"], ["lines", "[]"]]))).toMatchObject({ payment_terms_id: "t30", due_date: "2026-12-02" });
    expect(invoiceBody(form([["payment_terms_id", ""], ["lines", "[]"]]))).not.toHaveProperty("payment_terms_id");
  });

  it("sends an expense's or cash sale's tax withheld with its certificate, none as zero, and nothing when the form has no field", () => {
    expect(invoiceBody(form([["withholding", "1,060.50"], ["withholding_certificate", " WHT-0042 "], ["lines", "[]"]]))).toMatchObject({ withholding: "1060.50", withholding_certificate: "WHT-0042" });
    expect(invoiceBody(form([["withholding", "60"], ["lines", "[]"]]))).toMatchObject({ withholding: "60", withholding_certificate: null });
    // Emptied: nothing withheld, and the certificate goes with it.
    expect(invoiceBody(form([["withholding", ""], ["withholding_certificate", "WHT-0042"], ["lines", "[]"]]))).toMatchObject({ withholding: "0", withholding_certificate: null });
    expect(invoiceBody(form([["lines", "[]"]]))).not.toHaveProperty("withholding");
  });

  it("sends the withholding lines (179) as a list: the tax, what it is worked out on and the amount, with the certificate", () => {
    const lines = JSON.stringify([{ tax_rate_id: "w3", base: "2,000.00", amount: "60.00" }, { tax_rate_id: null, base: null, amount: "15" }]);
    const body = invoiceBody(form([["withholdings", lines], ["withholding_certificate", " WHT-0042 "], ["lines", "[]"]]));
    expect(body.withholdings).toEqual([{ tax_rate_id: "w3", base: "2000.00", amount: "60.00" }, { tax_rate_id: null, base: null, amount: "15" }]);
    expect(body).toMatchObject({ withholding_certificate: "WHT-0042" });
    // The lines are what is saved: the whole amount is not sent beside them.
    expect(body).not.toHaveProperty("withholding");
    // No line: nothing withheld, and the certificate goes with it.
    expect(invoiceBody(form([["withholdings", "[]"], ["withholding_certificate", "WHT-0042"], ["lines", "[]"]]))).toMatchObject({ withholdings: [], withholding_certificate: null });
    // Not a list: none, so the API keeps its rules.
    expect(invoiceBody(form([["withholdings", "{oops"], ["lines", "[]"]]))).toMatchObject({ withholdings: [] });
  });
});

describe("parseLines", () => {
  it("turns anything that is not a list of lines into no lines, so the API names the problem", () => {
    expect(parseLines("not json")).toEqual([]);
    expect(parseLines('{"a":1}')).toEqual([]);
    expect(parseLines(null)).toEqual([]);
    expect(parseLines('[{"description":"x","tax_rate_id":""}]')).toEqual([{ description: "x", quantity: "", unit_price: "", account_id: "", tax_rate_id: null }]);
  });
});

describe("stock lines", () => {
  it("keeps a line's item and the document's warehouse", () => {
    const f = new FormData();
    f.append("contact_id", "c1");
    f.append("warehouse_id", "w1");
    f.append("salesperson_id", "u1");
    f.append("lines", JSON.stringify([{ description: "Coffee", quantity: "2", unit_price: "1,150", account_id: "a1", tax_rate_id: null, item_id: "i1" }, { description: "Fee", quantity: "1", unit_price: "10", account_id: "a1", item_id: "" }]));
    const body = invoiceBody(f);
    expect(body.warehouse_id).toBe("w1");
    expect(body.salesperson_id).toBe("u1");
    expect(body.lines).toEqual([
      { description: "Coffee", quantity: "2", unit_price: "1150", account_id: "a1", tax_rate_id: null, item_id: "i1" },
      { description: "Fee", quantity: "1", unit_price: "10", account_id: "a1", tax_rate_id: null },
    ]);
  });
});

describe("lines made from a sales order", () => {
  it("keep the order line they deliver, and a line without one sends none", () => {
    const lines = parseLines(JSON.stringify([
      { description: "Bags", quantity: "3", unit_price: "100", account_id: "a", tax_rate_id: null, source_line_id: "0a1b2c3d-0000-4000-8000-000000000001" },
      { description: "Extra", quantity: "1", unit_price: "5", account_id: "a", tax_rate_id: null, source_line_id: "" },
    ]));
    expect(lines[0].source_line_id).toBe("0a1b2c3d-0000-4000-8000-000000000001");
    expect("source_line_id" in lines[1]).toBe(false);
  });

  it("keeps a bill line's batch and expiry (074), the expiry only with a batch", () => {
    const lines = parseLines(JSON.stringify([
      { description: "Milk", quantity: "6", unit_price: "200", account_id: "a", tax_rate_id: null, batch_number: " L-2601 ", batch_expires_on: "2027-01-31" },
      { description: "Milk", quantity: "1", unit_price: "200", account_id: "a", tax_rate_id: null, batch_number: "", batch_expires_on: "2027-01-31" },
    ]));
    expect(lines[0]).toMatchObject({ batch_number: "L-2601", batch_expires_on: "2027-01-31" });
    expect("batch_number" in lines[1] || "batch_expires_on" in lines[1]).toBe(false);
  });

  it("keeps a line's unit (072), and leaves it out when the line is in the item's own unit", () => {
    const lines = parseLines(JSON.stringify([
      { description: "Cartons", quantity: "2", unit_price: "600", account_id: "a", tax_rate_id: null, unit_id: " 0a1b2c3d-0000-4000-8000-000000000009 " },
      { description: "Bags", quantity: "3", unit_price: "50", account_id: "a", tax_rate_id: null, unit_id: "" },
    ]));
    expect(lines[0].unit_id).toBe("0a1b2c3d-0000-4000-8000-000000000009");
    expect("unit_id" in lines[1]).toBe(false);
  });
});

describe("exemptRateFor", () => {
  const rates = [{ id: "vat15", code: "VAT15" }, { id: "vat0", code: "VAT0" }, { id: "exempt", code: "EXEMPT" }];
  it("starts an exempt customer's lines on the VAT exempt rate", () => {
    expect(exemptRateFor({ tax_exempt: true }, rates)).toBe("exempt");
  });
  it("leaves anyone else, and a form without the exempt rate, on the usual rate", () => {
    expect(exemptRateFor({ tax_exempt: false }, rates)).toBeNull();
    expect(exemptRateFor({}, rates)).toBeNull();
    expect(exemptRateFor(undefined, rates)).toBeNull();
    expect(exemptRateFor({ tax_exempt: true }, rates.filter((r) => r.code !== "EXEMPT"))).toBeNull();
  });
});

describe("invoiceRecipients", () => {
  it("sends to the invoice's own Customer email first, every address of it", () => {
    expect(invoiceRecipients("accounts@sheba.et; ceo@sheba.et", "info@sheba.et")).toEqual(["accounts@sheba.et", "ceo@sheba.et"]);
    expect(invoiceRecipients("billing@sheba.et", null)).toEqual(["billing@sheba.et"]);
  });
  it("falls back to the customer's email, and is empty without either", () => {
    expect(invoiceRecipients(" ", "info@sheba.et")).toEqual(["info@sheba.et"]);
    expect(invoiceRecipients(null, null)).toEqual([]);
  });
});

describe("savedEmailIfOther", () => {
  it("is nothing when the email goes to the one address saved on the customer, whatever the letter case", () => {
    expect(savedEmailIfOther("info@sheba.et", "info@sheba.et")).toBeNull();
    expect(savedEmailIfOther(" INFO@Sheba.et ", "info@sheba.et")).toBeNull();
  });
  it("names the saved address when the email goes somewhere else, or to more people", () => {
    expect(savedEmailIfOther("accounts@sheba.et", "info@sheba.et")).toBe("info@sheba.et");
    expect(savedEmailIfOther("info@sheba.et, ceo@sheba.et", "info@sheba.et")).toBe("info@sheba.et");
  });
  it("says nothing when no address is typed or none is saved", () => {
    expect(savedEmailIfOther("", "info@sheba.et")).toBeNull();
    expect(savedEmailIfOther("accounts@sheba.et", null)).toBeNull();
  });
  it("splits a To box on commas and semicolons", () => {
    expect(splitEmails(" a@x.et; b@x.et ,, c@x.et ")).toEqual(["a@x.et", "b@x.et", "c@x.et"]);
  });
});
