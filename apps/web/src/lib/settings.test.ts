import { describe, expect, it } from "vitest";
import { requiredUnder, DELIVERY_NOTES_SHOWN, INTEREST_SHOWN, REMINDERS_SHOWN, reminderDays, settingsBody, TAX_REMINDERS_SHOWN, ISSUE_REPORTS_SHOWN, VAT_SHOWN, TEMPLATE_SHOWN, CLAIMS_SHOWN, ASSISTANT_SHOWN, GETTING_STARTED_WAS, CHECKS_SHOWN, QUESTIONS_SHOWN } from "./settings";

const form = (entries: [string, string][]) => {
  const f = new FormData();
  for (const [k, v] of entries) f.append(k, v);
  return f;
};

describe("settingsBody", () => {
  it("saves one settings tab without touching another's fields", () => {
    // The Sales tab's form: invoice template, reminders, interest. Nothing of the Company or Accounting tabs is sent.
    const sales = settingsBody(form([
      ["version", "v1"], [TEMPLATE_SHOWN, "1"], ["invoice_template.footer", "Thanks"], [REMINDERS_SHOWN, "1"], ["reminders.days", "7"],
      [INTEREST_SHOWN, "1"], ["late_interest.rate", ""],
    ]));
    expect(Object.keys(sales).sort()).toEqual(["invoice_template", "late_interest", "reminders", "version"]);
    // The Team tab's authenticator rule sends that alone.
    expect(settingsBody(form([["version", "v1"], ["authenticator", "everyone"]]))).toEqual({ version: "v1", authenticator: "everyone" });
  });

  it("sends only the fields on the form, so locked (disabled) fields are left alone", () => {
    const body = settingsBody(form([["version", "v1"], ["legal_name", " Abyssinia Coffee "], ["city", "Addis Ababa"]]));
    expect(body).toEqual({ version: "v1", legal_name: "Abyssinia Coffee", city: "Addis Ababa" });
    expect(body).not.toHaveProperty("base_currency");
  });

  it("sends the VAT registration with its number and date, an emptied date as from the start", () => {
    expect(settingsBody(form([["version", "v1"], [VAT_SHOWN, "1"], ["vat_registered", "on"], ["vat_number", "0012345678"], ["vat_registered_on", ""]])))
      .toEqual({ version: "v1", vat_registered: true, vat_number: "0012345678", vat_registered_on: null });
  });

  it("clears an emptied optional field", () => {
    expect(settingsBody(form([["version", "v1"], ["trading_name", "  "]]))).toEqual({ version: "v1", trading_name: null });
  });

  it("sends an emptied tax number or phone as it is, for the API to ask for it", () => {
    expect(settingsBody(form([["version", "v1"], ["tin", " "], ["phone", ""]]))).toEqual({ version: "v1", tin: "", phone: "" });
  });

  it("reads the fiscal year start as a number and the VAT box only when it was shown", () => {
    expect(settingsBody(form([["version", "v1"], ["fiscal_year_start_month", "7"], [VAT_SHOWN, "1"]]))).toEqual({
      version: "v1", fiscal_year_start_month: 7, vat_registered: false,
    });
    expect(settingsBody(form([["version", "v1"], [VAT_SHOWN, "1"], ["vat_registered", "on"]]))).toEqual({ version: "v1", vat_registered: true });
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("vat_registered");
  });
});

describe("approval limits", () => {
  it("are sent without separators, and an emptied one as null (no limit)", () => {
    const f = new FormData();
    f.append("version", "v1");
    f.append("approval.invoice_above", "50,000");
    f.append("approval.bill_above", "");
    f.append("approval.journal_above", " 10000.50 ");
    expect(settingsBody(f)).toEqual({ version: "v1", approval: { invoice_above: "50000", bill_above: null, journal_above: "10000.50" } });
    const none = new FormData();
    none.append("version", "v1");
    expect(settingsBody(none)).not.toHaveProperty("approval");
  });
});

describe("payment reminders", () => {
  it("reads the days after the due date, at most three", () => {
    expect(reminderDays("7, 30")).toEqual([7, 30]);
    expect(reminderDays(" 3 14;30 60 ")).toEqual([3, 14, 30]);
    expect(reminderDays("")).toEqual([]);
  });
  it("sends the reminder settings only when the form showed them", () => {
    expect(settingsBody(form([["version", "v1"]]))).toEqual({ version: "v1" });
    expect(settingsBody(form([["version", "v1"], [REMINDERS_SHOWN, "1"], ["reminders.days", "7, 30"]]))).toEqual({
      version: "v1", reminders: { enabled: false, days: [7, 30] },
    });
    expect(settingsBody(form([["version", "v1"], [REMINDERS_SHOWN, "1"], ["reminders.enabled", "on"], ["reminders.days", "14"]])).reminders)
      .toEqual({ enabled: true, days: [14] });
  });
});

describe("invoice template", () => {
  it("is sent only when its fields were on the form, a colour only as #RRGGBB", () => {
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("invoice_template");
    expect(settingsBody(form([["version", "v1"], [TEMPLATE_SHOWN, "1"], ["invoice_template.accent", "#0C7C59"], ["invoice_template.payment_details", " CBE 1000 "],
      ["invoice_template.footer", ""], ["invoice_template.terms_quote", " Valid for 30 days. "]])).invoice_template)
      .toEqual({ accent: "#0C7C59", payment_details: "CBE 1000", footer: null, terms_invoice: null, terms_quote: "Valid for 30 days.", terms_sales_order: null, terms_purchase_order: null });
    expect((settingsBody(form([["version", "v1"], [TEMPLATE_SHOWN, "1"], ["invoice_template.accent", "red"]])).invoice_template as { accent: unknown }).accent).toBeNull();
  });
});

