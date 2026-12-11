---
title: Ledger reports
summary: The trial balance, general ledger, journal report and transaction list, and the Changes report of who edited what.
---

The ledger reports show your books at the level of accounts and entries. Your accountant uses them to check the books
before a month or year end; you can use them to find any transaction and see exactly where it posted.

## A number opens the transaction

On every report and list, click a number in the **No.** column to open the transaction it came from: the invoice, bill,
credit note, expense, payment, refund or deposit. A line with no page of its own, such as a manual journal or a
transfer, opens its journal entry. The same holds on customer and supplier statements, the bank register and a
reconciliation.

## An amount opens the lines behind it

On a report, click an amount to see what it is made of. The page that opens covers the same period and the same
filters, and ends in the amount you clicked. Click **‹ Back to …** at the top to return to the report as you left it.

| On | An amount opens |
| --- | --- |
| Profit and loss, balance sheet, trial balance, changes in equity, cash flow, budget vs actuals, profit by tag, by location, class or project, the custom report, a project | The general ledger for that account (or accounts) and period. |
| AR and AP ageing summary | The ageing detail for that customer or supplier, and for that ageing period. |
| Sales and purchases analysis | The documents behind the row, listed under the report. |
| VAT and turnover tax worksheet, **By rate** | The documents at that rate, each with its amount at the rate. |
| Inventory valuation, stock ageing, stock movement (opening value) | The bin card of the item in its warehouse. |
| Payables and receivables check | The general ledger for the account and the customer or supplier. |
| A line of a ledger, journal, statement, list or bank register | The transaction itself. |

In the general ledger, the filters that the report set are shown as chips above the list, for example
**Without year-end closing entries** or **Name: Selam Trading**. Click the **×** on a chip to take that filter away.
The **Change in the period** row under each account is the figure a profit and loss amount opens; the balance at the
end is the figure a balance sheet or trial balance amount opens. The ledger shows it as a debit or a credit, so
income, liabilities and equity appear as credits.

A few figures stay plain because no one list of lines adds up to them: totals and subtotals that only add up the rows
above, the cash basis profit and loss, percentages and budget figures, average costs, the cash forecast, and worked-out
lines such as net profit on the cash flow statement.

## Trial balance

Every account with its debit or credit balance at a date. The debits and credits must be equal.

1. Go to **Reports › Trial balance**.
2. In **As of**, keep **Today** or choose a date such as **End of last month**.
3. In **Rows**, keep **All accounts** to list every account, those at nil too, or choose **Accounts with activity**
   (anything posted up to the date) or **Accounts with a balance**.
4. Click **Run report**.

