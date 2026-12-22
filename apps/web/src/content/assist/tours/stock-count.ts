import type { Tour } from "@/lib/assist/tours";

export const stockCount: Tour = {
  id: "stock-count",
  title: "Count your stock",
  start: "/inventory/count",
  section: "inventory/stock-adjustments-and-counts#count-stock",
  may: "inventory.adjust",
  steps: [
    { title: "Count your stock", text: "A count compares what is on the shelves with what the books say, and adjusts every difference in one go. This tour points at each part of the count sheet. You do the typing. Nothing is saved until you press Record the count yourself." },
    { target: "nav[aria-label=\"Warehouse\"]", title: "Warehouse", optional: true, text: "With several warehouses, choose the one you counted. Each is counted on a sheet of its own." },
    { target: "nav[aria-label=\"Bin\"]", title: "Bin", optional: true, text: "A warehouse with bins can be counted one bin at a time, or all at once with Whole warehouse." },
    { target: "section[aria-label=\"Count sheet\"]", title: "Count sheet", text: "Every active stock product, with what the books say is on hand in this warehouse under In the books." },
    { target: "[data-assist=\"count-lines\"]", title: "Counted", text: "In Counted, type what you found of each product. Leave a line empty to leave that product as it is. For a product tracked by batch or serial number, also fill in Batch or serial numbers where the count differs from the books." },
    { target: "#date", title: "Counted on", text: "The day of the count. It can be today, or an earlier day only if nothing has moved in this warehouse since." },
    { target: "#note", title: "Note", text: "A few words about the count, such as Month-end count." },
    { target: "section[aria-label=\"Count sheet\"] button[type=\"submit\"]", title: "Record the count", text: "Check the figures, then press this yourself. Each difference is adjusted at cost and posted to your books at once, and a count cannot be deleted afterwards." },
    { title: "That is a stock count", text: "You are told that everything agrees with the books, or how many products were adjusted and the value posted. A wrong figure is put right with another count or an adjustment. Press Help at any time to ask how." },
  ],
};
