import type { Tour } from "@/lib/assist/tours";

export const newAccount: Tour = {
  id: "new-account",
  title: "Add an account to the chart",
  start: "/accounts",
  section: "accounting/chart-of-accounts#add-an-account",
  may: "accounting.chart",
  steps: [
    { title: "Add an account to the chart", text: "The chart of accounts is the list of every account your books post to. This tour points at the form that adds one, which is under the chart. You do the typing. Nothing is saved until you press Add account yourself." },
    { target: "a[href=\"#new-account\"]", title: "+ New account", text: "The form is under the chart, which runs long. This button takes you straight to it." },
    { target: "section[aria-label=\"Assets\"]", title: "Assets", text: "The chart lists every account by type, from Assets down to Expenses, each with its code, kind and balance. Check that the account you need is not there already, and see which codes are in use." },
    { target: "section[aria-label=\"Add an account\"]", title: "New account", text: "An account is added here. A bank, wallet or cash account is not: those are opened under Banking and cash, where they get their bank details." },
    { target: "#type", title: "Type", text: "Assets, Liabilities, Equity, Income or Expenses. The type decides where the account appears in the reports." },
    { target: "section[aria-label=\"Add an account\"] fieldset", title: "What is it?", optional: true, text: "Asked for an asset only. Bank, wallet or cash account leads to Banking and cash. Another asset, such as equipment, a prepayment or a deposit, carries on here." },
    { target: "#name", title: "Name", text: "What the account is called in every list and report." },
    { target: "#code", title: "Code", optional: true, text: "The account's number, such as 6150. It must not be used by another account. Accounts are listed in code order." },
    { target: "#kind", title: "Kind", optional: true, text: "What the account is used for within its type, such as Operating or Cost of sales for an expense. Leave General if none fits. The line under the field says what the chosen kind does." },
    { target: "#parent_id", title: "Under", optional: true, text: "Leave Top level, or choose the main account this one sits under. Only accounts of the same type are offered. A sub-account takes the type, kind and currency of its main account." },
    { target: "#currency", title: "Currency", optional: true, text: "Shown for an asset or liability account when your company works in more than one currency. It is the currency the account is kept in, such as a loan in dollars." },
    { target: "section[aria-label=\"Add an account\"] [name=\"pays_bills\"]", title: "Can pay bills", optional: true, text: "Only an owner or admin sees this, on some balance sheet accounts such as a loan. Ticked, the account is offered in Paid from when you pay suppliers' bills, for when no money leaves your bank." },
    { target: "section[aria-label=\"Add an account\"] button[type=\"submit\"]", title: "Add account", optional: true, text: "Press this yourself to add the account to the chart." },
    { title: "That is a new account", text: "To rename, re-code or move it later, open it from the chart and change it under Edit account. Accounts are never deleted: one you no longer use is archived. Press Help at any time to ask how." },
  ],
};
