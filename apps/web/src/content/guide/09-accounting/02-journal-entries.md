---
title: Journal entries
summary: See every entry in your books, post a manual journal, have large journals approved, reverse an entry and move lines to the right account.
---

Every transaction in Evenbooks becomes a journal entry: an invoice, a bill, a payment, a stock adjustment. The
**Journal entries** page lists them all. Most of your work posts entries for you, but some things have no document of
their own: an accrual at month end, a loan's interest, a correction. Those you post as a **manual journal**.

## Find an entry

1. Go to **Accounting › Journal entries**. Entries are listed newest first.
2. To narrow the list, set the dates, choose a **Source** (such as **Manual journals**, **Invoices**, **Bills**,
   **Payments**, **Reversals**, **Opening balances** or **Year-end close**) or type in **Memo contains**, and apply the
   filter.
3. Click the entry number, such as **#42**, to open it.

| Column | What it shows |
| --- | --- |
| **Entry** | The entry's number. Entries are numbered in the order they are posted |
| **Date** | The date it is dated in the books |
| **Memo** | What it is for. A **Reversed** badge marks an entry that has been reversed |
| **Source** | What made it: manual, invoice, bill, payment, transfer, and so on |
| **Posted by** | Who posted it |
| **Amount** | The total of its debits (which always equals its credits) |

![The Journal entries list with its filters, the journals waiting for approval and the entries below](shot:accounting-journal-list)

### Edited documents

An invoice or bill can be edited after it is posted, while its fiscal year is open. When it is, its entry is replaced,
and the list shows the entry as it stands now. Tick **Show earlier entries of edited documents** to list the entries
each edit replaced as well. They are always kept, so you can see exactly what changed.

## Post a manual journal

You need to be an accountant, owner or admin.

1. Click **New journal entry**.
2. Enter the **Date**. It can be today or earlier, not later.
3. In **Memo**, say what the entry is for, such as "November rent accrued". The memo is how it is found again, so it
   is required.
4. On each line, choose the **Account** and type the amount in **Debit** or **Credit** (one or the other, never both).
   Add a **Description** if the line needs its own words.
5. If your company uses classes, projects or locations, choose them on the lines that need them.
6. Click **Add a line** for more lines. Each entry needs at least two.
7. Check the foot of the table: it reads **Balanced** when debits equal credits, or **Out by** and the difference.
8. Click **Post entry**.

![The New journal entry form with its date, memo, reverse-on date and two lines](shot:accounting-journal-new)

For example, to accrue Abyssinia Coffee's November warehouse rent of ETB 25,000.00 before the landlord's invoice
arrives, debit 6100 Rent expense and credit 2100 Accrued expenses.

### Accruals that reverse themselves

An accrual is usually reversed at the start of the next month, when the real bill arrives. Fill in **Reverse on** with
that day, and the reversal is posted together with the journal, dated that day. It must be after the journal's date
and within a year of it.

### Accounts you cannot use

Accounts kept by their documents are not offered: the receivable, the payable, inventory, goods received not invoiced,
undeposited funds and retained earnings. Correct them with a credit note, a stock adjustment or a deposit instead.
Bank and wallet accounts kept in another currency are not offered either: move money in them with a transfer.

> [!WARNING]
> A posted journal is never edited. To correct one, reverse it and post it again. Nothing can be posted on or before
> the date the books are closed through.

## What happens in your books

The entry posts exactly the debits and credits you typed, on its date. It appears in the general ledger, the trial
balance and the financial statements at once. Its lines carry the class, project or location you chose, so reports by
those include it.

## Journals that need approval

Your company can set an approval limit for manual journals under **Settings › Accounting**, in **Manual journals
above**. A journal above that amount is not posted when you click **Post entry**. Instead it waits for someone else to
approve it, and you see its request page.

Journals waiting appear at the top of **Journal entries**, under **Waiting for approval**, with their **Date**,
**Memo**, who **Asked by** and **Amount**. In the demo company, a year's audit fee of ETB 650,000.00 is waiting there,
because its limit is ETB 500,000.00.

To decide one (an accountant, approver, owner or admin, and never the person who asked):

1. Click its memo under **Waiting for approval**.
2. Check the date, amount and lines.
3. Click **Approve and post**. It is checked again and posted as asked, with you as the person who posted it.
4. Or type **Why reject it** and click **Reject**. The person who asked sees your note.

The person who asked can click **Withdraw my request** while it waits.

![A manual journal waiting for approval, with its lines and the approve and reject buttons](shot:accounting-journal-request)

## Open an entry

The entry's page shows its **Date**, its **Source** (a link to the invoice, bill or payment that made it), who it was
**Posted by**, and every line with its account, description, customer or supplier, dimensions, debit and credit. For an
entry in another currency, it shows the exchange rate and the foreign amounts too.

Below the lines you can attach files (a board minute, a loan schedule) and, if your company uses them, put
[tags](guide:accounting/tags) on it.

![A journal entry's page with its lines, attachments and history](shot:accounting-journal-entry)

## Reverse an entry

A manual journal is corrected by reversing it: a mirror entry swaps every debit and credit, so the two cancel out.

1. Open the entry.
2. Under **Reverse this entry**, choose **Reverse on**: the entry's own date or later, up to today.
3. In **Why**, give the reason. It goes in the audit log.
4. Click **Reverse entry**.

The original is kept and marked **Reversed**; each entry links to the other. An entry made by an invoice, bill or
payment cannot be reversed here: correct it on that document (void, reverse or credit it), so the document and the
books agree.

## Move lines to the right account

When several lines were posted to the wrong account, you can move them in one go. You need to be an accountant, owner
or admin.

1. Go to **Accounting › Reclassify lines**. You can also click **Reclassify lines** at the top of **Journal entries**,
   or beside an account in the general ledger, which opens it on that account and period.
2. In **Lines of**, choose the account the lines are on now, set the dates, and click **Run report**.
3. Tick the lines to move.
4. Choose **Move them to**, the **Date of the journal** and, if you like, a **Memo**.
5. Click **Move the ticked lines**.

The lines stay where they were posted. One manual journal takes each off the old account and puts it on the new one,
keeping its description and dimensions. Like any manual journal, it may wait for approval.

## Related

- [Recurring journals](guide:accounting/recurring-journals)
- [Review queue](guide:accounting/review-queue)
- [Chart of accounts](guide:accounting/chart-of-accounts)
- [Ledger reports](guide:reports/ledger-reports)
