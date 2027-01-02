import type { Tour } from "@/lib/assist/tours";

export const trialBalance: Tour = {
  id: "trial-balance",
  title: "Read the trial balance",
  start: "/reports/trial-balance",
  section: "reports/ledger-reports#trial-balance",
  may: "reports.view",
  steps: [
    { title: "Read the trial balance", text: "The trial balance lists every account with its balance, debits on one side and credits on the other. The two totals are always equal. This tour points at how to read it. It changes nothing." },
    { target: "nav[aria-label=\"Trial balance at a date or for a period\"]", title: "At a date or for a period", text: "At a date shows each account's balance on one day. For a period shows the opening balance, the movement and the closing balance." },
    { target: "[data-assist=\"report-period\"]", title: "As of", optional: true, text: "Open this to choose the day the balances are for, then press Run report." },
    { target: "#rows", title: "Rows", optional: true, text: "Under View. Which accounts are listed: all of them, those with activity, or only those with a balance." },
    { target: "section[aria-label=\"Trial balance\"]", title: "The trial balance", text: "Each account with its debit or credit balance, and the totals at the foot. An amount opens the entries behind it." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Export gives the report as a CSV or an Excel file, which is how accountants and auditors usually ask for it. Print also saves it as a PDF." },
    { title: "That is the trial balance", text: "To see every entry of one account, open the general ledger from All reports. Press Help at any time to ask how." },
  ],
};
