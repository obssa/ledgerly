import type { Tour } from "@/lib/assist/tours";

export const newInvoice: Tour = {
  id: "new-invoice",
  title: "Create an invoice",
  start: "/invoices/new",
  section: "sales/invoices#create-an-invoice",
  may: "invoices.create",
  steps: [
    { title: "Create an invoice", text: "This tour points at each part of the invoice form, in the order you fill it in. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Customer", needs: "choice", text: "Choose who the invoice is for. Their terms, currency and address are filled in for you. Not in the list? Choose + Add new at the top of it." },
    { target: "#issue_date", title: "Invoice date", text: "The date on the invoice. It decides the period the sale falls in, so it cannot be in a period that is closed." },
    { target: "#payment_terms_id", title: "Terms", text: "How long the customer has to pay. The due date is worked out from it." },
    { target: "#due_date", title: "Due date", text: "Worked out from the date and the terms. Change it if you agreed another day with the customer." },
    { target: "#currency", title: "Currency", optional: true, text: "The currency the customer is billed in. For a currency other than your own, an exchange rate field appears beside it." },
    { target: "#tax_mode", title: "Amounts are", optional: true, text: "Whether the prices you type already include tax, or tax is added on top of them." },
    { target: "section[aria-label=\"Line items\"]", title: "Line items", text: "One line for each thing you are selling. The next steps go through a line." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Product/service\"]", title: "Product or service", text: "Choose what you sold. Its description, price and tax come with it, and you can change each of them on the line." },
    { target: "section[aria-label=\"Line items\"] input[aria-label=\"Quantity\"]", title: "Quantity", text: "Type how many. Check the unit price beside it. The amount of the line is worked out for you." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Tax\"]", title: "Tax", optional: true, text: "The tax rate of this line. It comes from the product, and you can change it here." },
    { target: "[data-assist=\"add-line\"]", title: "Add line", text: "Press this for each further line you need." },
    { target: "#notes", title: "Message on invoice", optional: true, text: "Anything the customer should read on the invoice, such as how to pay." },
    { target: "[data-assist=\"attachments\"]", title: "Attachments", optional: true, text: "Add a contract or a delivery slip here. The files are kept with the invoice once it is saved." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total, kept up to date as you type. Check them before you save." },
    { target: "[data-sticky-actions]", title: "Save", text: "Save draft keeps the invoice without putting it in your books, so it can still be changed freely. Save and close posts it and opens it. Save and new posts it and opens an empty invoice. If your role cannot post, saving sends it to someone who can, and the bar says so." },
    { title: "That is an invoice", text: "Once it is saved you can send it by email, print it, or record a payment against it from its page. Press Help at any time to ask how." },
  ],
};
