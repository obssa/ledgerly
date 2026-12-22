import type { Tour } from "@/lib/assist/tours";

export const newProduct: Tour = {
  id: "new-product",
  title: "Add a product or service",
  start: "/products/new",
  section: "inventory/products-and-services#add-a-product-or-service",
  may: "inventory.items",
  steps: [
    { title: "Add a product or service", text: "Choosing a product or service on an invoice, bill or order fills in its description, price and account for you. This tour points at the main parts of the form. Only Name and Type are required. You do the typing. Nothing is saved until you press Add product or service yourself." },
    { target: "#name", title: "Name", text: "What you call it, as it should appear on documents, for example Roasted coffee, Yirgacheffe 1 kg." },
    { target: "#type", title: "Type", text: "Stock product for goods you keep and count. Non-stock product for goods you do not count. Service for work you sell or buy. Bundle for several sold as one." },
    { target: "#unit", title: "Unit", text: "What you count it in: each, kg, bag, carton. Stock is always counted in this unit." },
    { target: "#sale_price", title: "Sale price", text: "The price suggested when you sell it. You can still type another price on each document." },
    { target: "#income_account_id", title: "Income account", text: "Where its sales go. Leave None to choose the account on each document." },
    { target: "#purchase_price", title: "Purchase price", text: "What you usually pay for it. It is used for suggested purchase orders." },
    { target: "#expense_account_id", title: "Expense account", text: "Where its cost goes on bills and expenses. Leave None to choose the account on each document." },
    { target: "#reorder_point", title: "Reorder when on hand falls to", text: "The reorder level: at or below it, the product appears under Running low. Order back up to, after it, is the level a suggested order brings the stock back to." },
    { target: "#costing", title: "Costing (stock products)", text: "Weighted average suits most businesses. FIFO takes the oldest stock out first, at its own cost. It is chosen before the first stock move, and kept." },
    { target: "#tracking", title: "Batches or serial numbers", text: "Not tracked for most goods. By batch, with expiry, for food, medicine and chemicals. By serial number for phones, machines and anything with a warranty." },
    { target: "#opening-quantity", title: "Quantity on hand", optional: true, text: "Under On hand now, for a stock product you already have: how many. The cost of one, the warehouse and the date go beside it. Leave it empty if you have none yet." },
    { target: "section[aria-label=\"New product or service\"] button[type=\"submit\"]", title: "Add product or service", text: "Press this yourself to add it. Adding a product posts nothing to your books, except the stock you typed under On hand now." },
    { title: "That is a product", text: "The product's page opens, and it can be chosen on quotes, orders, invoices and bills. A stock product's quantity then goes up and down as those documents are posted. Press Help at any time to ask how." },
  ],
};
