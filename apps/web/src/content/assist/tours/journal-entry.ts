import type { Tour } from "@/lib/assist/tours";

export const journalEntry: Tour = {
  id: "journal-entry",
  title: "Post a manual journal",
  start: "/journal/new",
  section: "accounting/journal-entries#post-a-manual-journal",
  may: "journals.create",
  steps: [
    { title: "Post a manual journal", text: "A journal entry is for what no document covers: an accrual, a correction, a month-end adjustment. This tour points at each part of the form. You do the typing, and nothing is saved until you press a save button yourself." },
    { target: "#date", title: "Journal date", text: "The day the entry is for. It can be today or earlier, not later, and not in a period that is closed." },
    { target: "#reference", title: "Journal no.", text: "Filled in with the number after your last journal. Change it if you number journals your own way; a number already used is refused at once." },
    { target: "#reverse_on", title: "Reverse on", optional: true, text: "For an accrual: the day the entry is to be turned round by itself, usually the first day of the next month. Leave it empty otherwise." },
    { target: "[data-assist=\"journal-lines\"]", title: "Lines", text: "Each line is one account with an amount on one side. The next steps go through the first line." },
    { target: "#account-0", title: "Account", text: "Choose the account. On an empty line, the amount still needed to balance the entry is filled in for you." },
    { target: "#debit-0", title: "Debit or credit", text: "Type the amount in Debit or in Credit, one or the other, never both." },
    { target: "#desc-0", title: "Description", text: "A few words for this line, if it needs its own." },
    { target: "#name-0", title: "Name", optional: true, text: "The customer or supplier the line is about. It is needed on a line to accounts receivable or accounts payable." },
    { target: "[data-assist=\"journal-balance\"]", title: "Balanced", text: "The totals of both sides. The entry can be posted only when they are equal; until then this says by how much it is out." },
    { target: "#memo", title: "Memo", text: "Why the entry is made. It is kept with the entry and shows in the reports, so write it for the person who reads it next year." },
    { target: "[data-assist=\"save\"]", title: "Save", text: "Save and close posts the entry. Save and new posts it and opens an empty form. Save draft keeps it without posting anything." },
    { title: "That is a journal entry", text: "A posted journal can be edited or reversed later, and every version is kept. Press Help at any time to ask how." },
  ],
};
