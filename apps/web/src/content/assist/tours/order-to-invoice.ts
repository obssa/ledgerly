import type { Tour } from "@/lib/assist/tours";

export const orderToInvoice: Tour = {
  id: "order-to-invoice",
  title: "Invoice a sales order",
  start: "/sales-orders",
  section: "sales/sales-orders-and-delivery-notes#invoice-the-order",
  may: "invoices.create",
  steps: [
    { title: "Invoice a sales order", text: "A confirmed sales order is invoiced for what goes out now, and what stays remains on order. This tour shows where. Nothing is made until you press Make the invoice yourself." },
    { target: "section[aria-label=\"Sales orders\"]", title: "Open the order", needs: "open", text: "Click the number of a confirmed order that is not fully invoiced, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/sales-orders/*", title: "More", needs: "press", unless: "[data-assist=\"open-convert\"]", text: "Press this. When recording a delivery is the order's main button, Make the invoice is under More. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-assist=\"open-convert\"]", title: "Make the invoice", needs: "press", text: "Press this to open the invoice for this order. It is offered while the order is open and something is left to invoice." },
    { target: "dialog[open] fieldset", title: "Quantities to deliver now", optional: true, text: "Each line starts at what is left of it. Lower a quantity to invoice part of a line, and type 0 for a line that does not go out now." },
    { target: "button[name=\"to\"][value=\"invoice\"]", title: "Make the invoice", text: "Press this yourself. The invoice is a draft dated today with the order's prices, and opens for you to check and post." },
    { title: "That is an order invoiced", text: "The order shows what was invoiced and what is still to come. When the last of it is invoiced, the order shows as invoiced. Back-orders are listed under Sales orders." },
  ],
};
