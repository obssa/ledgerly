import type { Tour } from "@/lib/assist/tours";

export const monthEndClose: Tour = {
  id: "month-end-close",
  title: "Close the month",
  start: "/close",
  section: "accounting/close-the-books#run-the-month-end-checklist",
  may: "periods.close",
  steps: [
    { title: "Close the month", text: "Closing the books locks a period, so the figures you have finished with stay as they are. This tour points at the month-end checklist and at the button that closes the period. You do the typing. Nothing is closed until you press the Close the books through button yourself." },
    { target: "#period_end", title: "Period ends on", text: "The last day of the period you want to close. It starts on the end of last month." },
    { target: "[data-assist=\"close-check\"] button[type=\"submit\"]", title: "Check", text: "Press Check after you change the date, and the checklist is worked out again for that day. Beside the button, the page says how far the books are closed already." },
    { target: "section[aria-label=\"Checklist\"]", title: "Before closing through", text: "Each item is marked Done or To do, with a line saying what is left: bank accounts reconciled, stock valued, documents posted, depreciation posted and more. Press Open beside an item to go where it is fixed." },
    { target: "section[aria-label=\"Close\"]", title: "Close the period", optional: true, text: "Read the note first. Items still To do do not block the close: they are kept in the record of the close, in the audit log, so anyone can later see what was outstanding." },
    { target: "section[aria-label=\"Close\"] button[type=\"submit\"]", title: "Close the books through", optional: true, text: "Check the date on the button, then press it yourself. After that nothing new can be posted on or before that day. Only an owner or admin can still edit or void documents dated then, or reopen the period." },
    { target: "section[aria-label=\"Year-end\"]", title: "Year-end", optional: true, text: "Your fiscal years, each Open, Closed or Reopened. When a year has ended, this card offers to close it: the year's profit or loss goes to retained earnings and the next year opens." },
    { title: "That is the month-end close", text: "A closed period is reopened under Settings, Accounting, in Closed periods, by an owner or admin with a reason. A good month end also includes posting accruals and revaluing foreign balances. Press Help at any time to ask how." },
  ],
};
