import type { Tour } from "@/lib/assist/tours";

export const recordExpense: Tour = {
  id: "record-expense",
  title: "Record an expense",
  start: "/expenses/new",
  section: "purchases/expenses#record-an-expense",
  may: "expenses.create",
  steps: [
    { title: "Record an expense", text: "An expense is something already paid: fuel, a taxi, a utility bill paid at the counter. This tour points at each part of the form. You do the typing, and nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Paid to", text: "Who you paid. Choose them from the list, or choose + Add new at the top of it." },
    { target: "#paid_from_account_id", title: "Paid from", text: "The cash, bank or wallet account the money came out of." },
    { target: "#payment_method", title: "Payment method", optional: true, text: "How it was paid: cash, bank transfer, cheque, mobile money or card." },
    { target: "#issue_date", title: "Payment date", text: "The day you paid. It decides the period the cost falls in." },
    { target: "#reference", title: "Receipt number", optional: true, text: "The number on the receipt you were given, so the two can be matched later." },
    { target: "section[aria-label=\"Category details\"]", title: "Category details", text: "One line for each cost on the receipt." },
    { target: "section[aria-label=\"Category details\"] select[aria-label=\"Category\"]", title: "Category", text: "The expense account the cost goes to, such as Fuel or Telephone." },
    { target: "section[aria-label=\"Category details\"] input[aria-label=\"Amount\"]", title: "Amount", text: "What you paid for this line." },
    { target: "[data-assist=\"attachments\"]", title: "Attachments", optional: true, text: "Add a photo of the receipt, so it is kept with the expense." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The total should equal what you paid. Check it before you save." },
    { target: "[data-sticky-actions]", title: "Save", text: "Save draft keeps the expense to finish later. Save and close puts it in your books and takes the money out of the account you chose. Save and new does the same and opens an empty expense." },
    { title: "That is an expense", text: "It shows in Purchases, Expenses, and in the account it was paid from. Press Help at any time to ask how." },
  ],
};
