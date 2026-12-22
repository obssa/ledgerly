import type { Tour } from "@/lib/assist/tours";

export const periodLock: Tour = {
  id: "period-lock",
  title: "Lock a period",
  start: "/settings/accounting",
  section: "settings/accounting-settings#closed-periods",
  may: "periods.close",
  steps: [
    { title: "Lock a period", text: "Closing a period locks it: nothing new can be posted on or before the lock date. This tour points at the fiscal year and at the lock date on this page. You do the typing. Nothing is saved until you press Save lock date yourself." },
    { target: "section[aria-label=\"Fiscal year\"]", title: "Fiscal year", text: "The fiscal year you are in, from its first day to its last, and whether it is open. After a year-end close, the next year shows under it as Next." },
    { target: "section[aria-label=\"Period lock\"]", title: "Closed periods", text: "The lock date is kept here. The line above the form says how far the books are closed now, or that no period is closed." },
    { target: "[name=\"books_closed_until__typed\"]", title: "Close the books up to", text: "Enter the last day to lock, such as the last day of last month. Move it forward each month once the month's work is checked." },
    { target: "section[aria-label=\"Period lock\"] [name=\"clear\"]", title: "Reopen every period", optional: true, text: "Only an owner or admin sees this. Tick it to take the lock off every period. To reopen only the latest months, enter an earlier date above instead." },
    { target: "section[aria-label=\"Period lock\"] [name=\"reason\"]", title: "Reason (needed to reopen)", optional: true, text: "Moving the date back, or reopening every period, needs a reason. It is kept in the audit log." },
    { target: "section[aria-label=\"Period lock\"] button[type=\"submit\"]", title: "Save lock date", text: "Press this yourself. The card then says Books are closed up to that date." },
    { title: "That is the period lock", text: "In a closed period an owner or admin can still edit or void a posted document, after confirming and giving a reason. To check a month before you lock it, go to Accounting, Close the books. Press Help at any time to ask how." },
  ],
};
