import type { Tour } from "@/lib/assist/tours";

export const newBill: Tour = {
  id: "new-bill",
  title: "Enter a bill",
  start: "/bills/new",
  section: "purchases/bills#enter-a-bill",
  may: "bills.create",
  steps: [
    { title: "Enter a bill", text: "This tour points at each part of the bill form, in the order you fill it in from the supplier's invoice. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Supplier", needs: "choice", text: "Choose who the bill is from. Their terms and currency are filled in for you. Not in the list? Choose + Add new at the top of it." },
    { target: "#reference", title: "Bill no.", text: "The number printed on the supplier's invoice. If you have entered a bill with this number for this supplier before, the field says so at once." },
    { target: "#issue_date", title: "Bill date", text: "The date on the supplier's invoice. It decides the period the cost falls in." },
    { target: "#payment_terms_id", title: "Terms", optional: true, text: "How long you have to pay. The due date is worked out from it." },
    { target: "#due_date", title: "Due date", optional: true, text: "The day the bill has to be paid by. It is what the lists of bills to pay go by." },
    { target: "#tax_mode", title: "Amounts are", optional: true, text: "Whether the amounts you type already include tax, or tax is added on top of them. Follow the supplier's invoice." },
    { target: "section[aria-label=\"Category details\"]", title: "Category details", text: "For costs that are not stock: rent, fuel, a service. One line for each, with the account it belongs to and its amount." },
    { target: "section[aria-label=\"Category details\"] select[aria-label=\"Category\"]", title: "Category", text: "The expense account the cost goes to. A supplier's usual account is filled in when you choose them." },
    { target: "section[aria-label=\"Category details\"] input[aria-label=\"Amount\"]", title: "Amount", text: "The amount of this line, as on the supplier's invoice." },
    { target: "section[aria-label=\"Item details\"]", title: "Item details", optional: true, text: "For products you buy: choose the product, then type the quantity and the rate. Goods you keep in stock come into stock at this cost." },
    { target: "[data-assist=\"attachments\"]", title: "Attachments", optional: true, text: "Add a scan or a photo of the supplier's invoice, so it is at hand when someone asks." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total. They should equal the supplier's invoice before you save." },
    { target: "[data-sticky-actions]", title: "Save", text: "Save draft keeps the bill without putting it in your books. Save and close posts it, and it then counts in what you owe. Save and new posts it and opens an empty bill. If your role cannot post, saving sends it to someone who can, and the bar says so." },
    { title: "That is a bill", text: "Once it is posted, pay it from Purchases, Payments made. Press Help at any time to ask how." },
  ],
};
