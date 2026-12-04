---
title: Bank rules
summary: Tell Evenbooks how to categorise the statement lines that come every month, such as bank charges, SMS fees and interest.
---

Every month your bank statement has the same few lines that only the bank knows about: the monthly service charge, the
SMS alert fee, interest on savings, the mobile money transfer fee. A **bank rule** says how a kind of line is
categorised, so you do not choose the account by hand each time.

A rule never posts on its own. It shows as a suggestion on the lines it fits, and you post them with one click, or all
at once with **Apply the rules**.

## Before you start

- Import a statement first, so you can see the bank's exact words. See [Bank statements](guide:banking/bank-statements).
- Look at how the bank writes the line, for example "SERVICE CHARGE MONTHLY" or "SMS ALERT CHARGE". A rule matches
  words in the description.

## The bank rules list

Go to **Banking › Bank rules**. Each rule shows its name, the words it looks for (**When the description has**) and
whether for money in or out, the account it applies **On**, the **Amount** range, where the lines **Goes to**, the
**Contact** it names, and its **Priority**.

![The bank rules list and the form for a new rule](shot:banking-rules)

## Add a rule

1. Go to **Banking › Bank rules**.
2. Under **New rule**, type a **Name**, for example "Monthly service charge".
3. In **When the description has**, type the words the line contains, for example SERVICE CHARGE. Capital or small
   letters do not matter.
4. In **For**, choose **Money in or out**, **Money in** or **Money out**.
5. In **On**, choose one account, or leave **Any money account**.
6. To limit the rule to a size of line, fill in **Amount from** and **Amount up to**. Leave them empty for any amount.
7. In **Categorise to**, choose the account, for example 6600 Bank charges and payment fees.
8. If the lines are for one customer or supplier, choose them in **Contact**, for example the landlord for the
   monthly rent. Leave **No contact** otherwise.
9. Type a **Memo** for the entry, or leave it empty to use the line's own words.
10. If your company uses classes, choose a **Class**.
11. Set the **Priority**. It starts at 100.
12. Click **Add rule**.

The quickest way is from the statement itself: on a line to review, open **Categorise** and click **Make a rule for
lines like this**. The rule form opens with the line's words, its account and its direction filled in.

| Field | What to enter |
| --- | --- |
| **Name** | What the rule is for. Required. |
| **When the description has** | Words that appear in the line's description. Required. |
| **For** | Money in, money out, or either. |
| **On** | One money account, or any. |
| **Amount from**, **Amount up to** | The smallest and largest line the rule fits, without the sign. Optional. |
| **Categorise to** | The account the line is posted to. Required. |
| **Contact** | The customer or supplier named on the entry. Optional. It does not settle any of their invoices or bills. |
| **Memo** | The memo on the entry. Empty: the line's own words. |
| **Class** | The class the entry is tracked under, when your company uses classes. |
| **Priority** | Which rule is tried first. Lower numbers come first. |

## How Evenbooks picks a rule

For each line to review, Evenbooks tries the active rules in order of **Priority**, lowest first (and the older rule
first when two have the same priority). The first rule that fits is the suggestion. A rule fits when:

- the line's description contains the rule's words;
- the line is on the rule's account, or the rule is for any money account;
- the line goes the rule's way (money in or out);
- the line's size is inside the rule's amount range, if it has one.

> [!TIP]
> Give a narrow rule a lower number than a broad one. For example, "TRANSFER FEE" on the telebirr wallet at priority
> 10 is tried before a general "FEE" rule at priority 100.

## Use rules on a statement

1. Open the account and click **Statement lines**.
2. On **To review**, a line a rule fits shows **Rule** with its name and the account, and **Categorise by the rule**.
   Click it to post that line.
3. To post every line a rule fits at once, click **Apply the rules** above the list.

Evenbooks says how many lines were categorised by the rules. Lines no rule fits stay to review.

## Change or stop using a rule

To change a rule:

1. Go to **Banking › Bank rules**.
2. On the rule, click **Edit**. Its form opens under it, with what the rule has now.
3. Change any field, then click **Save rule**. **Cancel** closes the form without saving.

The change counts from then on: lines to review show the changed rule, and **Apply the rules** uses it.

To stop using a rule:

- **Archive**: the rule stays in the list, marked "(archived)", but fits nothing. Click **Restore** to use it again.
- **Delete**: the rule is removed.

Lines already categorised by a rule keep their entries when the rule is changed, archived or deleted. To change one of those,
undo the line on the statement and categorise it again.

## What happens in your books

Adding, changing, archiving or deleting a rule posts nothing. Categorising a line by a rule posts the same entry as categorising
it by hand: for money out, **Dr** the rule's account and **Cr** the money account; for money in, the other way round.
When the rule has a contact, the entry names that customer or supplier.
See [Bank statements](guide:banking/bank-statements#what-happens-in-your-books).

## Who can do this

Owners, admins, accountants and bookkeepers add, edit, archive and delete rules and apply them. Viewers can see the rules.

## Related

- [Bank statements](guide:banking/bank-statements)
- [Reconcile](guide:banking/reconcile)
- [Tracking](guide:settings/tracking)
