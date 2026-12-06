---
title: Recurring journals
summary: Set up a manual journal that posts itself every month, quarter or year, and pause, resume or change it.
---

Some journals are the same every month: rent accrued, a prepayment released, a standing accrual. A **recurring
journal** holds the lines once and posts them on a schedule, so you never forget one and never type it twice. Each time
it posts, it makes an ordinary manual journal that names the recurring journal it came from.

## Before you start

- You need to be an accountant, owner or admin (anyone who may post manual journals).
- Know the accounts and amounts. They follow the same rules as a [manual journal](guide:accounting/journal-entries).

## See your recurring journals

Go to **Accounting › Recurring journals**.

| Column | What it shows |
| --- | --- |
| **Name** | Click it to open the recurring journal. A **Paused** badge marks one that is not running; **Paused: needs attention** marks one that stopped itself |
| **Repeats** | **Every month**, **Every quarter** or **Every year** |
| **Next entry** | The date of the next posting |
| **Ends** | The last date it posts by, if it has one |
| **Posted** | How many entries it has posted |
| **Amount** | The total of each entry |

![The Recurring journals list with the demo company's monthly warehouse rent](shot:accounting-recurring-list)

The demo company has one: **Warehouse rent**, ETB 25,000.00 every month, debiting 6100 Rent expense and crediting
1100 Bank account.

## Set up a recurring journal

1. Click **New recurring journal**.
2. Give it a **Name**, such as "Office rent".
3. In **Memo on each entry**, write what each posting is for, such as "Office rent for the month".
4. In **Repeats**, choose **Every month**, **Every quarter** or **Every year**.
5. In **First entry on**, choose the date of the first posting.
6. In **Last entry by**, choose a date if it should stop, or leave it empty to run until you stop it.
7. Enter the lines: **Account**, **Debit** or **Credit**, and a **Description** if needed, as on a manual journal. The
   foot of the table must read **Balanced**.
8. Click **Set up recurring journal**.

> [!NOTE]
> A date late in a month stays late. An entry on the 31st posts on the last day of shorter months, and a month-end
> date stays at month-end (31 January, 28 February, 31 March).

## How and when it posts

- **Every hour**, Evenbooks posts each recurring journal that has come due, on its date, then moves **Next entry** on.
  Each posting is a journal of its own, with the next journal number.
- **Right away:** on the list, click **Post what is due** (the button shows how many are due) to post them now instead
  of waiting. The page also says what is due posts by itself within the hour.
- **Catching up:** if dates were missed, each run posts every date that has come due, up to 24 at once.
- **Ending:** after its **Last entry by** date, it stops.

Each entry posts **without approval**, as the person who last set it up, edited or resumed it (shown as **Posts as**).
For that reason, the total of a recurring journal must stay within the company's approval limit for manual journals.
If it is above the limit, setting it up is refused.

## What happens in your books

Each posting is an ordinary manual journal, dated the scheduled day, with the memo and lines of the template and the
next journal number. It shows in **Journal entries** with the source **Manual journal**, and on the recurring journal's
page under **Entries posted**.

## When a recurring journal pauses itself

If a posting cannot go through, the recurring journal pauses rather than trying again in vain, and keeps the reason.
This happens when, for example:

- an account on it was archived,
- the date falls in a closed period,
- its total is now above the approval limit,
- the person it posts as may no longer post journals.

The list shows **Paused: needs attention**, and its page shows "Paused because:" with the reason. Put the cause right,
then resume it.

## Pause, resume or change one

Open the recurring journal from the list. Its page shows the schedule (**Repeats**, **Next entry**, **Last entry by**,
**Amount**, **Posted**, **Posts as**) and the **Entries posted** so far, each by its journal number, linked to the entry.

![A recurring journal's page with its schedule, the entries it has posted and the edit form](shot:accounting-recurring-detail)

- **To pause it,** click **Pause**. Nothing posts until it is resumed.
- **To resume it,** choose **Resume from** (its next date, or a later one to skip the dates while it was paused) and
  click **Resume**. It then posts as you.
- **To change it,** edit the name, schedule or lines under **Edit** and click **Save changes**. It then posts as you,
  and runs again if it was paused.

> [!TIP]
> To correct an entry it already posted, reverse that entry from its journal page. Changing the recurring journal only
> changes the postings to come.

## Related

- [Journal entries](guide:accounting/journal-entries)
- [Close the books](guide:accounting/close-the-books)
- [Accounting settings](guide:settings/accounting-settings)
