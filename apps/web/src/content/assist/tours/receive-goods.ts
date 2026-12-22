import type { Tour } from "@/lib/assist/tours";

export const receiveGoods: Tour = {
  id: "receive-goods",
  title: "Receive goods on a purchase order",
  start: "/purchase-orders",
  section: "purchases/goods-received#record-goods-that-arrived",
  may: "inventory.receive",
  steps: [
    { title: "Receive goods on a purchase order", text: "When goods you ordered arrive, recording them puts them into stock at the order's cost, before the supplier's bill comes. This tour shows where. Nothing is saved until you press Record the goods received yourself." },
    { target: "section[aria-label=\"Purchase orders\"]", title: "Open the order", needs: "open", text: "Click the number of an order that was issued to the supplier and still has goods to come, and the tour goes on there." },
    { target: "[data-assist=\"menu-more\"], [data-assist=\"menu-actions\"]", on: "/purchase-orders/*", title: "More", needs: "press", unless: "[data-assist=\"open-receive\"]", text: "Press this. When Receive goods is not the order's main button, it is under More. On a phone it is the Actions button at the foot of the screen." },
    { target: "[data-assist=\"open-receive\"]", title: "Receive goods", needs: "press", text: "Press this to record what arrived. It is offered on an issued order with stock products still to come." },
    { target: "#received-on", title: "Arrived on", text: "The day the goods came in: any day from the order's date to today." },
    { target: "#received-ref", title: "Their delivery note", optional: true, text: "The number on the supplier's delivery note, to match the goods to their paperwork later." },
    { target: "#received-in", title: "Goods arrived in", optional: true, text: "The warehouse the goods went into." },
    { target: "dialog[open] fieldset", title: "Quantities that arrived", text: "Each line starts with everything still to come. Type what actually arrived, or 0 for a line that did not come." },
    { target: "dialog[open] button[type=\"submit\"]", title: "Record the goods received", text: "Count what came off the truck first, then press this yourself. The goods received note opens with its number, and the stock goes up." },
    { title: "That is goods received", text: "The order shows the quantity received, and a second delivery is recorded the same way. When the supplier's bill comes, make it from the order with Make the bill." },
  ],
};
