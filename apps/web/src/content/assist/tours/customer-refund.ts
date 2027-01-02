import type { Tour } from "@/lib/assist/tours";

export const customerRefund: Tour = {
  id: "customer-refund",
  title: "Refund a customer",
  start: "/credit-notes",
  section: "sales/credit-notes-and-refunds#refund-a-customer",
  may: "payments.pay",
  steps: [
    { title: "Refund a customer", text: "A refund pays back credit a customer holds: a credit note that was not used against an invoice. This tour shows where it is recorded. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "section[aria-label=\"Credit notes\"]", title: "Open the credit note", needs: "open", text: "Click the number of a posted credit note that still has credit left, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/invoices/*", title: "More", needs: "press", text: "Press this to see what can be done with the credit. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-assist=\"open-refund\"]", title: "Pay the credit back", needs: "press", text: "Press this to open the refund. It is offered while the credit note has credit that is not used or paid back yet." },
    { target: "#refund_amount", title: "Amount", text: "How much you pay back. It starts at the credit that is left and cannot be more." },
    { target: "#refund_account", title: "Paid from", text: "The bank, cash or wallet account the money leaves." },
    { target: "#refund_method", title: "Payment method", text: "How you pay it: bank transfer, cash, cheque or mobile money." },
    { target: "#refund_date", title: "Date", text: "The day the money leaves your account." },
    { target: "#refund_reference", title: "Reference", optional: true, text: "The transfer or receipt number, so the refund is easy to find on the bank statement later." },
    { target: "button[name=\"intent\"][value=\"post\"]", title: "Save and close", text: "Check the amount and the account, then press this yourself to record the refund and open it. Save draft keeps it to finish later without posting anything." },
    { title: "That is a refund", text: "The credit is used up by what you paid back, and the money has left the account you chose. Every refund is listed under Sales, Refunds." },
  ],
};
