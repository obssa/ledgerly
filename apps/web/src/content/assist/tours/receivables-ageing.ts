import type { Tour } from "@/lib/assist/tours";

export const receivablesAgeing: Tour = {
  id: "receivables-ageing",
  title: "Read who owes you (AR ageing)",
  start: "/reports/ar-ageing",
  section: "reports/receivables-and-payables#ar-ageing-summary",
  may: "reports.view",
  steps: [
    { title: "Read who owes you (AR ageing)", text: "The AR ageing shows what each customer owes you and how late it is, so you know whom to chase. This tour points at how to read it. It changes nothing." },
    { target: "nav[aria-label=\"View\"]", title: "Summary or Detail", text: "Summary has one row for each customer. Detail lists every open invoice behind it, one by one. This tour stays on Summary." },
    { target: "#range", title: "Days late counted at", text: "The day the lateness is counted at. It opens on Today. Pick an earlier day, or type one in Date beside it, to see what was open on that day." },
    { target: "#interval", title: "Days per ageing period", text: "Under View. How many days each ageing period lasts, from 1 to 365. It opens on 30, which gives 1 to 30 days late, 31 to 60 and so on." },
    { target: "#periods", title: "Number of periods", text: "How many ageing periods there are, from 2 to 12. It opens on 4, so the last one is Over 90 days." },
    { target: "[data-assist=\"compare-with\"]", title: "Compare with", text: "Open this and choose A month earlier to see whether what each customer owes is growing or shrinking." },
    { target: "form[aria-label=\"Days late counted at\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it yourself after any change to draw the ageing again." },
    { target: "section[aria-label=\"AR ageing\"]", title: "The columns", text: "One row for each customer. Current is not yet due, and the columns after it are what is late, by how many days. Not applied is credit notes and payments not yet set against an invoice, and Owes is the customer's balance." },
    { target: "section[aria-label=\"AR ageing\"]", title: "The amounts", text: "An amount opens the detail for that customer and that period, where the invoices listed add up to it. A customer's Owes opens everything behind their balance, and their name opens their statement. The Total row equals Accounts receivable in the trial balance." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Under Export, Save this report keeps the ageing with these choices, to open again or have emailed, and Download CSV and Download Excel give it as a file. Print prints it or saves it as a PDF." },
    { title: "That is the AR ageing", text: "To chase a customer, open their statement from their name and send it. The AP ageing shows the same for what you owe suppliers. Press Help at any time to ask how." },
  ],
};
