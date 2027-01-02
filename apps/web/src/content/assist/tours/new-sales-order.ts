import type { Tour } from "@/lib/assist/tours";

export const newSalesOrder: Tour = {
  id: "new-sales-order",
  title: "Create a sales order",
  start: "/sales-orders/new",
  section: "sales/sales-orders-and-delivery-notes#create-a-sales-order",
  may: "invoices.create",
  steps: [
    { title: "Create a sales order", text: "A sales order records what a customer has agreed to buy before you deliver it. This tour points at each part of the form. You do the typing, and nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Customer", text: "Choose who is ordering. Their email and billing address are filled in for you. If they are not in the list, choose + Add new at the top of it." },
    { target: "#reference", title: "Customer's PO number", text: "The customer's own order number, if they gave you one. It is printed on the order and goes with it to the invoice." },
    { target: "#number", title: "Order no.", text: "The next number in the sequence is filled in for you. If you number from a book, type the number here. The order takes its number when you first save it, even as a draft." },
    { target: "#issue_date", title: "Order date", text: "The date of the order. It starts as today." },
    { target: "#due_date", title: "Deliver by", text: "The day you agreed to deliver, if a date was agreed. Leave it empty if there is none." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Product/service\"]", title: "Product/service", text: "One line for each thing the customer ordered. Choose it here, and its name and price are filled in. For a stock product, Goods leave from appears among the fields above, to choose the warehouse." },
    { target: "section[aria-label=\"Line items\"] input[aria-label=\"Quantity\"]", title: "Qty", text: "Type how many were ordered, and check the Unit price beside it. The amount of the line is worked out for you." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Tax\"]", title: "Tax", optional: true, text: "The tax rate of this line. Choose another rate, or No tax, if this line differs. For a customer exempt from VAT, new lines start on VAT exempt." },
    { target: "[data-assist=\"add-line\"]", title: "+ Add line", text: "Press this for each further line you need." },
    { target: "#notes", title: "Message on sales order", text: "Anything the customer should read on the order. It is printed on it." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total, kept up to date as you type. Check them before you save." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Press this yourself if the customer has agreed: it saves the order and confirms it, as the bar says. A confirmed order reserves its quantities in stock, and you deliver and invoice against it. Save draft keeps the order to finish later." },
    { title: "That is a sales order", text: "A sales order puts nothing in your books. When the goods or the work are delivered, open the order and press Make the invoice. Press Help at any time to ask how." },
  ],
};
