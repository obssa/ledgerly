import type { Tour } from "@/lib/assist/tours";

export const newSupplier: Tour = {
  id: "new-supplier",
  title: "Add a supplier",
  start: "/suppliers/new",
  section: "purchases/suppliers#add-a-supplier",
  may: "contacts.create",
  steps: [
    { title: "Add a supplier", text: "This tour points at each part of the new supplier form. Only the name is needed, and everything else can wait until you need it. You do the typing, and nothing is saved until you press Add supplier yourself." },
    { target: "section[aria-label=\"New supplier\"] [name=\"name\"]", title: "Name", text: "The supplier's name as it appears on their invoices. It is the only box you must fill in." },
    { target: "section[aria-label=\"New supplier\"] [name=\"email\"]", title: "Email", text: "How to reach them. A purchase order you email to the supplier starts with this address." },
    { target: "section[aria-label=\"New supplier\"] [name=\"phone\"]", title: "Phone", text: "Their number. It takes the dialling code of the supplier's country, chosen under Address, below." },
    { target: "section[aria-label=\"New supplier\"] [name=\"address.line1\"]", title: "Address", text: "Where the supplier is. Country, at the end of this group, starts as your company's country." },
    { target: "#payment_terms_id", title: "Terms", text: "How long you have to pay, for example Net 30. It sets the due date on their bills." },
    { target: "#currency", title: "Bill currency", text: "Leave it as The company's currency unless they bill you in another currency, for example USD." },
    { target: "#default_expense_account_id", title: "Default account for their bills", text: "What their bills are for, such as rent or stock. New bill lines start with it. Choose None: choose on each bill if it varies." },
    { target: "section[aria-label=\"New supplier\"] [name=\"tax_id\"]", title: "Tax ID (TIN)", text: "Their tax number. It decides the withholding rate suggested when you pay them." },
    { target: "section[aria-label=\"New supplier\"] [name=\"withholding_exempt\"]", title: "Exempt from withholding tax", text: "Tick it only when the supplier has given you an exemption certificate, and type it in Exemption certificate, below. Without one, withholding is deducted when the bill is paid." },
    { target: "section[aria-label=\"New supplier\"] details", title: "Bank details for paying them", text: "This part is optional. Press it to open, and enter their bank account or mobile money wallet, used on bank payment files and cheques. Leave it closed for a supplier you pay in cash or by card." },
    { target: "section[aria-label=\"New supplier\"] button[type=\"submit\"]", title: "Add supplier", text: "Press this yourself when the form is right. The supplier's page opens." },
    { title: "That is a supplier", text: "They can now be chosen on bills, expenses and purchase orders. Press Help at any time to ask how." },
  ],
};
