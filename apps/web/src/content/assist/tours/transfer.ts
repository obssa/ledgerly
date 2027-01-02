import type { Tour } from "@/lib/assist/tours";

export const transfer: Tour = {
  id: "transfer",
  title: "Move money between accounts",
  start: "/banking/transfers/new",
  section: "banking/transfers-and-cash-counts#move-money-between-accounts",
  may: "banking.transfer",
  steps: [
    { title: "Move money between accounts", text: "A transfer moves money from one of your own accounts to another, such as from the bank to the petty cash tin. It is neither income nor an expense. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#from_account_id", title: "From", text: "The account the money leaves. An account in another currency shows it, for example (USD)." },
    { target: "#to_account_id", title: "To", text: "The account the money goes into." },
    { target: "#amount", title: "Amount sent", text: "What left the From account, in that account's currency." },
    { target: "#amount_received", title: "Amount received", optional: true, text: "Shown when the two accounts are in different currencies: what arrived in the To account, in its currency." },
    { target: "#fx_rate", title: "Rate", optional: true, text: "Shown for a foreign currency: how much of your company's currency one unit of it is worth. Leave it empty for the day's rate." },
    { target: "#fee", title: "Fee", text: "Any fee the bank or wallet charged for the transfer, in the currency of the From account. It goes to bank charges." },
    { target: "#date", title: "Date", text: "The day the money moved." },
    { target: "#memo", title: "Memo", text: "What the transfer was for, for example Float for the Hawassa shop." },
    { target: "button[name=\"intent\"][value=\"draft\"]", title: "Save draft", text: "Keeps the transfer to finish later. It moves no money until it is posted." },
    { target: "button[data-entry-main]", title: "Save and close", text: "Check the two accounts and the amount, then press this yourself. The transfer is posted and its own page opens. Save and new posts it and starts the next transfer." },
    { title: "That is a transfer", text: "Each transfer gets its own number, such as TRF-12, and is listed under Banking, Transfers. It can be edited or voided from its page. Press Help at any time to ask how." },
  ],
};
