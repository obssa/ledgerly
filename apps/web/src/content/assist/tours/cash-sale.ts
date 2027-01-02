import type { Tour } from "@/lib/assist/tours";

export const cashSale: Tour = {
  id: "cash-sale",
  title: "Record a cash sale",
  start: "/sales-receipts/new",
  section: "sales/cash-sales#record-a-cash-sale",
  may: "payments.receive",
  steps: [
    { title: "Record a cash sale", text: "A cash sale is a sale paid on the spot, so there is nothing to collect later. This tour points at each part of the form. You do the typing, and nothing is saved until you press a save button yourself." },
    { target: "#contact_id", title: "Customer", text: "Choose who bought. For walk-in customers, many businesses keep one customer called, for example, Walk-in customer." },
    { target: "#reference", title: "Till slip or transaction number", text: "The card or wallet transaction number, if you have one. You can leave it empty." },
    { target: "#paid_from_account_id", title: "Received into", text: "The account the money went into, for example the cash box or the bank account." },
    { target: "#payment_method", title: "Payment method", text: "How the customer paid: cash, card, bank transfer, mobile money, cheque or other." },
    { target: "#number", title: "Sales receipt no.", text: "The next number in the sequence is filled in for you. If you number from a book, type the number here." },
    { target: "#issue_date", title: "Sale date", text: "The day of the sale. It starts as today." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Product/service\"]", title: "Product/service", text: "One line for each thing you sold. Choose it here, and its name and price are filled in. For more lines, press + Add line under them." },
    { target: "section[aria-label=\"Line items\"] input[aria-label=\"Quantity\"]", title: "Qty", text: "Type how many, and check the Unit price beside it. The amount of the line is worked out for you." },
    { target: "section[aria-label=\"Line items\"] select[aria-label=\"Tax\"]", title: "Tax", optional: true, text: "The tax rate of this line. Choose another rate, or No tax, if this line differs. For a customer exempt from VAT, new lines start on VAT exempt." },
    { target: "section[aria-label=\"Totals\"]", title: "Totals", text: "The subtotal, the tax and the total. The total should be what the customer paid." },
    { target: "section[aria-label=\"Posting preview\"]", title: "What this posts to the books", text: "Press Show to see the entry the sale makes: the money into the account you chose, the income, and the tax. Stock products leave your stock at their cost." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Check the total, then press this yourself. The sale is posted at once, the money is in the account you chose, and the sale opens. Save and new, beside it, posts it and starts the next sale. Save draft keeps the sale without posting it, to finish later." },
    { title: "That is a cash sale", text: "It shows in Sales, Cash sales. From its page you can print the receipt for the customer. Press Help at any time to ask how." },
  ],
};
