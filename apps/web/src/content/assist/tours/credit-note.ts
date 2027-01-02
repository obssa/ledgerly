import type { Tour } from "@/lib/assist/tours";

export const creditNote: Tour = {
  id: "credit-note",
  title: "Issue a credit note",
  start: "/invoices",
  section: "sales/credit-notes-and-refunds#issue-a-credit-note",
  may: "invoices.create",
  steps: [
    { title: "Issue a credit note", text: "A credit note takes back all or part of an invoice: goods returned, a price agreed lower, or a mistake. This tour shows where it is made. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "section[aria-label=\"Invoices\"]", title: "Open the invoice", needs: "open", text: "A credit note is always made from the invoice it corrects. Click the number of a posted invoice in this list, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/invoices/*", title: "More", needs: "press", text: "Press this to see what else can be done with the invoice. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-menu] a[href$=\"/credit-note\"]", title: "Issue a credit note", needs: "open", text: "Click this. It is offered on an invoice that is posted and still has something to credit, not on a draft or a void one." },
    { target: "#issue_date", on: "/invoices/*/credit-note", title: "Date", text: "The day the credit is given: the invoice's date or later." },
    { target: "#notes", title: "Reason", text: "Why the credit is given, such as two bags returned, damaged in transit. It is required and printed on the credit note." },
    { target: "[name=\"restock\"]", title: "The goods came back into stock", optional: true, text: "Tick this when the customer returned the goods and they are back on your shelves. Leave it clear for a price correction on goods the customer keeps." },
    { target: "section[aria-label=\"Lines credited\"]", title: "Lines credited", text: "They start as a copy of the invoice's lines. Keep the lines being credited and change their quantity or unit price. Remove the others with the × at the end of the line." },
    { target: "[data-assist=\"credit-totals\"]", title: "Credit", text: "What the customer is credited, with the tax worked out from the lines above." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Check the figures, then press this yourself. The credit note is saved and posted in one step, and opens on its own page. Save draft, beside it, keeps it without posting it. If your role cannot post, saving sends it to someone who can, and the bar says so." },
    { title: "That is a credit note", text: "Once posted it lowers what the customer owes. Use the credit against one of their invoices with Apply credit, or pay it back with Pay the credit back, both on the credit note's page." },
  ],
};
