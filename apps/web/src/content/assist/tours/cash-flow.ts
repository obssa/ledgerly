import type { Tour } from "@/lib/assist/tours";

export const cashFlow: Tour = {
  id: "cash-flow",
  title: "Read the cash flow statement",
  start: "/reports/cash-flow",
  section: "reports/financial-statements#cash-flow-statement",
  may: "reports.view",
  steps: [
    { title: "Read the cash flow statement", text: "The cash flow statement shows where cash came from and where it went over a period: cash here is your cash, bank and mobile money accounts. This tour points at how to choose the period and read the figures. It changes nothing." },
    { target: "#range", title: "Report period", text: "Pick a ready period, such as Last month or This fiscal year. It opens on This fiscal year to date." },
    { target: "#from", title: "From", text: "For other dates, type the first day here and the last day in To beside it. The period changes to Custom by itself." },
    { target: "[data-assist=\"compare-with\"]", title: "Compare with", text: "Open this to set the statement beside up to three other periods, such as Previous period or Same period last year, with change columns." },
    { target: "form[aria-label=\"Report period\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it yourself after any change to draw the statement again." },
    { target: "nav[aria-label=\"Method\"]", title: "Method", text: "Under View. Indirect starts from the profit, adds back depreciation and shows the change in working capital. Direct shows the cash itself: received from customers, paid to suppliers and so on. Press either to see the statement that way." },
    { target: "section[aria-label^=\"Cash flow statement\"]", title: "The statement", text: "Three parts: operating, investing and financing activities, each ending in the cash it brought in or used. Below them, Net change in cash, then Cash at the start and Cash at the end. An amount opens the entries behind it." },
    { target: "[data-assist=\"cash-check\"]", title: "Agrees with the cash accounts", text: "In green, this confirms that the change in cash on the statement equals what your cash, bank and mobile money accounts moved in the period. In red, it says the two do not agree." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Under Export, Save this report keeps the statement with these choices, to open again or have emailed, and Download CSV and Download Excel give it as a file. Print prints it or saves it as a PDF." },
    { title: "That is the cash flow statement", text: "The profit and loss and the balance sheet are under All reports, and are read the same way. Press Help at any time to ask what a figure means." },
  ],
};