describe("tax return reminders", () => {
  it("sends the switch only when the form showed it, unticked as off", () => {
    expect(settingsBody(form([["version", "v1"], [TAX_REMINDERS_SHOWN, "1"]])).tax_reminders).toBe(false);
    expect(settingsBody(form([["version", "v1"], [TAX_REMINDERS_SHOWN, "1"], ["tax_reminders", "on"]])).tax_reminders).toBe(true);
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("tax_reminders");
    expect(settingsBody(form([["version", "v1"], [ISSUE_REPORTS_SHOWN, "1"]])).issue_reports).toBe(false);
    expect(settingsBody(form([["version", "v1"], [ISSUE_REPORTS_SHOWN, "1"], ["issue_reports", "on"]])).issue_reports).toBe(true);
  });
});

describe("the assistant", () => {
  it("sends the switch only when the company form showed it, unticked as off", () => {
    expect(settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"]])).assistant).toEqual({ enabled: false });
    expect(settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"], ["assistant", "on"]])).assistant).toEqual({ enabled: true });
    // The checks before saving: each one shown and not ticked is switched off; none shown, none sent.
    expect(settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"], ["assistant", "on"], [CHECKS_SHOWN, "duplicate"], ["check.duplicate", "on"], [CHECKS_SHOWN, "old_date"]])).assistant)
      .toEqual({ enabled: true, checks_off: ["old_date"] });
    // 166: keeping the unanswered questions, sent only when its box was on the form.
    expect(settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"], ["assistant", "on"], [QUESTIONS_SHOWN, "1"]])).assistant).toEqual({ enabled: true, questions: false });
    expect(settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"], ["assistant", "on"], [QUESTIONS_SHOWN, "1"], ["questions", "on"]])).assistant).toEqual({ enabled: true, questions: true });
    // Getting started is sent only when its box was changed: left as it stood, the company has still not chosen.
    const started = (was: string, ticked: boolean) => settingsBody(form([["version", "v1"], [ASSISTANT_SHOWN, "1"], ["assistant", "on"], [GETTING_STARTED_WAS, was],
      ...(ticked ? [["getting_started", "on"] as [string, string]] : [])])).assistant;
    expect(started("1", true)).toEqual({ enabled: true });
    expect(started("0", false)).toEqual({ enabled: true });
    expect(started("1", false)).toEqual({ enabled: true, getting_started: false });
    expect(started("0", true)).toEqual({ enabled: true, getting_started: true });
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("assistant");
  });
});

describe("delivery notes (153)", () => {
  it("sends the switch only when the sales form showed it, unticked as off", () => {
    expect(settingsBody(form([["version", "v1"], [DELIVERY_NOTES_SHOWN, "1"]])).delivery_notes).toBe(false);
    expect(settingsBody(form([["version", "v1"], [DELIVERY_NOTES_SHOWN, "1"], ["delivery_notes", "on"]])).delivery_notes).toBe(true);
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("delivery_notes");
  });
});

describe("authenticator app", () => {
  it("sends one of the three choices, nothing else", () => {
    expect(settingsBody(form([["version", "v1"], ["authenticator", "everyone"]])).authenticator).toBe("everyone");
    expect(settingsBody(form([["version", "v1"], ["authenticator", "optional"]])).authenticator).toBe("optional");
    expect(settingsBody(form([["version", "v1"], ["authenticator", "nobody"]]))).not.toHaveProperty("authenticator");
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("authenticator");
  });
});

describe("interest on late payment", () => {
  it("sends the rate and account only when the form showed them, an empty rate as none", () => {
    expect(settingsBody(form([["version", "v1"], [INTEREST_SHOWN, "1"], ["late_interest.rate", " 18 % "], ["late_interest.account_id", "acc-1"]])).late_interest)
      .toEqual({ rate: "18", account_id: "acc-1" });
    expect(settingsBody(form([["version", "v1"], [INTEREST_SHOWN, "1"], ["late_interest.rate", ""], ["late_interest.account_id", "acc-1"]])).late_interest)
      .toEqual({ rate: null, account_id: null });
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("late_interest");
  });
});

describe("expense claim rates", () => {
  it("sends both kinds when the form showed them, an emptied rate as not offered", () => {
    const body = settingsBody(form([["version", "v1"], [CLAIMS_SHOWN, "1"], ["claims.mileage.rate", " 12.50 "], ["claims.mileage.account_id", "acc-2"],
      ["claims.per_diem.rate", ""], ["claims.per_diem.account_id", "acc-3"]]));
    expect(body.claims).toEqual({ mileage: { rate: "12.50", account_id: "acc-2" }, per_diem: { rate: null, account_id: null } });
    expect(settingsBody(form([["version", "v1"]]))).not.toHaveProperty("claims");
  });
});

describe("requiredUnder", () => {
  const people = [{ name: "Abebe", role: "owner", me: true }, { name: "Sara", role: "admin", me: false }, { name: "Dawit", role: "bookkeeper", me: false }];
  it("names who a choice would send to set up an authenticator app", () => {
    expect(requiredUnder("owners_admins", people).map((p) => p.name)).toEqual(["Abebe", "Sara"]);
    expect(requiredUnder("everyone", people).map((p) => p.name)).toEqual(["Abebe", "Sara", "Dawit"]);
    expect(requiredUnder("optional", people)).toEqual([]);
  });
});
