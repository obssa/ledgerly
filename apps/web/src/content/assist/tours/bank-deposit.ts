import type { Tour } from "@/lib/assist/tours";

export const bankDeposit: Tour = {
  id: "bank-deposit",
  title: "Make a bank deposit",
  start: "/banking/deposits/new",
  section: "banking/bank-deposits#make-a-deposit",
  may: "banking.deposit",
  steps: [
    { title: "Make a bank deposit", text: "A deposit takes the cash and cheques waiting in undeposited funds, and any other money on the same slip, into the bank in one line, as on the bank's slip. You do the typing. Nothing is saved until you press a save button yourself." },
    { target: "#bank_account_id", title: "Account", text: "Where the money is banked. If the account is missing, choose + Add new at the top of the list." },
    { target: "#date", title: "Date", text: "The day the money was banked. It cannot be later than today." },
    { target: "#slip_number", title: "Deposit slip no.", text: "The number on the bank's deposit slip." },
    { target: "section[aria-label=\"Payments waiting\"]", title: "Select the payments", text: "Payments received into undeposited funds that are not on a deposit yet. Tick each one you are banking. The box at the top ticks every payment shown." },
    { target: "#method_filter", title: "Payment method", optional: true, text: "If you bank cheques and cash separately, choose a method here to show only those payments." },
    { target: "section[aria-label=\"Other funds\"]", title: "Add funds to this deposit", text: "Other money banked on the same slip, a line each: a loan, a supplier's refund, the owner's money. Choose the Account and type the Amount; a negative amount takes money out, such as a bank fee. Takings with VAT take a Tax code, and Amounts are says whether the amounts include it." },
    { target: "#memo", title: "Memo", text: "A note for the deposit, if it needs one. It can run to several lines." },
    { target: "#cash_back_account_id", title: "Cash back goes to", text: "If you kept some cash back, choose where it goes, petty cash for example. Type the Cash back amount beside it." },
    { target: "[data-assist=\"deposit-totals\"]", title: "Total banked", text: "The payments, plus the other funds and their tax, less the cash back. The Total banked is what reaches the account." },
    { target: "button[name=\"intent\"][value=\"draft\"]", title: "Save draft", text: "Keeps the deposit to finish later. Nothing is in your books until it is posted." },
    { target: "button[name=\"then\"][value=\"close\"]", title: "Save and close", text: "Check the total, then press this yourself to post the deposit and open it. Save and new, beside it, posts it and starts the next one." },
    { title: "That is a deposit", text: "The payments on it are no longer waiting to be deposited. The deposit can be edited, voided or printed from its page. Press Help at any time to ask how." },
  ],
};
