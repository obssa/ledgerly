import type { Tour } from "@/lib/assist/tours";

export const numbering: Tour = {
  id: "numbering",
  title: "Set document numbering",
  start: "/settings/forms",
  section: "settings/forms-and-numbering#numbering",
  may: "company.manage",
  steps: [
    { title: "Set document numbering", text: "Every kind of document has its own numbering: invoices, quotes, orders and the rest. This tour goes through the Invoices row of the Numbering card as the example. You do the typing. Nothing is saved until you press Save on a row yourself." },
    { target: "section[aria-label=\"Numbering\"]", title: "Numbering", text: "A document is numbered when it is saved. Each kind of document has a row here, saved on its own." },
    { target: "form[aria-label=\"Invoices numbering\"]", title: "Invoices", text: "The row for invoices. Under the name, Next shows the number the next invoice will get. The other rows work the same way." },
    { target: "form[aria-label=\"Invoices numbering\"] [name=\"mode\"]", title: "Numbers", text: "Automatic gives the next number in the sequence when an invoice is saved. From a printed book is for a pre-printed, authority-approved invoice book: you type each number from it." },
    { target: "form[aria-label=\"Invoices numbering\"] [name=\"prefix\"]", title: "Prefix", text: "The letters before the number. For invoices it starts as INV-." },
    { target: "form[aria-label=\"Invoices numbering\"] [name=\"date_part\"]", title: "Date in it", text: "Month and year puts the invoice's month and year in the number, as in INV-12-2026-0001. Fiscal year puts the year, as in INV-2027-0001. With either, the counter goes back to 1 each fiscal year. No date gives INV-0001, one counter that never restarts." },
    { target: "form[aria-label=\"Invoices numbering\"] [name=\"padding\"]", title: "Digits", text: "How many digits the counter has, from 1 to 8. With 4, the first number ends in 0001." },
    { target: "form[aria-label=\"Invoices numbering\"] [name=\"allow_custom\"]", title: "Typed by hand", text: "Ticked, a person may type their own number on an invoice instead of taking the next one. Each number can be used only once." },
    { target: "form[aria-label=\"Invoices numbering\"] button[type=\"submit\"]", title: "Save", text: "Press this yourself to save the row. It then confirms the next number. The change applies to new documents: those already saved keep their numbers." },
    { title: "That is numbering", text: "A draft deleted later leaves a gap, and the counter is never set by hand. The Bills row stays Automatic, because a bill shows the supplier's own number as its Bill no. Press Help at any time to ask how." },
  ],
};
