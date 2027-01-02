import type { Tour } from "@/lib/assist/tours";

export const profitAndLoss: Tour = {
  id: "profit-and-loss",
  title: "Read the profit and loss",
  start: "/reports",
  section: "reports/financial-statements#profit-and-loss",
  may: "reports.view",
  steps: [
    { title: "Read the profit and loss", text: "The profit and loss shows what you earned and what you spent over a period, and what is left. This tour points at how to choose the period and read the figures. It changes nothing." },
    { target: "[data-assist=\"report-period\"]", title: "The toolbar", text: "What the report covers is chosen in this row. Each button says what is chosen now and opens a panel: Period, Compare, Filter and View." },
    { target: "#range", title: "Period", text: "Pick a ready period, such as This month or This fiscal year. For other dates, set From and To beside it." },
    { target: "[data-assist=\"compare-with\"]", title: "Compare", optional: true, text: "Open this to set the report beside up to three other periods, such as Previous period or Same period last year." },
    { target: "#by", title: "Display columns by", optional: true, text: "Under View. One column for the whole period, or a column for each month or quarter to see how the figures move, or for each location, class or project." },
    { target: "form[aria-label=\"Report period\"] button[type=\"submit\"]", title: "Run report", text: "Every panel ends with Run report. Press it after any change to draw the report again with everything chosen in all of them." },
    { target: "nav[aria-label=\"Basis\"]", title: "Basis", optional: true, text: "Also under View. Accrual counts income when it is invoiced and costs when they are billed. Cash counts them when the money moves." },
    { target: "section[aria-label=\"Profit and loss statement\"]", title: "The statement", text: "Income at the top, then what the goods you sold cost you, then your other costs, down to the net profit. An amount opens the entries behind it." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Export keeps the report with these choices to open again, or gives it as a CSV or an Excel file. Print also saves it as a PDF." },
    { title: "That is the profit and loss", text: "The balance sheet, the cash flow statement and every other report are under All reports, and are read the same way. Press Help at any time to ask what a figure means." },
  ],
};
