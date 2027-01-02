import type { Tour } from "@/lib/assist/tours";

export const generalLedger: Tour = {
  id: "general-ledger",
  title: "Read the general ledger",
  start: "/reports/general-ledger",
  section: "reports/ledger-reports#general-ledger",
  may: "reports.view",
  steps: [
    { title: "Read the general ledger", text: "The general ledger lists every line posted to each account in a period, with the running balance. This tour points at how to choose what it shows and how to read it. It changes nothing." },
    { target: "#range", title: "Report period", text: "Pick a ready period, or type other dates in From and To beside it. A long period with every account may show only its first lines, so choose a shorter period or one account." },
    { target: "[data-assist=\"show-filter\"]", title: "Filter", needs: "press", unless: "#filter-account_ids", text: "Press Filter to see what the ledger can be narrowed to: a number, their reference, words, an amount, accounts, names, transaction types and more. Each filter in use then shows as a chip with a cross, and Clear all takes them all off." },
    { target: "#filter-number", title: "Number", text: "Type an invoice, bill, payment or journal number to see only the lines of that transaction. The whole number is found, in capitals or not." },
    { target: "#filter-account_ids", title: "Account", text: "Choose none for every account, or one or several to see their lines alone. Hold Ctrl (⌘ on a Mac) to choose more than one." },
    { target: "input[type=\"checkbox\"][name=\"subs\"]", title: "With their sub-accounts", text: "Tick this to add the accounts under the ones you chose, each with its own lines." },
    { target: "#filter-source", title: "Transaction type", text: "To see some kinds of transaction only, choose them here, for example Payments received or Manual journals." },
    { target: "form[aria-label=\"Report period\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it yourself after any change to draw the ledger again." },
    { target: "[data-assist=\"customize-columns\"]", title: "Columns", text: "Open this to tick more columns, such as Due date, Location, Class, Project or Created by, and to change their order." },
    { target: "[data-assist=\"ledger-account\"]", title: "The account", optional: true, text: "Each account has a card of its own. Its name opens it in the chart of accounts. Reclassify lines moves lines posted to the wrong account to another one, with a correcting entry." },
    { target: "[data-assist=\"ledger-lines\"]", title: "Its lines", optional: true, text: "The first row is the balance brought forward. Then one row for each line posted: Split is the other account of the entry, and Balance is the running balance. A number or an amount opens the transaction itself." },
    { target: "[data-assist=\"ledger-lines\"]", title: "Balance and Change in the period", optional: true, text: "The last rows add up the debits and the credits and give the balance at the end of the period. An amount on the balance sheet or the trial balance opens on that balance, and one on the profit and loss on Change in the period." },
    { target: "section[aria-label=\"Total of the accounts shown\"]", title: "Total of the accounts shown", optional: true, text: "With more than one account shown, this adds them up: what was brought forward, the debits, the credits, the change in the period and the balance." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Under Export, Download CSV and Download Excel give the ledger as a file, with the columns you chose. Save this report keeps it to open again, and a saved general ledger is for one account. Print prints it or saves it as a PDF." },
    { title: "That is the general ledger", text: "An amount on the profit and loss, the balance sheet or the trial balance opens this page on its account, with a link back at the top. Press Help at any time to ask where a transaction posted." },
  ],
};
