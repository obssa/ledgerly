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

1. Go to **Banking › Bank and cash** and open the account.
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
is locked through that date." Open any reconciliation from the **History** on the **Reconcile** tab to see its report:

| Figure | What it is |
| --- | --- |
| **Opening balance** | Where this reconciliation started: the last one's ending balance. |
| **Cleared in**, **Cleared out** | The money in and out you ticked. |
| **Statement ending balance** | The balance on the bank's statement. |
| **Not yet on the statement** | Entries in your books not yet at the bank. |
| **Balance in the books** | The account's balance in Evenbooks on the statement date. |

Below it are the lists **Cleared** and **In the books, not yet on the statement**. Keep the report for your auditor.

![A completed reconciliation report with what cleared and what is outstanding](shot:banking-reconciliation-report)

The **History** shows each reconciliation's **Statement ends** date, **Status** (**In progress**, **Reconciled** or
**Undone**), **Opening** and **Ending** balance, and the reason for any undo.

## What happens in your books

Reconciling posts nothing. It marks entries as cleared and statement lines as **Reconciled**, and it **locks the
account**: nothing new can be posted to this account on or before the statement date of its latest completed
reconciliation. That protects the figures you have agreed with the bank.

> [!WARNING]
> Once reconciled, nothing new can be posted to that account dated on or before the statement date. An expense, a
> cash sale, an invoice, a bill or a manual journal already there can still be edited, voided or reversed: Evenbooks
> asks first, in a box that says **This transaction is reconciled**, and records the change against the
> reconciliation. To correct a payment, a deposit or a transfer in that period, undo the reconciliation first.

## Undo a reconciliation

1. Open the latest completed reconciliation from the **History**.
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
