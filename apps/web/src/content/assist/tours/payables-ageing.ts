import type { Tour } from "@/lib/assist/tours";

export const payablesAgeing: Tour = {
  id: "payables-ageing",
  title: "Read what you owe (AP ageing)",
  start: "/reports/ap-ageing",
  section: "reports/receivables-and-payables#ap-ageing-summary-and-detail",
  may: "reports.view",
  steps: [
    { title: "Read what you owe (AP ageing)", text: "The AP ageing shows what you owe each supplier and how late it is, so you know whom to pay first. This tour points at how to read it. It changes nothing." },
    { target: "nav[aria-label=\"View\"]", title: "Summary or Detail", text: "Summary has one row for each supplier. Detail lists every open bill behind it, one by one. This tour stays on Summary." },
    { target: "#range", title: "Days late counted at", text: "The day the lateness is counted at. It opens on Today. Pick an earlier day, or type one in Date beside it, to see what was owed on that day." },
    { target: "#interval", title: "Days per ageing period", text: "Under View. How many days each ageing period lasts, from 1 to 365. It opens on 30, which gives 1 to 30 days late, 31 to 60 and so on." },
    { target: "#periods", title: "Number of periods", text: "How many ageing periods there are, from 2 to 12. It opens on 4, so the last one is Over 90 days." },
    { target: "[data-assist=\"compare-with\"]", title: "Compare with", text: "Open this and choose A month earlier to see whether what you owe each supplier is growing or shrinking." },
    { target: "form[aria-label=\"Days late counted at\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it yourself after any change to draw the ageing again." },
    { target: "section[aria-label=\"AP ageing\"]", title: "The columns", text: "One row for each supplier. Current is not yet due, and the columns after it are what is late, by how many days. Not applied is payments made in advance and supplier credits not yet set against a bill, and We owe is the balance with that supplier." },
    { target: "section[aria-label=\"AP ageing\"]", title: "The amounts", text: "An amount opens the detail for that supplier and that period, where the bills listed add up to it. A supplier's We owe opens everything behind the balance, and their name opens their statement. The Total row equals Accounts payable in the trial balance." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Under Export, Save this report keeps the ageing with these choices, to open again or have emailed, and Download CSV and Download Excel give it as a file. Print prints it or saves it as a PDF." },
    { title: "That is the AP ageing", text: "Use it each week to decide whom to pay. The AR ageing shows the same for what customers owe you. Press Help at any time to ask how to pay a supplier." },
  ],
};
