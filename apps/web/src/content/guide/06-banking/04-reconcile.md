---
title: Reconcile
summary: Agree a bank, wallet or cash account with its statement, tick what cleared, and lock the period once the difference is zero.
---

**Reconciling** proves that your books and your bank agree. You take the statement's last date and closing balance,
tick each entry in your books that appears on the statement, and when the ticked entries bring you from the opening
balance to the statement's closing balance, the difference is zero and you finish. What is left unticked is in your
books but not yet at the bank: a cheque the supplier has not cashed, a deposit made on the last day.

Reconcile every bank account, mobile money wallet and cash account, usually once a month, when the statement comes.

## Before you start

- Record everything you know about for the period: payments received and made, expenses, transfers.
- [Import the statement](guide:banking/bank-statements#import-a-statement) and review its lines. Every entry you
  match to a statement line is ticked for you when you start, so most of the work is already done.
- Have the statement's last date and its ending balance.

## Start a reconciliation

1. Go to **Banking › Bank and cash** and open the account. Or go to **Banking › Reconciliations**, click **Start a
   reconciliation** and choose the account: that opens the same page.
2. Click the **Reconcile** tab. It says whether the account is **Reconciled through** a date or **Not reconciled yet**.
3. Under **Reconcile a statement**, set **Statement ends on**: the statement's last date.
4. Type the **Ending balance on the statement**, exactly as printed.
5. Click **Start reconciling**.

The reconciliation starts from where the last one ended (zero for the first one). The workspace opens.

![The Reconcile tab, with the form to start and the history of reconciliations](shot:banking-reconcile)

> [!NOTE]
> Only one reconciliation per account can be in progress. If one is, the tab says "A reconciliation is in progress"
> with **Carry on with it**. The statement date must be after the last completed reconciliation, and not in the future.

## Tick what cleared

The workspace lists every entry on the account dated up to the statement date that no earlier reconciliation has
cleared: **Date**, **Type**, **No.**, **What**, **Who** and **Amount** (money in in green). An entry matched to a
statement line is marked "on the statement" and is already ticked.

1. Go down the statement and tick each entry that appears on it. The box in the header ticks every entry.
2. Watch the totals at the top: **Opening**, **Ticked in**, **Ticked out**, **Ticked balance** and **Difference**.
3. When the **Difference** is 0.00 (it turns green), click **Finish reconciliation**.

To stop and come back later, click **Save for later**. You can also correct **Statement ends on** and the **Ending
balance** in the workspace if you typed them wrong.

![The workspace: two of a wallet's three entries ticked, the totals at the top and the difference at 0.00](shot:banking-reconcile-workspace)

> [!TIP]
> Want each step with pictures, for the bank, wallets, cash, customers, suppliers, stock and VAT?
> [Download the reconciliation guide (PDF)](https://app.evenbooks.net/guide/evenbooks-reconciliation-guide.pdf).

### When the difference is not zero

- **Check the ending balance** against the statement, digit by digit.
- **An entry on the statement but not in the list**: it is missing from your books. Record it (or categorise its
  statement line), then tick it.
- **An entry ticked that is not on the statement**: untick it. It stays outstanding for next month.
- **The same amount twice**: a payment may have been recorded twice. Check the register.
- **A different amount**: the payment in your books does not match the bank. Correct the payment or bill.

If you started with the wrong statement, use **Discard this reconciliation** at the foot of the workspace: say **Why
discard it** and click **Discard**. Nothing in your books changes.

## The reconciliation report

When you finish, the report is saved with the reconciliation and Evenbooks says "Reconciled to" the date, "The account
is locked through that date." Open any reconciliation to see its report (see
[Find a reconciliation report](#find-a-reconciliation-report)):

| Figure | What it is |
| --- | --- |
| **Opening balance** | Where this reconciliation started: the last one's ending balance. |
| **Cleared in**, **Cleared out** | The money in and out you ticked. |
| **Statement ending balance** | The balance on the bank's statement. |
| **Not yet on the statement** | Entries in your books not yet at the bank. |
| **Balance in the books** | The account's balance in Evenbooks on the statement date. |

The report also says who completed the reconciliation and when. Below it are the lists **Cleared** and **In the
books, not yet on the statement**. Keep the report for your auditor.

![A completed reconciliation report with what cleared and what is outstanding](shot:banking-reconciliation-report)

The **History** shows each reconciliation's **Statement ends** date, **Status** (**In progress**, **Reconciled** or
**Undone**), **Opening** and **Ending** balance, and the reason for any undo.

### Open the transaction behind a line

In the report and in the workspace, click a line's number in the **No.** column to open the transaction it came from:
the payment, the expense, the deposit, the invoice. A line with no number of its own opens its journal entry from the
**Type** column. Use your browser's back button to return to the report.

## Find a reconciliation report

Every reconciliation of every account is in one list:

1. Go to **Banking › Reconciliations**.
2. To narrow the list, click **Filter** and choose an **Account** or a **Status**, or click **Period** and choose one in
   **Statement ends**. Then click **Show**.
3. Click the date in **Statement ends** to open that reconciliation's report. One that is **In progress** opens its
   workspace instead. Click the account's name to open that account's **Reconcile** tab.

The list shows the **Account**, the **Statement ends** date, the **Status**, the **Opening** and **Ending** balance,
what was **Not yet on the statement**, and who completed it and when. The newest statement is first.

You can reach the same list from other places:

- **Search**: press <kbd>Ctrl</kbd> <kbd>K</kbd> and type "reconciliation".
- **Reports**: on any report click **All reports**, and under **Banking** click **Reconciliation reports**.
- **Banking › Bank and cash**: click **Reconciliations** at the top. In the **Reconciled** column, **Reconciled
  through** opens that account's latest report.
- An account's **Reconcile** tab: click **All reconciliation reports**.
- **Overview**: the **Reconcile** shortcut.

## Print or download a report

Open the report, then at the top:

- **Print** opens your browser's print window, where you can also save it as a PDF. The page prints with your company's name, the account
  and the statement date at the top, and without the menu or the undo form.
- **Export**, then **Download CSV** or **Download Excel**, gives a file with the summary, then the **Cleared** lines and the lines **In
  the books, not yet on the statement**, each with its total.

The list at **Banking › Reconciliations** has the same two buttons: the file holds the reconciliations you
filtered to, one per row. Each print and download is recorded in the audit log.

## What happens in your books

Reconciling posts nothing. It marks entries as cleared and statement lines as **Reconciled**, and it **locks the
account**: nothing new can be posted to this account on or before the statement date of its latest completed
reconciliation. That protects the figures you have agreed with the bank.

> [!WARNING]
> Once reconciled, nothing new can be posted to that account dated on or before the statement date. An expense, a
> cash sale, an invoice, a bill, a manual journal, a payment, a refund, a deposit or a transfer already there can still
> be edited, voided or reversed: Evenbooks asks first, in a box that says **This transaction is reconciled**, and
> records the change against the reconciliation.

## Changes after a reconciliation

When a reconciled transaction is edited, voided or reversed after you confirm it, the reconciliation keeps a record:

- **Its report** shows **Changed after it was completed** at the top, and a list **Changes after it was completed**
  below the other lists. Each row has the transaction (click it to open it as it stands now), when it was changed,
  what it was reconciled with (**Was**), what it is now (**Now**), the **Difference**, who changed it and why. The
  figures in the summary stay as they were when the reconciliation was completed. Print, CSV and Excel include the list.
- **Still reconciled** means the bank side did not change (same account, same amount, still on or before the
  statement date). The reconciliation agrees as before.
- **Came off** means the amount, the account or the date on the bank side changed, or the transaction was voided or
  reversed. It is no longer ticked in that reconciliation.
- **Banking › Reconciliations** and the account's **History** show **Changed** under the status, with the net
  difference.

### The next reconciliation

The next reconciliation starts from the last statement's ending balance. If a transaction came off, the account's
**Reconcile** tab lists it under **Changed after a reconciliation**, and the workspace says so above the list. Each
line that came off is marked **came off a reconciliation**. Tick it if the new statement shows it. If the difference
will not come to zero, undo the last reconciliation and reconcile that statement again.

### Changes to reconciled transactions

To see every change across your accounts, go to **Reports**, and under **Banking** click **Changes to reconciled
transactions** (or click it on an account's **Reconcile** tab). Narrow it by **Account**, **Effect** (**Still
reconciled** or **Came off**) and the period the change was made in, then print it or download it as CSV or Excel.
Choose one account to see its net difference.

## Undo a reconciliation

1. Open the latest completed reconciliation from the **History**, or from **Banking › Reconciliations**.
2. Under **Undo this reconciliation**, type **Why undo it**, for example "The bank sent a corrected statement".
3. Click **Undo reconciliation**.

Its entries can then be ticked again and the period opens. The reason is kept in the audit log. Only the latest
reconciliation can be undone: to undo an earlier one, undo the later ones first. If a reconciliation is in progress,
discard it before undoing the one it starts from.

## Who can do this

Owners, admins, accountants and bookkeepers reconcile, discard and undo. Viewers can see reconciliations and their
reports.

## Related

- [Bank statements](guide:banking/bank-statements)
- [Bank rules](guide:banking/bank-rules)
- [Bank, cash and mobile money accounts](guide:banking/bank-and-cash-accounts)
- [Close the books](guide:accounting/close-the-books)
