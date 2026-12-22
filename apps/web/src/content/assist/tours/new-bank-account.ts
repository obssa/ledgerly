import type { Tour } from "@/lib/assist/tours";

export const newBankAccount: Tour = {
  id: "new-bank-account",
  title: "Open a bank or cash account",
  start: "/banking?tab=new",
  section: "banking/bank-and-cash-accounts#open-a-new-account",
  may: "banking.manage",
  steps: [
    { title: "Open a bank or cash account", text: "Every place your business keeps money gets an account of its own: each bank account, each mobile money wallet, each cash box. This tour points at each part of the form. You do the typing. Nothing is saved until you press Open account yourself." },
    { target: "#name", title: "Name", text: "What you call the account, for example CBE Bole current account or Telebirr wallet." },
    { target: "#kind", title: "Kind", text: "Bank account, Mobile-money wallet, or Cash box or petty cash. The form asks only what that kind needs, so its last fields change with your choice." },
    { target: "#currency", title: "Currency", text: "The currency the bank keeps the account in. It starts in your company's currency, and it cannot change once the account has entries." },
    { target: "#parent_id", title: "Sub-account of", text: "To put the account under another of the same kind and currency, such as a savings account under its current account, choose that one. Otherwise leave None (a main account)." },
    { target: "[data-assist=\"new-account-code\"]", title: "Code", text: "The code the account will get in your chart of accounts: the next free one for its kind, or the one beside its main account. You can re-code it in the chart later." },
    { target: "[id=\"bank_details.bank_name\"]", title: "Bank", optional: true, text: "For a bank account: the name of the bank. The Account number and the Branch go in the two fields after it." },
    { target: "[id=\"bank_details.provider\"]", title: "Wallet provider", optional: true, text: "For a wallet: who runs it, such as telebirr, M-PESA or CBE Birr. The Wallet number goes in the field after it." },
    { target: "#float_amount", title: "Float", optional: true, text: "For petty cash kept at a fixed amount: what the box is topped up to. Leave it empty for none." },
    { target: "section[aria-label=\"New account\"] button[type=\"submit\"]", title: "Open account", text: "Check the name, the kind and the currency, then press this yourself. Opening an account posts nothing to your books." },
    { title: "That is a new account", text: "The account's page opens, with its register. The balance it had on the day you started is entered as an opening balance. Press Help at any time to ask how." },
  ],
};