![The trial balance at today's date, marked Balanced](shot:reports-trial-balance)

Each account shows its **Code**, **Account**, **Debit** and **Credit**. Beside the title, **Balanced** in green
confirms that the totals agree; **Out of balance** in red should be looked into.

A sub-account is listed under its parent, indented, and the parent's sub-accounts end with a **Total** line: the parent
and everything under it, as one debit or credit. The grand total counts each account once.

- Click the arrow beside a parent to fold it into one line of its total, and again to open it. **Collapse all** and
  **Expand all** fold or open every parent. The report prints and downloads as you see it.
- Click any amount to see the transactions behind it: the general ledger opens on that account, from the start of the
  fiscal year to the date. A total, or a folded parent, opens the parent with its sub-accounts.
- In **Account codes**, choose **Hide** to list the accounts by name alone.
- Tick **Show foreign currency** to add each foreign-currency account's **Currency** and **Foreign balance**.
- Use **Compare with** to set the debits and credits of up to three other dates side by side.

> [!TIP]
> At each month end, check three balances in the trial balance against their own reports: Accounts receivable against
> the [AR ageing](guide:reports/receivables-and-payables), Accounts payable against the AP ageing, and Inventory
> against the [inventory valuation](guide:reports/sales-purchases-and-stock).

## General ledger

Every line posted to each account in a period, with the running balance.

1. Go to **Reports › General ledger**.
2. Choose the **Report period**.
3. In **Account**, keep **Every account** or choose one account. Tick **With its sub-accounts** to add the accounts
   under it, each with its own lines.
4. If your company uses them, narrow it by **Location**, **Class** or **Project**.
5. Click **Run report**.

![The general ledger, each account with its opening balance, its lines and the running balance](shot:reports-general-ledger)

Each account opens with its balance at the start of the period, then one row per line: **Date**, **Transaction type**,
**No.**, **Name**, **Memo/Description**, **Split** (the other account of the entry), **Debit**, **Credit** and
**Balance**. Click the account's name to open it in the chart of accounts.

An invoice, bill, deposit or journal that was edited shows once, under its number, with the figures as they stand: an
edit adds no reversal line here or in any other report. The version before each edit is in the transaction's
**History**. A line marked as a reversal is there only because someone clicked **Reverse** or **Void**.

Open **Customize: columns** to add columns such as **Journal no.** (the entry's journal number: a manual journal's own,
the document's number, or JE- and a number), **Due date**, **Location**, **Class**, **Project**,
**Created by**, **Posted by** or **Last modified by**, and to change their order.

A long period with every account may show only its first lines; Evenbooks says so. Choose a shorter period or one
account.

> [!NOTE]
> Lines posted to the wrong account? **Reclassify lines**, next to each account's name, moves them to another account
> with a correcting entry. It is also under **Accounting › Reclassify lines**. See
> [Journal entries](guide:accounting/journal-entries#move-lines-to-the-right-account).

## Journal report

Every journal entry of a period with all its lines: the books as a list of debits and credits.

1. Open **All reports** and click **Journal report** (under Ledger and trial balance).
2. Choose the **Report period**.
3. In **Entries**, keep **Every kind of entry** or choose one kind: **Manual journals**, **Invoices**, **Credit notes**,
   **Bills**, **Expenses**, **Payments**, **Transfers**, **Deposits**, **Stock adjustments**, **Reversals**,
   **Opening balances**, **Year-end close** or **Audit adjustments**.
4. Click **Run report**.

Each entry shows its lines with **Date**, **Transaction type**, **No.**, **Name**, **Memo/Description**, **Account**,
**Debit** and **Credit**. Up to 5,000 lines are shown; for more, choose a shorter period or one kind of entry.
**Reversals** lists the entries made by **Reverse** and **Void**. An edited entry is listed once, as it stands; to see
the versions before, tick **Show earlier versions of edited entries** on **Accounting › Journal entries**.

## Transaction list by date

Every transaction of a period, in date order, one row each.

1. Open **All reports** and click **Transaction list by date** (under Transactions).
2. It opens on **This month**. Choose the **Report period** and click **Run report**.

The columns are **Date**, **Transaction type**, **No.**, **Name**, **Memo**, **Account**, **Amount** and **Posted by**.
Click a number to open the document or entry. Open **Customize: columns, sort and grouping** to add columns (such as
**TIN**, **Tax**, **Location** or **Last modified by**), sort, or group by **Transaction type** or **Month**. See
[Customize, sort and group the lists](guide:reports/receivables-and-payables#customize-sort-and-group-the-lists).

## Changes: who changed what

Every edit, void and credit of an invoice, bill, cash sale or expense: who made it, when, why, and exactly what changed.

1. Go to **Reports › Changes**.
2. It opens on **All dates**. Choose a **Report period** if you want.
3. In **Changed by**, keep **Anyone** or choose a person.
4. Click **Run report**.

![The Changes report, each edit with who made it, the reason and each field from old to new](shot:reports-changes)

Each row shows:

| Column | What it shows |
| --- | --- |
| **When** | The date and time, to the second. |
| **Document** | Its kind and number, linked to the document. |
| **What happened** | For example **Edited**, **Approved and posted**, **Credit note created** or a void. |
| **By** | The person; "Evenbooks" for something the system did. |
| **What changed** | Each field from its old value (struck through) to the new one, and lines removed or added. |
| **Reason** | The reason the person gave. |

The newest changes come first. Click **Earlier changes** at the foot to see older ones.

The Changes report reads the audit log, which nobody can change or delete. It is shown to owners, admins and
accountants; others see "Shown to owners, admins and accountants."

## Export and save

The trial balance, general ledger, journal report and transaction list each have **Download CSV**, **Download Excel**
and **Print or save as PDF**. The trial balance, general ledger and transaction list can also be saved (a saved general
ledger is for one account). The Changes report has no export; for a full export of the history, use the
[audit log](guide:settings/audit-log).

## Related

- [Run a report](guide:reports/running-reports)
- [Journal entries](guide:accounting/journal-entries)
- [Chart of accounts](guide:accounting/chart-of-accounts)
- [Audit log](guide:settings/audit-log)
