---
title: Journal entries
summary: See every entry in your books, post a manual journal with its own number and currency or import its lines from a spreadsheet, edit it with its history kept, have large journals approved, reverse an entry and move lines to the right account.
---

Every transaction in Evenbooks becomes a journal entry: an invoice, a bill, a payment, a stock adjustment. The
**Journal entries** page lists them all. Most of your work posts entries for you, but some things have no document of
their own: an accrual at month end, a loan's interest, a correction. Those you post as a **manual journal**.

## Find an entry

1. Go to **Accounting › Journal entries**. Entries are listed newest first.
2. To narrow the list, click **Period** for the dates, or **Filter** for a **Transaction type** (such as **Manual
   journals**, **Invoices**, **Bills**, **Payments received**, **Reversals** or **Year-end close**), and click **Run
   report**. To find one entry, type in **Memo or journal no.** at the right and click **Find**.
3. Click the journal number, such as **JV-1809-001**, to open the entry.

| Column | What it shows |
| --- | --- |
| **Journal no.** | The entry's journal number (see below). Click it to open the entry |
| **Date** | The date it is dated in the books |
| **Memo** | What it is for. A **Reversed** badge marks an entry that has been reversed |
| **Transaction type** | What made it: a manual journal, an invoice, a bill, a payment, a deposit, a transfer, and so on. When a document, payment or deposit made it, click it to open that |
| **Posted by** | Who posted it |
| **Amount** | The total of its debits (which always equals its credits) |

