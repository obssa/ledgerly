import type { Tour } from "@/lib/assist/tours";

export const newQuote: Tour = {
  id: "new-quote",
  title: "Create a quote",
  start: "/quotes/new",
  section: "sales/quotes#create-a-quote",
  may: "invoices.create",
  steps: [
    { title: "Create a quote", text: "This tour points at each part of the quote form, in the order you fill it in. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Customer", text: "Choose who the quote is for. Their email and billing address are filled in for you. If they are not in the list, choose + Add new at the top of it." },
    { target: "#number", title: "Quote no.", text: "The next number in the sequence is filled in for you. If you number from a book, type the number here. The quote takes its number when you first save it, even as a draft." },
    { target: "#issue_date", title: "Quote date", text: "The date on the quote. It starts as today." },
    { target: "#due_date", title: "Expiration date", text: "How long the offer holds. It starts 30 days after the quote date. A sent quote that is not answered by this date is marked expired, and you can offer it again." },
    { target: "#tax_mode", title: "Amounts are", text: "Whether the prices you type already include tax, or tax is added on top of them." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Product/service\"]", title: "Product/service", text: "One line for each thing you are offering. Choose it here, and its name and price are filled in. You can change them on the line, or type a description of your own." },
    { target: "section[aria-label=\"Line items\"] input[aria-label=\"Quantity\"]", title: "Qty", text: "Type how many, and check the Unit price beside it. The amount of the line is worked out for you." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Tax\"]", title: "Tax", optional: true, text: "The tax rate of this line. Choose another rate, or No tax, if this line differs. For a customer exempt from VAT, new lines start on VAT exempt." },
    { target: "[data-assist=\"add-line\"]", title: "+ Add line", text: "Press this for each further line you need." },
    { target: "#notes", title: "Message on quote", text: "Anything the customer should read on the quote, for example how long the prices hold." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total, kept up to date as you type. Check them before you save." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Press this yourself if you are giving the quote to the customer now: it saves the quote and marks it as sent, as the bar says. Save and new does the same and opens an empty quote. Save draft keeps the quote as a draft to finish later. A quote puts nothing in your books either way." },
    { title: "That is a quote", text: "From its page you can send it by email or print it. When the customer agrees, turn it into a sales order or an invoice there, with the same lines and prices. Press Help at any time to ask how." },
  ],
};
