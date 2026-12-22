import type { Tour } from "@/lib/assist/tours";

export const profitAndLoss: Tour = {
  id: "profit-and-loss",
  title: "Read the profit and loss",
  start: "/reports",
  section: "reports/financial-statements#profit-and-loss",
  may: "reports.view",
  steps: [
    { title: "Read the profit and loss", text: "The profit and loss shows what you earned and what you spent over a period, and what is left. This tour points at how to choose the period and read the figures. It changes nothing." },
    { target: "form[aria-label=\"Report period\"]", title: "Report period", text: "Everything about what the report covers is chosen here." },
    { target: "#range", title: "Period", text: "Pick a ready period, such as This month or This fiscal year. For other dates, set From and To beside it." },
    { target: "#by", title: "Display columns by", optional: true, text: "One column for the whole period, or a column for each month or quarter to see how the figures move, or for each location, class or project." },
    { target: "form[aria-label=\"Report period\"] button[type=\"submit\"]", title: "Run report", text: "Press Run report after any change here to draw the report again." },
    { target: "nav[aria-label=\"Basis\"]", title: "Basis", optional: true, text: "Accrual counts income when it is invoiced and costs when they are billed. Cash counts them when the money moves." },
    { target: "section[aria-label=\"Profit and loss statement\"]", title: "The statement", text: "Income at the top, then what the goods you sold cost you, then your other costs, down to the net profit. An amount opens the entries behind it." },
    { target: "[data-assist=\"report-export\"]", title: "Save, download or print", text: "Save keeps the report with these choices to open again. Download gives it as a CSV or an Excel file. Print also saves it as a PDF." },
    { title: "That is the profit and loss", text: "The balance sheet, the cash flow statement and every other report are under All reports, and are read the same way. Press Help at any time to ask what a figure means." },
  ],
};
