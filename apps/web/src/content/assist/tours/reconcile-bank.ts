import type { Tour } from "@/lib/assist/tours";

export const reconcileBank: Tour = {
  id: "reconcile-bank",
  title: "Reconcile a bank account",
  start: "/banking/reconciliations",
  section: "banking/reconcile#start-a-reconciliation",
  may: "banking.reconcile",
  steps: [
    { title: "Reconcile a bank account", text: "Reconciling proves that your books and the bank's statement agree, line by line, up to the statement's date. This tour shows how it starts. Nothing is saved until you press Start reconciling yourself." },
    { target: "section#start", title: "Start a reconciliation", needs: "open", text: "Click the account you have a statement for, and the tour goes on there." },
    { target: "section[aria-label=\"Start\"]", on: "/banking/*/reconcile", title: "Reconcile a statement", text: "A reconciliation begins with two figures from the statement in your hand. It carries on from where the last one ended." },
    { target: "#statement_date", title: "Statement ends on", text: "The statement's last date. It is after the last reconciliation and not in the future." },
    { target: "#ending_balance", title: "Ending balance on the statement", text: "The closing balance for that day, exactly as printed on the statement." },
    { target: "section[aria-label=\"Start\"] button[type=\"submit\"]", title: "Start reconciling", text: "Press this yourself. The workspace opens, with every entry in the account up to that date for you to tick." },
    { title: "That is how it starts", text: "Tick each entry that is on the statement. When the difference is 0.00, press Finish reconciliation. Save for later keeps your ticks if you have to stop." },
  ],
};
