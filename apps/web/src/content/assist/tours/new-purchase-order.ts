import type { Tour } from "@/lib/assist/tours";

export const newPurchaseOrder: Tour = {
  id: "new-purchase-order",
  title: "Create a purchase order",
  start: "/purchase-orders/new",
  section: "purchases/requisitions-and-purchase-orders#create-a-purchase-order",
  may: "bills.create",
  steps: [
    { title: "Create a purchase order", text: "A purchase order is the order you send to a supplier. This tour points at each part of the form, in the order you fill it in. You do the typing, and nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Supplier", text: "Choose who you are ordering from. Their mailing address and currency are filled in for you. If they are not in the list, choose + Add new at the top of it." },
    { target: "#number", title: "Order no.", text: "The next number in the sequence is filled in for you. If you number from a book, type the number here." },
    { target: "#issue_date", title: "Order date", text: "The date of the order. It starts as today." },
    { target: "#due_date", title: "Expected by", text: "When the goods should arrive, if you know it. Leave it empty if you do not." },
    { target: "#tax_mode", title: "Amounts are", text: "Whether the amounts you type already include tax, or tax is added on top of them." },
    { target: "section[aria-label=\"Category details\"]", title: "Category details", text: "For services and costs that are not products. One line for each, with the account it belongs to and its amount." },
    { target: "section[aria-label=\"Category details\"] select[aria-label=\"Category\"]", title: "Category", text: "The account this cost goes to. A supplier's usual account is filled in when you choose them." },
    { target: "section[aria-label=\"Category details\"] input[aria-label=\"Amount\"]", title: "Amount", text: "What you expect to pay for this line." },
    { target: "section[aria-label=\"Item details\"]", title: "Item details", optional: true, text: "For products you buy: choose the product, then type the Qty and the Rate. For a stock product, Goods arrive in appears among the fields above, to choose the warehouse." },
    { target: "#notes", title: "Notes for the supplier", text: "Anything the supplier should read on the order. It is printed on it." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total of the order. Check them before you save." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Press this yourself to save the order and issue it to the supplier, as the bar says. Save and new does the same and opens an empty order. Save draft keeps the order to work on later. A purchase order puts nothing in your books either way." },
    { title: "That is a purchase order", text: "From its page you can email it to the supplier or print it. When the goods or the supplier's invoice arrive, open the order and press Receive goods or Make the bill. Press Help at any time to ask how." },
  ],
};
