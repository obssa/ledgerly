import type { Tour } from "@/lib/assist/tours";

export const newCustomer: Tour = {
  id: "new-customer",
  title: "Add a customer",
  start: "/customers/new",
  section: "sales/customers#add-a-customer",
  may: "contacts.create",
  steps: [
    { title: "Add a customer", text: "This tour points at each part of the new customer form. Only the name is needed, and everything else can wait until you need it. You do the typing, and nothing is saved until you press Add customer yourself." },
    { target: "section[aria-label=\"New customer\"] [name=\"name\"]", title: "Name", text: "The customer's name, as it should print on invoices. It is the only box you must fill in." },
    { target: "section[aria-label=\"New customer\"] [name=\"email\"]", title: "Email", text: "Where invoices, statements and reminders are sent. Without it, you can still print them." },
    { target: "section[aria-label=\"New customer\"] [name=\"phone\"]", title: "Phone", text: "The customer's number. Its country code follows the Country chosen under Billing address, below." },
    { target: "section[aria-label=\"New customer\"] [name=\"address.line1\"]", title: "Billing address", text: "The address as it should print on invoices. Country, at the end of this group, starts as your company's country." },
    { target: "section[aria-label=\"New customer\"] [name=\"delivery_address_same\"]", title: "Same as billing address", text: "Leave it ticked when their goods go to the same place. Untick it to enter another address, for example a warehouse." },
    { target: "#payment_terms_id", title: "Terms", text: "The payment terms that set the due date on their invoices, for example Net 30." },
    { target: "section[aria-label=\"New customer\"] [name=\"credit_limit\"]", title: "Credit limit", text: "The most they should owe you. Empty means no limit. Going over it warns, it does not block." },
    { target: "#currency", title: "Invoice currency", text: "Leave it on The company's currency unless the customer is billed in another currency, such as USD." },
    { target: "#price_list_id", title: "Price list", optional: true, text: "Choose one, and products on their invoices take that list's prices. None uses each product's own price." },
    { target: "section[aria-label=\"New customer\"] [name=\"tax_id\"]", title: "Tax ID (TIN)", text: "The customer's taxpayer identification number. It prints on invoices and statements." },
    { target: "section[aria-label=\"New customer\"] [name=\"tax_exempt\"]", title: "Exempt from VAT", text: "Tick it for a customer with a VAT exemption, and note the certificate in Reason for the exemption, below. New lines on their invoices then start on VAT exempt." },
    { target: "section[aria-label=\"New customer\"] button[type=\"submit\"]", title: "Add customer", text: "Press this yourself when the form is right. The customer's page opens." },
    { title: "That is a customer", text: "They can now be chosen on every sales form. You can also add a customer without leaving an invoice: choose + Add new in its Customer list. Press Help at any time to ask how." },
  ],
};
