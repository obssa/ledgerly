import type { Tour } from "@/lib/assist/tours";

export const taxRates: Tour = {
  id: "tax-rates",
  title: "Set up tax rates",
  start: "/tax/rates",
  section: "tax/tax-centre#tax-rates",
  may: "tax.manage",
  steps: [
    { title: "Set up tax rates", text: "Your country's usual rates were installed with your company. This tour shows where they are and how one is added. Have your tax adviser confirm a rate before you add it. Nothing is saved until you press Add rate yourself." },
    { target: "section[aria-label=\"Rates\"]", title: "Rates", text: "The rates your invoices, bills and payments use, each with its code, kind, rate and the day it takes effect." },
    { target: "section[aria-label=\"Add a rate\"]", title: "Add a rate", text: "A new rate is added here. A rate is never changed: when the law changes, the same code is added again from the day the new rate starts, and earlier documents keep the old one." },
    { target: "#rate-code", title: "Code", text: "A short code of letters and digits, such as VAT15. It is what shows in the Tax lists on your forms." },
    { target: "#rate-name", title: "Name", text: "What the rate is called in full, as it should read on documents." },
    { target: "#rate-kind", title: "Kind", text: "What sort of tax it is, such as VAT, turnover tax or withholding. It decides which return the tax is counted in." },
    { target: "#rate-rate", title: "Rate (%)", text: "The percentage, for example 15." },
    { target: "#rate-from", title: "Takes effect on", text: "The first day the rate applies. Documents dated before it keep the rate that applied then." },
    { target: "section[aria-label=\"Add a rate\"] button[type=\"submit\"]", title: "Add rate", text: "Press this yourself once the rate is confirmed. Each rate added is recorded in the audit log." },
    { title: "That is tax rates", text: "Whether your company charges VAT at all is set in Settings, Accounting, under VAT registration. Press Help at any time to ask how." },
  ],
};