**Transaction type** lists every kind of entry your books can hold, in groups. The same list is on the
[general ledger, the journal report and the transaction list](guide:reports/ledger-reports) and on the
[profit and loss](guide:reports/financial-statements#profit-and-loss).

| Group | Transaction types |
| --- | --- |
| **Sales** | Invoices, Credit notes, Cash sales, Delivery notes, Retention, Bad debts written off |
| **Purchases** | Bills, Supplier credits, Expenses, Goods received, Landed costs |
| **Payments** | All payments and refunds, Payments received, Payments made, Refunds, Payments applied later, Credits applied, Bounced cheques |
| **Banking** | Transfers, Deposits, Bank statement lines, Cash counts |
| **Inventory** | Stock adjustments, Stock counts, Stock issues |
| **Fixed assets and leases** | Depreciation, Asset disposals, Asset revaluations, Asset impairments, Leases, Lease payments |
| **Tax and currency** | Tax settlements, Currency revaluations, Exchange differences cleared |
| **Journals and period end** | Manual journals, Reversals, Opening balances, Audit adjustments, Year-end close |

**All payments and refunds** lists every payment entry. **Payments received**, **Payments made** and **Refunds** list
one kind each.

![The Journal entries list with its filters, the journals waiting for approval and the entries below](shot:accounting-journal-list)

### Journal numbers

Every entry shows a journal number, wherever it appears: in this list, on the entry's page, in the general ledger, the
Journal report, statements and downloads.

- A manual journal shows the number it was given, such as **JV-1809-001**.
- An entry made by a document shows the document's number: a bill's **BILL-09-2018-0001**, an invoice's, a credit
  note's, a supplier credit's, an expense's or a cash sale's.
- A bank deposit's entry shows **DEP-** and the deposit's number, such as **DEP-12**. A payment's entry shows the
  payment's reference, when it has one.
- Anything else (a transfer, a reversal, a year-end close, a depreciation run) shows **JE-** and a number, such as
  **JE-215**.

### Edited entries

An invoice, a bill, a bank deposit or a manual journal can be edited after it is posted, while its fiscal year is open.
An edit is not a reversal: the entry keeps its number, and the list shows it once, as it stands now, with the new
figures. Under **Filter**, tick **Show earlier versions of edited entries** to list the versions before each edit as well, marked
**Replaced**. They are always kept, so you can see exactly what changed. Only **Reverse** and **Void** show a reversal
in the list.

## Post a manual journal

You need to be an accountant, owner or admin.

1. Click **New journal entry**.
2. Enter the **Journal date**. It can be today or earlier, not later.
3. Check the **Journal no.** Every journal has one. It is filled in with the number after your last journal
   (JV-1809-001 is followed by JV-1809-002). Change it if you number journals your own way. If another journal already
   has the number you type, the field says so at once and offers the next free number: click **Use** to take it.
4. If your company works in more than one currency, choose the **Currency**. In another currency, check the
   **Exchange rate**: it starts as your company's rate for the date, or the official rate when you entered none, and
   you can type the rate you were given.
5. The form opens with eight lines. On each line you use, choose the **Account** and type the amount in **Debit** or
   **Credit** (one or the other, never both). When you choose an account on an empty line, the amount still needed to
   balance is filled in for you. The account's balance shows small under it, and in the account list each account
   has its balance on the right (for roles that may see the books).
6. Add a **Description** if the line needs its own words, and a **Name** (a customer or supplier) if it is about one.
7. If the line's amount carries tax, choose its rate under **Tax**. See [Tax on a journal line](#tax-on-a-journal-line).
8. If your company uses classes, projects or locations, choose them on the lines that need them. **Customize this
   form**, in the title row, takes off a column you do not use: see [Forms and numbering](guide:settings/forms-and-numbering#columns-on-the-bank-deposit-and-journal-entry).
9. Typing on the last line opens another. **Add lines** adds four more; **Clear all lines** starts the lines again.
   The ⧉ button copies a line below it, and × removes it.
10. In **Memo**, say what the entry is for, such as "November rent accrued". The memo is how it is found again, so it
   is required. It can run to several lines: the box grows as you type.
11. Check the foot of the table: it reads **Balanced** when debits equal credits (the tax included), or **Out by** and
   the difference.
12. Click **Save and close** to open the posted entry, or **Save and new** to post it and start the next one.
    A box **Things to check** above the buttons may say that a line is on a bank or cash account, or changes what a
    customer or supplier owes, which is usually done with a payment or a document instead (see
    [Things to check before saving](guide:help/the-assistant#things-to-check-before-saving)). You can still post.

![The New journal entry form with its date, memo, reverse-on date and two lines](shot:accounting-journal-new)

For example, to accrue Abyssinia Coffee's November warehouse rent of ETB 25,000.00 before the landlord's invoice
arrives, debit 6100 Rent expense and credit 2100 Accrued expenses.

### Tax on a journal line

The **Tax** column, after **Name**, lists your tax rates in effect on the journal's date (withholding is not among
them: it is recorded on payments). Choosing one makes the line's amount the amount **before tax**. The tax is worked out
at once, shown under the rate ("+ tax 150.00 on its own line"), and added to the totals at the foot of the table, so
the other side of the journal must carry it too.

When you save, Evenbooks adds the tax as a line of its own, right after yours:

| The line | Where its tax goes |
| --- | --- |
| On an income account, or a credit to any account that is not an expense or an asset (a sale) | VAT payable (output VAT); Turnover tax payable for a turnover tax rate |
| On an expense or asset account, or another debit (a purchase), by a company registered for VAT on the journal's date | VAT receivable (input VAT) |
| A purchase by a company not registered for VAT, or at a rate that is not VAT | The line's own account: the tax is part of the cost |

For example, a market stall's takings of ETB 1,150.00 with VAT at 15% included: debit 1100 Bank account 1,150.00 and
credit 4000 Sales 1,000.00 with **VAT15**. The journal posts three lines: the bank, sales of 1,000.00 and VAT payable of
150.00.

The tax is rounded to the cent. A rate of 0% (zero-rated or exempt) adds no line, but the line keeps its rate, so the
VAT return counts its amount. A tax code cannot go on a tax account itself, or on Accounts receivable or payable: put it
on the income or expense line.

The entry's page shows a **Tax** column with each line's code; the tax line reads "VAT15 tax". When you edit the
journal, the tax lines are left out of the form and worked out again from the lines they belong to.

On the VAT return, a journal with a tax code is listed with the invoices and bills, at its rate, as a **Journal**, and
opens from there. See [VAT](guide:tax/vat).

### Accruals that reverse themselves

An accrual is usually reversed at the start of the next month, when the real bill arrives. Fill in **Reverse on** with
that day, and the reversal is posted together with the journal, dated that day. It must be after the journal's date
and within a year of it.

Or keep the accrual and enter the bill on the accrual account when it comes: see
[Clear an accrual with a bill](guide:purchases/bills#clear-an-accrual-with-a-bill).

### Accounts you cannot use

Accounts kept by their documents are not offered: inventory, goods received not invoiced, undeposited funds, retained
earnings, and the sub-accounts under Accounts receivable and Accounts payable. Correct them with a credit note, a stock
adjustment or a deposit instead. An account kept in another currency is offered only on a journal in that currency.

Accounts receivable and Accounts payable themselves are offered, with a customer or supplier on the line: see
[Entries on Accounts payable or receivable](#entries-on-accounts-payable-or-receivable).

If the account you need is missing, choose **+ Add new** at the top of the account list. The new account is added to
your chart (as a sub-account, if you choose one) and put on the line.

> [!NOTE]
> Nothing can be posted on or before the date the books are closed through.

## Import lines from a spreadsheet

A journal with many lines, such as a month's payroll or a cost allocation worked out in Excel, can be brought into the
form instead of typed line by line.

1. Click **New journal entry**.
2. Click **Import lines** in the title bar, beside **Close**.
3. Choose the file under **Excel or CSV file**: an Excel workbook (its first sheet is read) or a CSV file. Or select
   the rows in your spreadsheet, heading row included, copy them, and paste them into the box below it.
4. If the form already has lines, choose whether the imported lines **replace** them or come **after** them.
5. Click **Import lines**.

The lines go on the form. Nothing is posted yet. A note above the lines says how many came in and lists anything left
to finish, with its line on the form and its row in the file, for example: Line 3 (row 4 of the file): no account
"6950" in the chart: choose it, or add it with + Add new. What could not be placed is left blank on its line. Finish
those, check the lines and the total at the foot, fill in the **Memo**, and save as usual.

The first row of the file names the columns. Only **Account** and **Debit** or **Credit** are needed:

| Column | What to enter |
| --- | --- |
| **Account** | The account's code or its name, or both, such as `6200 Utilities` |
| **Debit**, **Credit** | The amount, on one of them. An amount below zero, such as -300 or (300), goes on the other side |
| **Description** | The line's own words |
| **Name** | A customer or supplier. Needed on a line on Accounts receivable or payable |
| **Tax code** | The rate's code, such as `VAT15`, in effect on the journal's date. The amount is then before tax |
| **Class**, **Location**, **Project** | By name or code. A column turned off for the journal entry form is not read |
| **Due date** | On a line on Accounts receivable or payable: the day it falls due. Empty: aged from the journal's date |
| **Journal date**, **Journal number**, **Memo** | Fill in the journal's own fields. A memo you already typed is kept |
| **Currency**, **Exchange rate** | The journal's currency (one your company uses) and its rate |

Rows without an amount, such as a title or a blank row, are skipped, and so is anything above the heading row. A column
not in the table is left out and named in the note. For a file to start from, click **Download Excel template** or
**Download CSV template** in the pop-up. A file made for the Journals import works too, when it holds one journal.

One file brings in one journal, up to 500 lines. A file with several journal numbers (or, without numbers, several
dates) is refused here: bring it in with **Import journals** at the top of **Journal entries**, which posts every journal
in the file at once. See [Journals](guide:moving-your-books/import-balances-and-open-items#journals).

## Entries on Accounts payable or receivable

Invoices, bills and payments are the usual way to change what a customer owes you or what you owe a supplier. Now and
then a journal is the right tool: a balance agreed with a supplier, an amount moved from one customer's account to
another's, a correction your accountant asks for. A journal line can be on **Accounts receivable** or **Accounts
payable** when it says whose account it belongs to.

1. On the line, choose **Accounts receivable** or **Accounts payable** as the **Account**.
2. Choose the **Name**. It is required here, and the list shows only customers on Accounts receivable and only
   suppliers on Accounts payable.
3. Type the amount in **Debit** or **Credit**.
4. If the amount falls due on a certain day, enter the **Due date** that appears under the line. Leave it blank to age
   the amount from the journal's date.
5. Read the note under the line: it says what the line does to the balance.

| Line | What it does |
|---|---|
| Debit on Accounts receivable | Raises what the customer owes you |
| Credit on Accounts receivable | Lowers what the customer owes you |
| Credit on Accounts payable | Raises what you owe the supplier |
| Debit on Accounts payable | Lowers what you owe the supplier |

Each such line becomes an **open item** on that customer's or supplier's account. It is **not applied to an invoice or
a bill by itself**: the invoices and bills stay open as they were. For example, a journal that debits Accounts payable
for Sidama Growers by ETB 1,000,000.00 lowers what you owe them by that amount, and their bills still show as unpaid
until the amount is applied to them (see [Use a credit](guide:accounting/journal-entries#use-a-credit)).

Where the open item shows:

- On the journal's page, under the name on the line: **Open item: 1,000,000.00 not applied**, or **Open item: closed**
  once the journal is reversed.
- In the ageing reports: an item that raises the balance is aged by its due date with the invoices or bills, as type
  **Journal** with its journal number; one that lowers it is listed under **Not applied**.
- On the customer's or supplier's statement, with the journal number. Click the number to open the journal.
- On the customer's or supplier's page and in their lists, in **Not applied** (a credit) or in what is owed.

On a journal in another currency the open item is in that currency, and it is revalued at month end with the other
foreign balances.

> [!NOTE]
> To record a bill payment or money from a customer in the usual way, use **Pay bills** or **Receive payment**: they
> settle the bills and invoices as they go. A journal on these accounts settles nothing by itself.

Reversing the journal closes its open items, and editing it replaces them (a line that stays on the same account for
the same name keeps its due date). An open item that has been applied to an invoice, a bill or a payment must be
un-applied first; the message says so.

A recurring journal cannot post to Accounts receivable or Accounts payable: enter such a journal by hand, or import
its lines (see [Import lines from a spreadsheet](#import-lines-from-a-spreadsheet)).

## Use a credit

An open item that lowers the balance (a debit on Accounts payable, a credit on Accounts receivable) is a **credit**:
apply it to what that supplier is owed or that customer owes.

1. Open the journal. Under its lines, the open item shows what of it is not applied, with an **Apply** button.
2. Click **Apply**. **Pay bills** (or **Receive a payment**) opens for that supplier or customer, with the journal
   listed under **Credits available**.
3. Click **Apply** beside it, check the amounts and the **Date applied**, and click **Apply credit**.

It can settle bills or invoices, and amounts owed by another journal. The full steps are in
[Pay suppliers](guide:purchases/pay-suppliers#use-a-credit) and
[Payments received](guide:sales/payments-received#use-a-credit).

An open item that raises the balance (a credit on Accounts payable, a debit on Accounts receivable) is **owed**. It is
listed with the bills in **Pay bills** and with the invoices in **Receive a payment**, to be paid like one, and credits
can be applied to it. Its button on the journal's page is **Pay it** or **Receive payment**.

Applying posts no entry: the journal already moved the balance. In a foreign currency the difference between the two
rates is posted as an exchange gain or loss on the date applied.

## Undo an application

Under each open item, the journal's page lists what it is **Applied** to, or what is applied to it: the other record,
the date and the amount. Click **Un-apply** beside one, check **Date un-applied** and click **Un-apply**. Both sides are
open again for that amount, and nothing else changes.

While any part of an open item is applied, the journal cannot be reversed or edited. Un-apply it first; then reverse or
edit the journal as usual.

Applying and un-applying is done by whoever records payments on that side: Owner, Admin and Accountant for suppliers;
also Bookkeeper and Sales for customers. A journal's credit against an amount owed by another journal also needs a role
that writes journals.

## A payment recorded by journal entry

A supplier was paid, and the payment was written as a journal entry instead of in **Pay bills**. The bill still shows
as unpaid. Here is how the payment reaches the bill. The example is ETB 1,000,000.00 paid to Global CARS dealers.

**If the journal put the amount in a sub-account** under Accounts payable (such as 20001 Global CARS dealers):

1. Go to **Accounting › Chart of accounts**. The sub-account is listed under **Needs attention**.
2. Click **Move to Accounts payable**, choose the supplier and click **Move to Accounts payable** again. See
   [Move a balance to Accounts payable or receivable](guide:accounting/chart-of-accounts#move-a-balance-to-accounts-payable-or-receivable).

**If the journal is not posted yet**, post it on **Accounts payable** itself and choose the supplier in **Name** on
that line (see [Entries on Accounts payable or receivable](#entries-on-accounts-payable-or-receivable)).

Either way, the supplier's page now shows **We owe 1,000,000.00 · Not applied 1,000,000.00** under a balance of 0.00:
the bill is still open and the payment is waiting.

3. Click **Use credits** on the supplier's page, or **Apply it to a bill** after the move. **Pay bills** opens for the
   supplier, with the journal under **Credits available**.
4. Click **Apply** beside it, tick the bill, check the **Date applied** and click **Apply credit**.

The bill is now paid, and **Not applied** is back to zero. No second payment is recorded and the bank is not touched
again: the journal already took the money out. For a customer the steps are the same with **Move to Accounts
receivable**, **Receive a payment** and the invoice.

> [!NOTE]
> While the journal's amount is applied to a bill, the bill cannot be voided or edited: the message names the journal,
> such as "BILL-0042 has 1,000,000.00 applied from journal JV-1809-001: un-apply it first."
> [Un-apply it](#undo-an-application), then void or edit the bill.

## Save a draft

If the entry is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Journal entries**, with how many there are. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may post journals.
A line with no account or amount is not kept in a draft. A draft above the approval limit goes for approval when
it is posted, as it would from the form.

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## A journal in another currency

Choose the **Currency** and check the **Exchange rate**, then type every amount in that currency. The journal must
balance in it. Each line is also booked in your company's currency at the rate, rounded to the cent. If rounding leaves
a cent over, it goes on the largest line of the lighter side, so the books balance too. The entry's page shows both
amounts.

## What happens in your books

The entry posts exactly the debits and credits you typed, on its date. It appears in the general ledger, the trial
balance and the financial statements at once. Its lines carry the class, project or location you chose, so reports by
those include it.

## Journals that need approval

Your company can set an approval limit for manual journals under **Settings › Accounting**, in **Manual journals
above**. A journal above that amount is not posted when you click **Save and close**. Instead it waits for someone else to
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

The entry's page is titled by its journal number: **Journal JV-1809-001** for a manual journal, or **Bill
BILL-09-2018-0001 · journal** for an entry a document made. It shows its **Date**, its **Journal no.**, its **Source** (a
link to the invoice, bill, payment or deposit that made it), who it was
**Posted by**, and every line with its account, description, customer or supplier, dimensions, debit and credit. For an
entry in another currency, it shows the exchange rate and the foreign amounts too.

The bar at the top has **Edit** and the menus **Print** and **More** (**Reverse**). Beside the entry, a panel shows its
total, with the tabs **Activity**, **Files** (a board minute, a loan schedule: click **Choose files**) and, if your
company uses them, **Tags** (see [tags](guide:accounting/tags)).

![A journal entry's page with its lines, and the panel beside it](shot:accounting-journal-entry)

## Edit a journal

You can correct a posted manual journal: an amount, an account, the date, the memo, its number or its currency. You need
to be an accountant, owner or admin.

1. Open the entry and click **Edit** in the bar at the top.
2. Change what was wrong. The lines open as they were posted, in the journal's own currency.
3. In **What changed and why**, give the reason, such as "the landlord billed 450, not 400". It is required.
4. Click **Save and close**.

The journal keeps its number (unless you changed it) and shows the new figures. An edit is not a reversal: the journal
list, the general ledger, the statements and every other report show the journal once, as it stands. Nothing is
deleted: the version before stays in its **Activity**. The entry's page then shows **Edited · version 2**.

The **Activity** tab beside the entry lists every edit: who made it, when (to the second), the reason, each field that
changed (date, memo, journal number, currency, rate) and each line removed or added. Click **Show version 1 as it was** to
see the earlier journal in full. On the journal list, **Show earlier versions of edited entries** lists the versions
before as well; opening one shows **Replaced by an edit**, cannot be changed, and links to the journal as it stands.

Some journals cannot be edited:

- one made by a document or payment: correct that document instead;
- one already reversed;
- one whose edit is waiting for approval.

An edit whose new total is above your approval limit waits for approval like a new journal. The person who approves
it makes the edit.

### When Evenbooks asks before an edit or a reversal

Some journals touch what is already agreed with the bank or sit in closed books. Clicking **Edit** then opens a box
that says what the change touches and what happens if you go ahead. Click **Cancel** to leave everything as it is, or
**Yes, edit it** to go on.

| The journal | What the box says | If you go ahead |
| --- | --- | --- |
| Has a line in a completed bank reconciliation, or on a bank account reconciled through its date | **This transaction is reconciled**, with the account and the date | The reconciliation stays. It is marked as changed only if the amount, the account or the date on the bank side changes. See [Reconcile](guide:banking/reconcile). |
| Is matched to a bank statement line | **This transaction is matched to a bank statement** | The line stays matched if the bank side is unchanged. Otherwise it goes back to be reviewed. |
| Is dated in closed books | **This period is closed**, with the date | Only an owner or admin can go ahead; everyone else sees **Ask an owner or admin**. The books are opened for the edit and closed again, and both steps are recorded. |

If something changed since you opened the journal, the same box opens when you click **Save and close**, and **Cancel**
keeps what you typed. When the edit waits for approval, you confirm before the request is made, and the person who
approves it confirms again on **Approve and post**.

## Reverse an entry

A manual journal can also be cancelled by reversing it: a mirror entry swaps every debit and credit, so the two cancel
out. Use it for a journal that should not count any more. To correct an amount, an account or the date, use **Edit**
instead: it keeps the journal's number and shows no reversal.

1. Open the entry and click **More**, then **Reverse**.
2. In the pop-up **Reverse this entry**, choose **Reverse on**: the entry's own date or later, up to today.
3. In **Why**, give the reason. It goes in the audit log.
4. Click **Reverse entry**. If the journal is reconciled or matched to a bank statement line, a box asks first: click
   **Yes, reverse it** to go on, or **Cancel**. The reconciliation is then marked as changed, and the statement line
   goes back to be reviewed.

The original is kept and marked **Reversed**; each entry links to the other, and both show in the lists and reports. An entry made by an invoice, bill or
payment cannot be reversed here: correct it on that document (void, reverse or credit it), so the document and the
books agree.

## Move lines to the right account

When several lines were posted to the wrong account, you can move them in one go. You need to be an accountant, owner
or admin.

1. Go to **Accounting › Reclassify lines**. You can also click **Reclassify lines** at the top of **Journal entries**,
   or beside an account in the general ledger, which opens it on that account and period.
2. Click **Lines of** and choose the account the lines are on now, click **Period** to set the dates, and click **Run
   report**.
3. Tick the lines to move.
4. Choose **Move them to**, the **Date of the journal** and, if you like, a **Memo**.
5. Click **Move the ticked lines**.

The lines stay where they were posted. One manual journal takes each off the old account and puts it on the new one,
keeping its description and dimensions, with the journal number of the entry it came from in front. The journal gets
the next journal number. Like any manual journal, it may wait for approval.

## Related

- [Recurring journals](guide:accounting/recurring-journals)
- [Import journals](guide:moving-your-books/import-balances-and-open-items#journals)
- [Review queue](guide:accounting/review-queue)
- [Chart of accounts](guide:accounting/chart-of-accounts)
- [Ledger reports](guide:reports/ledger-reports)
