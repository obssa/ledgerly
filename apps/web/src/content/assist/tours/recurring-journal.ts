import type { Tour } from "@/lib/assist/tours";

export const recurringJournal: Tour = {
  id: "recurring-journal",
  title: "Set up a recurring journal",
  start: "/journal/recurring/new",
  section: "accounting/recurring-journals#set-up-a-recurring-journal",
  may: "journals.create",
  steps: [
    { title: "Set up a recurring journal", text: "A recurring journal holds the lines of an entry once and posts them on a schedule, such as rent accrued every month. This tour points at each part of the form. You do the typing. Nothing is saved until you press Set up recurring journal yourself." },
    { target: "#name", title: "Name", text: "What it is called in the list of recurring journals, such as Office rent." },
    { target: "#memo", title: "Memo on each entry", text: "What each posting is for, such as Office rent for the month. Every entry it posts carries this memo." },
    { target: "#frequency", title: "Repeats", text: "How often it posts: every month, every quarter or every year." },
    { target: "#next_on", title: "First entry on", text: "The date of the first posting. A date late in a month stays late: an entry on the 31st posts on the last day of shorter months." },
    { target: "#ends_on", title: "Last entry by", text: "Choose a date if it should stop, or leave it empty to run until you stop it." },
    { target: "[data-assist=\"journal-lines\"]", title: "Lines", text: "The lines every posting carries, as on a manual journal. The next steps go through the first line." },
    { target: "#account-0", title: "Account", text: "Choose the account for this line." },
    { target: "#debit-0", title: "Debit or credit", text: "Type the amount in Debit or in Credit, one or the other, never both." },
    { target: "#desc-0", title: "Description", text: "A few words for this line, if it needs its own." },
    { target: "[data-assist=\"journal-balance\"]", title: "Balanced", text: "The totals of both sides. It reads Balanced when they are equal, and the recurring journal can be set up only then. Until then it says by how much the entry is out." },
    { target: "[data-assist=\"add-line\"]", title: "Add a line", text: "The form opens with two lines. Press this for each further line you need." },
    { target: "[data-assist=\"save-recurring-journal\"]", title: "Set up recurring journal", text: "Press this yourself. Each entry then posts on its date without approval, so the total must stay within your company's approval limit for manual journals." },
    { title: "That is a recurring journal", text: "It posts by itself within the hour of coming due, each time as an ordinary manual journal with the next journal number. To pause or change it, open it from Accounting, Recurring journals. Press Help at any time to ask how." },
  ],
};
