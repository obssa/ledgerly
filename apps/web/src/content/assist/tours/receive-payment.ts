import type { Tour } from "@/lib/assist/tours";

export const receivePayment: Tour = {
  id: "receive-payment",
  title: "Receive a payment",
  start: "/payments/new",
  section: "sales/payments-received#receive-a-payment",
  may: "payments.receive",
  steps: [
    { title: "Receive a payment", text: "This tour shows how to record money a customer paid you and set it against their invoices. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#customer", title: "Customer", needs: "choice", text: "Choose who paid you." },
    { target: "[data-assist=\"show-open\"]", title: "Show open invoices", needs: "press", text: "Press this to list what the customer still owes. The page loads again with their invoices, and the tour goes on." },
    { target: "#amount", title: "Amount received", text: "What arrived in your account, in the currency of the payment." },
    { target: "#withholding", title: "Tax withheld by the customer", optional: true, text: "If the customer kept back withholding tax, type it here. It settles the invoice together with the money received, and you ask them for their certificate." },
    { target: "#payment_date", title: "Date", text: "The day the money arrived." },
    { target: "#method", title: "Payment method", text: "How it was paid: bank transfer, cash, cheque, mobile money or card, or a method of your own such as Telebirr business (+ Add new)." },
    { target: "#account_id", title: "Received into", text: "The bank, cash or wallet account the money went into." },
    { target: "#reference", title: "Reference", optional: true, text: "The transfer or receipt number, so the payment is easy to find on the bank statement later." },
    { target: "section[aria-label=\"Invoices settled\"]", title: "Invoices settled", text: "In the Settle column, type how much of the payment goes to each invoice." },
    { target: "[data-assist=\"settle-oldest\"]", title: "Settle oldest first", optional: true, text: "Or press this to spread the amount over the oldest invoices first. What is left over stays as a credit for the customer." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Check the amounts, then press this yourself to record the payment and open it. Save and new records it and starts the next payment. Save draft keeps it to finish later without posting anything." },
    { title: "That is a payment", text: "The invoices it settled show as paid or partly paid, and the money is in the account you chose. Press Help at any time to ask how." },
  ],
};
