import type { Tour } from "@/lib/assist/tours";

export const vatReturn: Tour = {
  id: "vat-return",
  title: "Prepare the VAT return",
  start: "/tax",
  section: "tax/vat#check-the-vat-return-worksheet",
  may: "tax.view",
  steps: [
    { title: "Prepare the VAT return", text: "The tax centre works out your VAT return from the invoices, bills and expenses you posted. This tour shows how to check it before you file. It changes nothing." },
    { target: "nav[aria-label=\"Return\"]", title: "Which return", text: "VAT opens first. The other tabs are the withholding tax and turnover tax returns." },
    { target: "[data-assist=\"report-period\"]", title: "Report period", text: "Open this to choose the month the return is for, usually Last month, and press Run report." },
    { target: "section[aria-label=\"Figures\"]", title: "Figures", text: "Output VAT is what you charged on sales. Input VAT is what you reclaim on purchases. The difference is what is due to the tax authority, or a credit carried forward." },
    { target: "section[aria-label=\"By rate\"]", title: "By rate", optional: true, text: "The taxable amount and the tax at each rate, for sales and for purchases. Press an amount to list only the documents at that rate." },
    { target: "section[aria-label=\"Sales documents\"]", title: "Sales documents", optional: true, text: "Every invoice and sale in the return, with its taxable amount and tax. Check that nothing is missing and nothing is there twice." },
    { target: "section[aria-label=\"Purchase documents\"]", title: "Purchase documents", optional: true, text: "Every bill and expense you reclaim VAT on, with the supplier's tax number. VAT can be reclaimed only on a proper tax invoice." },
    { target: "section[aria-label=\"File the return\"]", title: "File the return", optional: true, text: "When the figures are right and you have filed with the tax authority, record it here with the day and their reference. That closes the period's VAT. Press Record as filed yourself." },
    { target: "section[aria-label=\"Returns filed\"]", title: "Returns filed", optional: true, text: "The returns already recorded. Open one to settle it: to record the payment to the tax authority, or the refund from it." },
    { title: "That is the VAT return", text: "Rules your tax adviser has not confirmed for your country are marked as such on the page. Press Help at any time to ask how a figure is made up." },
  ],
};
