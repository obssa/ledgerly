import type { Tour } from "@/lib/assist/tours";

export const newBudget: Tour = {
  id: "new-budget",
  title: "Create a budget",
  start: "/budgets",
  section: "accounting/budgets#create-a-budget",
  may: "accounting.budgets",
  steps: [
    { title: "Create a budget", text: "A budget is your plan for a fiscal year: what you expect to earn and to spend, account by account and month by month. This tour points at the form that starts one. You do the typing. Nothing is saved until you press Create budget yourself." },
    { target: "section[aria-label=\"New budget\"]", title: "New budget", text: "A budget is started here. It posts nothing to your books: it is set beside your real figures in the Budget vs actuals report." },
    { target: "#budget-name", title: "Name", text: "What the budget is called, such as Budget 2026/27. Each budget needs its own name." },
    { target: "#budget-year", title: "Fiscal year", text: "The year the budget plans. This year is chosen to begin with." },
    { target: "#budget-subdivide", title: "Subdivide by", text: "Not subdivided makes one budget for the whole company. Location, Class or Project plans each of them separately, entered one at a time." },
    { target: "#budget-prefill", title: "Start from", text: "Nothing leaves every amount for you to type. Actual figures starts from what really happened the year before, period for period. A copy of another budget starts from that budget's amounts." },
    { target: "#budget-from", title: "Budget to copy", optional: true, text: "Shown when you start from a copy. Choose the budget whose amounts to copy. It must be subdivided the same way." },
    { target: "section[aria-label=\"New budget\"] button[type=\"submit\"]", title: "Create budget", text: "Press this yourself. The budget opens, ready for its amounts." },
    { title: "That is a budget", text: "On the budget's page, type an amount for each account in each period as a positive number, use Copy across to repeat one through the year, and press Save budget. Budget vs actuals then sets the plan beside what happened. Press Help at any time to ask how." },
  ],
};
