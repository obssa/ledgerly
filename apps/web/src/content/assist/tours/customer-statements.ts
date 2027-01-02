import type { Tour } from "@/lib/assist/tours";

export const customerStatements: Tour = {
  id: "customer-statements",
  title: "Send customer statements",
  start: "/customers/statements",
  section: "sales/statements-and-reminders#statements-for-many-customers",
  may: "contacts.view",
  steps: [
    { title: "Send customer statements", text: "A statement shows a customer what they owe. This tour shows how to make statements for one customer or many, and where to print or email them. Nothing is sent until you press the email button yourself." },
    { target: "#range", title: "Statement period", text: "Choose the period the statements cover. It starts at this month to date. For other dates, set From and To beside it." },
    { target: "#statement_type", title: "Statement type", text: "Under Statements. Balance forward shows what was owed before the period, every transaction in it and the balance at the end. Open item shows only what is still owed. Transaction statement lists the period without a balance brought forward." },
    { target: "#statement_contact", title: "Customer", text: "Choose one customer, or leave All customers to make statements for many at once." },
    { target: "#statement_who", title: "Which customers", text: "With a balance, Overdue or All customers. It counts when no single customer is chosen." },
    { target: "form[aria-label=\"Statement period\"] button[type=\"submit\"]", title: "Show statements", text: "Every panel ends with this button. Press it after any change to draw the statements again." },
    { target: "section[aria-label^=\"Statement for\"]", title: "Each statement", optional: true, text: "One statement for each customer, with the amount due and how long it has been owed. The link under it opens that customer's own statement." },
    { target: "[data-assist=\"print-or-pdf\"]", title: "Print", optional: true, text: "Press this to print the statements shown, or to save them as a PDF. Each statement prints on its own page." },
    { target: "#statement_note", title: "Message with the statements", optional: true, text: "To email the statements instead, type a message to go with them. You can leave it empty." },
    { target: "[data-assist=\"email-statements\"]", title: "Email statements", optional: true, text: "Press this yourself to send each customer their own statement. The button counts the customers with an email address. After sending, the page names those who have none." },
    { title: "That is customer statements", text: "At each month end, choose Last month, Balance forward and With a balance, and email them all at once. Press Help at any time to ask how." },
  ],
};
