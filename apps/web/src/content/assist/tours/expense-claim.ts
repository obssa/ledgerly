import type { Tour } from "@/lib/assist/tours";

export const expenseClaim: Tour = {
  id: "expense-claim",
  title: "Make an expense claim",
  start: "/expense-claims/new",
  section: "purchases/expense-claims#make-a-claim",
  may: "expenses.claim",
  steps: [
    { title: "Make an expense claim", text: "An expense claim is for what you paid for the company out of your own pocket: a bus fare, a taxi, a lunch. You list the receipts, and someone else approves the claim. You do the typing. Nothing is saved until you press Save claim yourself." },
    { target: "#issue_date", title: "Date", text: "The date of the claim. It cannot be in the future." },
    { target: "#notes", title: "What it was for", text: "The trip or the purpose, for example Visit to the Sidama washing stations." },
    { target: "[data-assist=\"claim-lines\"]", title: "One row per receipt", text: "Each row is one receipt. The next steps go through the first row. Rows left empty are ignored." },
    { target: "#kind-0", title: "Kind", optional: true, text: "Receipt for something you paid for. Mileage or Daily allowance is worked out at your company's rate: you type the km or the days, and no amount, expense or tax." },
    { target: "#desc-0", title: "What it was", text: "What this row is for, for example Bus to Hawassa and back." },
    { target: "#amount-0", title: "Amount", optional: true, text: "The amount on the receipt, tax included." },
    { target: "#quantity-0", title: "Kilometres or days", optional: true, text: "For Mileage or Daily allowance: the km driven or the number of days. The amount is worked out at your company's rate and shows under it." },
    { target: "#account-0", title: "Expense", optional: true, text: "The expense account the receipt belongs to, for example 6400 Vehicle and fuel. In Tax, after it, choose the VAT if the receipt shows VAT. Otherwise leave None." },
    { target: "[data-assist=\"claim-add-line\"]", title: "+ Another line", text: "Press this for each further receipt. A claim takes up to 20 rows." },
    { target: "section[aria-label=\"New expense claim\"] button[type=\"submit\"]", title: "Save claim", text: "Press this yourself. The claim is saved as a draft and opens. Nothing is in the books yet." },
    { title: "That is an expense claim", text: "On the claim's page, add a photo or scan of each receipt under Files, then press Send for approval. Once someone else approves it, it is paid like any bill. Press Help at any time to ask how." },
  ],
};
