import type { Tour } from "@/lib/assist/tours";

export const bankRules: Tour = {
  id: "bank-rules",
  title: "Add a bank rule",
  start: "/banking/rules",
  section: "banking/bank-rules#add-a-rule",
  may: "banking.review",
  steps: [
    { title: "Add a bank rule", text: "A bank rule says how a kind of statement line is categorised, such as the monthly service charge, so you do not choose the account by hand each time. You do the typing. Nothing is saved until you press Add rule yourself." },
    { target: "section[aria-label=\"Rules\"]", title: "Rules", text: "The rules you already have. They are tried by priority, the lowest first, and the first rule that fits a line is its suggestion." },
    { target: "#rule-name", title: "Name", text: "What the rule is for, for example Monthly service charge." },
    { target: "#rule-contains", title: "When the description has", text: "Words the bank writes in the line's description, for example SERVICE CHARGE. Capital or small letters do not matter." },
    { target: "#rule-direction", title: "For", text: "Whether the rule fits Money in, Money out, or Money in or out." },
    { target: "#rule-bank", title: "On", text: "Choose one bank, wallet or cash account, or leave Any money account." },
    { target: "#rule-min", title: "Amount from", text: "To limit the rule to a size of line, fill in Amount from and Amount up to, without the sign. Leave both empty for any amount." },
    { target: "#rule-target", title: "Categorise to", text: "The account the lines are posted to, for example 6600 Bank charges and payment fees." },
    { target: "#rule-contact", title: "Contact", optional: true, text: "If the lines are for one customer or supplier, such as the landlord for the monthly rent, choose them. Otherwise leave No contact." },
    { target: "#rule-memo", title: "Memo", text: "The memo on the entry. Leave it empty to use the line's own words." },
    { target: "#rule-class", title: "Class", optional: true, text: "The class the entry is tracked under, if these lines belong to one." },
    { target: "#rule-priority", title: "Priority", text: "Which rule is tried first. It starts at 100. Give a narrow rule a lower number than a broad one, so it is tried before it." },
    { target: "#bank-rule-new button[type=\"submit\"]", title: "Add rule", text: "Press this yourself to add the rule. A rule never posts on its own: it shows as a suggestion on the lines it fits." },
    { title: "That is a bank rule", text: "On an account's Statement lines, a line the rule fits shows Categorise by the rule, and Apply the rules posts every such line at once. Press Help at any time to ask how." },
  ],
};
