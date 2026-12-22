import type { Tour } from "@/lib/assist/tours";

export const openingBalances: Tour = {
  id: "opening-balances",
  title: "Enter opening balances",
  start: "/opening-balances",
  section: "moving-your-books/opening-balances#enter-the-opening-trial-balance",
  may: "accounting.opening",
  steps: [
    { title: "Enter opening balances", text: "Opening balances are where your books stood on the conversion date. This tour points at the trial balance, then at the cards for open invoices, bills and credits. You do the typing. Nothing is saved until you press Post opening balances or a Bring in button yourself." },
    { target: "section[aria-label=\"Opening trial balance\"]", title: "Opening trial balance", text: "Have your old system's trial balance at the conversion date in front of you. If this card asks for the conversion date first, set it under Settings, Accounting, and come back." },
    { target: "[data-assist=\"opening-trial-balance\"]", title: "Debit and Credit", optional: true, text: "The accounts are grouped from Assets to Expenses (year to date). Type each balance in Debit or Credit, as on your old trial balance, and leave accounts with no balance empty. An account kept in another currency takes its balance in that currency, with the rate under its name." },
    { target: "[data-assist=\"opening-difference\"]", title: "Debits equal credits", optional: true, text: "This line reads Debits equal credits when the two totals agree. If they differ, it shows the difference, which goes to Opening balance equity so the books balance and the difference stays visible." },
    { target: "section[aria-label=\"Opening trial balance\"] button[type=\"submit\"]", title: "Post opening balances", optional: true, text: "Press this yourself when the figures are in. It posts one journal entry dated the conversion date. If balances were entered before, it reads Replace opening balances, and the new figures replace the old ones." },
    { target: "section[aria-label=\"Open invoices and bills\"]", title: "Open invoices and bills", optional: true, text: "Accounts receivable and Accounts payable are not in the list above. They come from each invoice a customer still owed, and each bill you still owed, on the conversion date. Enter them here one at a time, or use the import links for many at once." },
    { target: "section[aria-label=\"Open invoices and bills\"] fieldset", title: "Bring in", optional: true, text: "Choose whether this is an invoice a customer still owed or a bill still owed to a supplier." },
    { target: "#customer_id, #supplier_id", title: "Customer or Supplier", optional: true, text: "Choose who owed you, or whom you owed." },
    { target: "#number", title: "Invoice number (from the old books)", optional: true, text: "The number the invoice had in the old books, such as OLD-0042, not one with your own invoice prefix. For a bill, this is your own number if you number bills by hand, and the supplier's invoice number goes in the field beside it." },
    { target: "#issue_date", title: "Issued on", optional: true, text: "The date on the invoice or bill, on or before the conversion date. Enter Due on beside it if you know it." },
    { target: "#amount", title: "Still open on", optional: true, text: "The amount that was still unpaid on the conversion date, in the currency chosen beside it." },
    { target: "section[aria-label=\"Open invoices and bills\"] button[type=\"submit\"]", title: "Bring in the invoice", optional: true, text: "Press this yourself for each one. It posts on the conversion date against Opening balance equity, with no sale, cost or tax recorded again, and is then paid and aged like any other." },
    { target: "section[aria-label=\"Opening credits\"]", title: "Opening credits", optional: true, text: "A customer who had paid or been credited more than their invoices, or a supplier holding an advance of yours: enter who and how much, and press its Bring in button yourself. It waits on their account as not applied until you use it on an invoice or a bill." },
    { title: "That is opening balances", text: "Once the invoices, bills, credits and stock are all in, Opening balance equity should be zero. An amount left on it usually means a figure was missed, entered twice, or differs from the old books. Press Help at any time to ask how." },
  ],
};
