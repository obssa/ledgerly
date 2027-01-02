import type { Tour } from "@/lib/assist/tours";

export const paySupplier: Tour = {
  id: "pay-supplier",
  title: "Pay a supplier",
  start: "/payments-made/new",
  section: "purchases/pay-suppliers#pay-one-supplier-s-bills",
  may: "payments.pay",
  steps: [
    { title: "Pay a supplier", text: "This tour shows how to record a payment to a supplier and set it against their bills. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#supplier", title: "Supplier", needs: "choice", text: "Choose who you are paying." },
    { target: "[data-assist=\"show-open\"]", title: "Show open bills", needs: "press", text: "Press this to list the bills you still owe them. The page loads again with their bills, and the tour goes on." },
    { target: "section[aria-label=\"Bills to pay\"]", title: "Bills to pay", text: "Their open bills, by due date. In Pay now, type what you are paying on each bill." },
    { target: "[data-assist=\"pay-all\"]", title: "Pay all, with withholding", optional: true, text: "Or press this to pay every bill in full, with the withholding tax that applies worked out for you." },
    { target: "#amount", title: "Amount paid", text: "What reaches the supplier: the bills you are paying, less any tax you withhold." },
    { target: "#withholding", title: "Tax withheld", optional: true, text: "The withholding tax you keep back and pay to the tax authority. It is suggested from the supplier and the bills; check it." },
    { target: "#payment_date", title: "Date", text: "The day the money left your account." },
    { target: "#method", title: "Payment method", text: "How you paid: bank transfer, cash, cheque, mobile money or card, or a method of your own such as Dashen cheque (+ Add new)." },
    { target: "#account_id", title: "Paid from", text: "The bank, cash or wallet account the money left." },
    { target: "#reference", title: "Reference", optional: true, text: "The transfer number, so the payment is easy to find on the bank statement later." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Check the amounts, then press this yourself to record the payment and open it. Save and new records it and starts the next payment. Save draft keeps it to finish later without posting anything." },
    { title: "That is a payment", text: "The bills it paid show as paid or partly paid. If you withheld tax, print the certificate for the supplier from the payment's page. Press Help at any time to ask how." },
  ],
};
