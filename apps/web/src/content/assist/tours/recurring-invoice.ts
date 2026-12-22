import type { Tour } from "@/lib/assist/tours";

export const recurringInvoice: Tour = {
  id: "recurring-invoice",
  title: "Make an invoice recurring",
  start: "/invoices",
  section: "sales/recurring-invoices#set-up-a-recurring-invoice",
  may: "invoices.create",
  steps: [
    { title: "Make an invoice recurring", text: "For rent, a retainer or a subscription, an invoice can be made again by itself every week, month, quarter or year. This tour shows where it is set up. Nothing is saved until you press Make it recurring yourself." },
    { target: "section[aria-label=\"Invoices\"]", title: "Open the invoice to repeat", needs: "open", text: "A recurring invoice is copied from one you already made. Click the number of that invoice, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/invoices/*", title: "More", needs: "press", text: "Press this to see what else can be done with the invoice. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-assist=\"open-repeat\"]", title: "Make recurring", needs: "press", text: "Press this to open the schedule. It is not offered on a credit note or a void invoice." },
    { target: "#repeat-frequency", title: "Every", text: "How often the invoice is made again: every week, month, quarter or year." },
    { target: "#repeat-next", title: "First on", text: "The date of the first new invoice: today or later. The ones after follow from it at the pace you chose." },
    { target: "#repeat-ends", title: "Until", text: "The last date an invoice is made. Leave it empty to repeat until you pause it." },
    { target: "#repeat-name", title: "Name", text: "A name to find the schedule by in the list of recurring invoices, such as Office rent." },
    { target: "[name=\"post\"]", title: "Post each invoice", optional: true, text: "Tick this to have each new invoice posted as it is made. Left clear, each one is a draft to check and approve." },
    { target: "dialog[open] button[type=\"submit\"]", title: "Make it recurring", text: "Check the dates, then press this yourself. The list of recurring invoices opens." },
    { title: "That is a recurring invoice", text: "Each new invoice copies the customer, lines and notes as they are now. Later changes to this invoice do not change it. In the list of recurring invoices one can be paused or resumed." },
  ],
};
