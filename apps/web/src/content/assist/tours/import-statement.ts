import type { Tour } from "@/lib/assist/tours";

export const importStatement: Tour = {
  id: "import-statement",
  title: "Import a bank statement",
  start: "/banking",
  section: "banking/bank-statements#import-a-statement",
  may: "banking.review",
  steps: [
    { title: "Import a bank statement", text: "Importing the bank's statement lists every line the bank recorded, so each can be matched to your books or entered from it. This tour shows where. Nothing is brought in until you press Import statement yourself." },
    { target: "section[aria-label=\"Accounts\"]", title: "Open the account", needs: "open", text: "Click the name of the bank or wallet account the statement is for, and the tour goes on there." },
    { target: "a[href$=\"/statement\"]", on: "/banking/*", title: "Statement lines", needs: "open", text: "Click this tab. It holds the lines of the statements imported for this account." },
    { target: "section[aria-label=\"Import\"]", on: "/banking/*/statement", title: "Import", text: "A statement is brought in here, as a file downloaded from your bank's website or as lines you paste." },
    { target: "label[for=\"file\"]", title: "Statement file", text: "Choose the statement your bank gives you: a CSV or Excel export, or the PDF from internet banking, not a scan." },
    { target: "section[aria-label=\"Import\"] details", title: "Or paste the lines", optional: true, text: "Open this to paste the lines instead, with the header row, when you have them in a spreadsheet." },
    { target: "section[aria-label=\"Import\"] button[type=\"submit\"]", title: "Import statement", text: "Press this yourself. Lines already imported are skipped, so a statement that overlaps the last one adds only the new lines." },
    { target: "section[aria-label=\"Lines\"]", title: "Lines", text: "The imported lines wait here for review. Match each to a payment already in the books, categorise it to an account, or exclude it." },
    { title: "That is a statement imported", text: "Importing posts nothing by itself: the books change only as you match or categorise each line. Bank rules can categorise the usual ones for you." },
  ],
};
