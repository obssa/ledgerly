---
title: Review queue
summary: See the entries worth a second look, why each is there, and mark them reviewed with a note.
---

The **review queue** points out entries that are unusual: a manual journal that moves cash, a large round amount, an
entry posted long after its date or late at night. It does not block anything, and an entry in the queue may be
perfectly right. It simply gives an accountant or owner a short list to look over, and a record that someone did.

## Open the queue

Go to **Accounting › Review queue**. It shows the last 90 days by default. Change the dates to look at another period,
up to two years at a time.

At the top, the card lists the six reasons an entry can be here, each with the number of entries it flags in the
period.

![The Review queue with the reasons at the top and the flagged entries below](shot:accounting-review-queue)

## Why entries are here

| Reason | What it means |
| --- | --- |
| **Cash moved by a journal** | A manual journal moves money on a bank, wallet or cash account. Payments and transfers normally do that, so it is worth checking why a journal did |
| **Large round amount** | A manual journal of a large round amount: a multiple of 1,000, at least 10,000 |
| **Unusually large** | A manual journal five times the company's average manual journal over the past year |
| **Posted late** | Posted more than 30 days after its date. Opening balances, closes, audit adjustments, revaluations and reversals are dated back by design and are not flagged |
| **Posted at night** | Posted by someone between 22:00 and 05:00, company time. Recurring journals post on a schedule and are not flagged |
| **Opening equity** | Posts to opening balance equity after the conversion date |

In the demo company, the warehouse rent journal is flagged twice: it moves money out of the bank account by a journal,
and ETB 25,000.00 is a large round amount.

## The list of entries

| Column | What it shows |
| --- | --- |
| **Journal no.** | The entry's journal number. Click it to open the entry |
| **Date** | The date it is dated in the books |
| **Memo** | What it is for (or its source). **Reversed** marks a reversed entry |
| **Why** | Each reason it is flagged |
| **Posted** | Who posted it, and when |
| **Amount** | The entry's total |
| **Review** | The note box and **Reviewed** button, or who reviewed it |

## Review an entry

You need to be an accountant, approver, owner or admin. Others can see the queue but not mark entries reviewed.

1. Click the journal number to open the entry, and check it: the lines, the source document, any attachments.
2. Back on the queue, type a note in **Note** if it helps, such as "Cash withdrawn for the coffee
   ceremony, receipt attached".
3. Click **Reviewed**.

The entry leaves the queue. Its review is kept with who reviewed it, the note, and the reasons it was flagged, and it is
recorded in the audit log. An entry is reviewed once.

To see entries already reviewed, click **View**, tick **Show reviewed entries too** and click **Show**. The **Review** column then shows **By** and the
reviewer's name, with the note under it.

> [!TIP]
> If an entry turns out to be wrong, correct it first (reverse a manual journal, or correct the document behind it),
> then mark it reviewed with a note saying what you did.

## What happens in your books

Nothing. Reviewing posts no entry and changes no amount; it only records that someone looked.

## Make it part of your month end

Work through the queue before you close a period. Together with the checklist on **Close the books**, it is a quick
way to catch a mistake while it is still easy to correct.

## Related

- [Journal entries](guide:accounting/journal-entries)
- [Close the books](guide:accounting/close-the-books)
- [Audit log](guide:settings/audit-log)
