import type { Tour } from "@/lib/assist/tours";

export const balanceSheet: Tour = {
  id: "balance-sheet",
  title: "Read the balance sheet",
  start: "/reports/balance-sheet",
  section: "reports/financial-statements#balance-sheet",
  may: "reports.view",
  steps: [
    { title: "Read the balance sheet", text: "The balance sheet shows what the business owns and what it owes on one day. This tour points at how to choose the day and read the figures. It changes nothing." },
    { target: "#range", title: "As of", text: "The day the balance sheet is for. It opens on Today. Pick another, such as End of last month, or type a day of your own in Date beside it." },
    { target: "#rows", title: "Rows", text: "Under View. Which accounts are listed. All accounts lists every one, those at nil too. Accounts with activity and Accounts with a balance leave the rest out." },
    { target: "#codes", title: "Account codes", text: "Choose Hide to list the accounts by name alone, without their codes." },
    { target: "#filter-class", title: "Class", optional: true, text: "Under Filter. To count only the lines that carry one class, choose it here. A balance sheet filtered this way may not balance, and the report says so." },
    { target: "#filter-location", title: "Location", optional: true, text: "Under Filter. To count only the lines of one location, choose it here. A balance sheet filtered this way may not balance, and the report says so." },
    { target: "input[type=\"checkbox\"][name=\"fx\"]", title: "Show foreign currency", text: "Under View. Tick this to add a Foreign balance column. Beside each account kept in another currency, such as a US dollar bank account, it shows the balance in that currency." },
    { target: "[data-assist=\"compare-with\"]", title: "Compare with", text: "Open this to set the balance sheet beside up to three other dates, such as A year earlier, with the change in amount or per cent." },
    { target: "form[aria-label=\"As of\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it yourself after any change to draw the balance sheet again." },
    { target: "section[aria-label=\"Balance sheet\"]", title: "The balance sheet", text: "Assets come first, then liabilities, then equity, each group with its total. A sub-account sits under its parent, and the arrow beside a group or a parent folds it into one line. An amount opens the transactions behind it in the general ledger." },
    { target: "[data-assist=\"balance-check\"]", title: "Assets = Liabilities + Equity", text: "In green, this says the balance sheet balances. In red it reads Out by and the difference: unless a class or location is chosen, ask your accountant to look at it. Collapse all beside it folds the statement to its main groups." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Under Export, Save this report keeps the balance sheet with these choices, to open again or have emailed, and Download CSV and Download Excel give it as a file. Print prints it or saves it as a PDF. Each shows the statement folded as you see it." },
    { title: "That is the balance sheet", text: "The profit and loss and the cash flow statement are under All reports, and are read the same way. Press Help at any time to ask what a figure means." },
  ],
};
