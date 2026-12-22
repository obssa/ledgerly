import type { Tour } from "@/lib/assist/tours";

export const quoteToInvoice: Tour = {
  id: "quote-to-invoice",
  title: "Turn a quote into an invoice",
  start: "/quotes",
  section: "sales/quotes#turn-a-quote-into-a-sales-order-or-an-invoice",
  may: "invoices.create",
  steps: [
    { title: "Turn a quote into an invoice", text: "When the customer agrees to a quote, it becomes an invoice or a sales order with the same lines and prices, so nothing is typed twice. This tour shows where. Nothing is made until you press the button yourself." },
    { target: "section[aria-label=\"Quotes\"]", title: "Open the quote", needs: "open", text: "Click the number of the quote the customer agreed to, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/quotes/*", title: "More", needs: "press", unless: "[data-assist=\"open-convert\"]", text: "Press this. On a quote that is not marked as accepted yet, converting is under More. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-assist=\"open-convert\"]", title: "Convert", needs: "press", text: "Press this to choose what the quote becomes. A quote that was declined, has expired or was converted already cannot be converted." },
    { target: "button[name=\"to\"][value=\"invoice\"]", title: "Make an invoice", text: "Press this yourself to bill the customer straight away. The invoice is a draft with the quote's lines and prices, and opens for you to check." },
    { target: "button[name=\"to\"][value=\"sales_order\"]", title: "Make a sales order", optional: true, text: "Or press this when the goods are still to be delivered. The order is invoiced later, all at once or delivery by delivery." },
    { title: "That is a quote converted", text: "The quote shows as converted and links to the document made from it. The new invoice is a draft: check it, then approve and post it as usual." },
  ],
};
