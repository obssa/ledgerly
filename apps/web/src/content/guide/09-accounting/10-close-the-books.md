---
title: Close the books
summary: Work through the month-end checklist, lock a period so nothing changes in it, and close the fiscal year.
---

Closing the books protects figures you have finished with. Once a period is closed, nothing new can be posted on or
before its last day, so the reports you sent your bank, your board or the tax authority stay as they were. Only an owner
or admin can still change a document dated in it, as described below. At the end of the fiscal year, the year-end close moves the year's profit or loss into retained earnings and
opens the next year.

## Before you start

- Closing a period and closing the year need an accountant, owner or admin.
- Reopening a period or a year, posting audit adjustments and signing the audit off are for an owner or admin only.
- While a period is open, posted invoices and other documents can still be edited, with every edit kept in their
  history.

### What can still change in a closed period

| What | Who | How it is booked |
| --- | --- | --- |
| Post anything new dated in it (an invoice, a payment, a journal, depreciation) | No one | Refused |
| Edit a posted invoice, credit note, bill, expense or manual journal dated in it | Owner or admin, after confirming in the box **This period is closed**, with a reason | In the closed period: the lock is lifted for the edit and set again, both in the audit log. The closed figures change |
| Void a posted document dated in it (an invoice, credit note, bill, supplier credit, expense, cash sale, goods received note or delivery note) | Owner or admin, with a reason. An invoice, bill, supplier credit, expense or cash sale asks first, in the box **This period is closed** | The reversal is dated the first open day, so the closed figures stay as they were |
| Reverse a payment or a manual journal dated in it | Whoever may reverse it | On a date after the lock date |

Everyone else sees **Ask an owner or admin** in the box, or "Books are closed until" and the date, when they try.

## Run the month-end checklist

1. Go to **Accounting › Close the books**.
2. In **Period ends on**, enter the last day of the period, such as `30 Nov 2026`. It starts on the end of last month.
3. Click **Check**. Beside the button, the page says how far the books are closed already.
   With the [assistant](guide:help/the-assistant) on, **Guide me through it** at the top of the page points at each
   part in turn.
4. Work down the checklist under **Before closing through**. Each item is marked **Done** or **To do**, with a line
   saying what is left. Click **Open** beside an item to go where it is fixed.

![The Close the books page with the month-end checklist and the year-end card](shot:accounting-close)

| Checklist item | Done when |
| --- | --- |
| **Opening balances finished and locked** | The [opening balances](guide:moving-your-books/opening-balances#finish-and-lock) are locked, or there is no conversion date (nothing was brought in). Click **Open** to finish them |
| **Bank and wallet accounts reconciled** | Every bank and wallet account with entries is reconciled through the period end. The ones behind are listed with how far they are reconciled |
| **Statement lines reviewed** | No imported bank statement line is still waiting to be matched or categorised |
| **Stock valued** | Stock on hand agrees with the inventory account |
| **Receivables and payables agree with open items** | Accounts receivable and payable equal their open invoices, bills and credits at the period end, with no line missing a customer or supplier. Click **Open** for the payables and receivables check |
| **Credits applied** | Every credit note and supplier credit is set against an invoice or bill, or refunded. Up to ten are listed |
| **Balances on their usual side** | No bank, cash or mobile money account is in credit at the period end, and no income account is in debit or expense account in credit for the fiscal year so far. Such a balance may be right (an overdraft, a refund); it is worth a look |
| **Suspense accounts cleared** | No account named suspense or clearing holds a balance |
| **Documents of the period posted** | No draft or unapproved document is dated in the period |
| **Manual journals decided** | No manual journal of the period is waiting for approval |
| **Unusual entries reviewed** | Every entry of the month in the [review queue](guide:accounting/review-queue) is marked as reviewed |
| **Depreciation posted** | Depreciation is posted through the period end |
| **Receipts banked** | Nothing received is left waiting to be banked |
| **Foreign balances revalued** | Nothing is held or owed in another currency, or a revaluation is dated on the period end |
| **Tax returns of the period prepared** | Each monthly return covering the period end is prepared (recorded in the Tax centre) |
| **Books balance** | Debits and credits agree on the trial balance |

When **Receivables and payables agree with open items** needs attention, the check names what is behind it and how to
clear it: a balance kept in a sub-account is moved onto the supplier's or customer's account with **Move to Accounts
payable** (or **receivable**), a journal line with no name is edited to name one, and a credit applied at another rate
with no exchange difference gets one with **Post the difference**. See
[Payables and receivables check](guide:reports/receivables-and-payables#payables-and-receivables-check).

The checklist informs the close; it does not block it. A good month end also includes posting any accruals and
recurring journals, revaluing foreign balances (see
[Currencies and revaluation](guide:accounting/currencies-and-revaluation)) and working through the
[review queue](guide:accounting/review-queue).

## Close the period

1. Under the checklist, read the note: once the books are closed, nothing new can be posted on or before the date; an
   owner or admin can still edit or void the invoices, bills and expenses dated then, after confirming.
2. Click **Close the books through** and the date.

If items are still **To do**, you can close anyway: the open items are kept in the record of the close, in the audit
log, so anyone can later see what was outstanding.

You can also move the lock date under **Settings › Accounting**, in **Closed periods**: type the date in **Close the
books up to** and click **Save lock date**.

> [!WARNING]
> After the close, nothing dated on or before that day can be posted, including the recurring journals and
> depreciation runs that fall in it. Only an owner or admin can still edit or void documents dated then (see
> [What can still change in a closed period](#what-can-still-change-in-a-closed-period)) or reopen the period. Check
> the date before you click.

## Reopen a closed period

Only an owner or admin can reopen, and must say why.

1. Go to **Settings › Accounting** and find **Closed periods**.
2. To move the lock back, enter an earlier date in **Close the books up to**. To open every period, tick **Reopen every
   period**.
3. In **Reason (needed to reopen)**, say why.
4. Click **Save lock date**.

The change and the reason are recorded in the audit log. See [Accounting settings](guide:settings/accounting-settings).

## Close the fiscal year

When a fiscal year has ended, the **Year-end** card lists your fiscal years, each **Open**, **Closed** or **Reopened**,
and offers to close the earliest open year that has ended.

1. Run the checklist for the year's last day and post your last adjustments.
2. In the **Year-end** card, read **Close the year to** and its date. It shows the year's **Profit** or **Loss** and
   how many income and expense accounts it comes from.
3. Click **Close the year to** and the date.

**What it posts:** one closing entry dated the last day of the year. It brings every income and expense account to zero
and puts the year's profit (a credit) or loss (a debit) on Retained earnings. The books are locked through that day,
and the next year opens. Your profit and loss for the new year starts from zero; the balance sheet carries on.

## Audit adjustments

Your auditor may find adjustments after the year is closed. The latest closed year stays open for them until the audit
is signed off.

1. In the **Year-end** card, click **Audit adjustments** beside the closed year.
2. The page shows the **Adjusted trial balance**: each account's **Unadjusted** balance, the **Adjustments** and the
   **Adjusted** balance, before the close. Debits show as they are; credits in brackets.
3. Under **Post an adjustment**, enter a **Memo** with the auditor's reference (such as "AJE 3: audit fee accrued") and
   the balanced lines, then click **Post adjustment**.

The adjustment is dated the year's last day. The year stays closed: its closing entry is posted again with the
adjustment in it, so retained earnings stay right.

### A transaction changed in a closed year

An owner or admin can still edit, void or reverse a transaction dated in a closed year, after confirming it in the
pop-up (see [What can still change in a closed period](#what-can-still-change-in-a-closed-period)). If the change
moves income or expenses, the year is closed again for its new profit: its closing entry is reversed and a new one
posted, so retained earnings stay right. The audit log records it as **Year end restated**, with the profit before and
after. A change that leaves income and expenses as they were, such as a new memo, leaves the closing entry as it is.

Once the audit is signed off, nothing dated in that year can change.

When the auditor has signed off, tick the box under **Sign the audit off** and click **Sign the audit off**. The year
then takes no more adjustments and can no longer be reopened; anything found later is corrected in the next year. The
year shows **Audit signed off**.

## Reopen a closed year

Until its audit is signed off, an owner or admin can reopen the latest closed year.

1. In the **Year-end** card, under **Reopen the year to**, type **Why reopen it**.
2. Click **Reopen the year**.

Its closing entry is reversed and its periods open again. Close it again when the corrections are made.

> [!NOTE]
> Only one year at a time can be closed or reopened: the earliest open year is the next to close, and the latest
> closed year is the only one that can reopen.

## Related

- [After you import](guide:moving-your-books/after-you-import)
- [Reconcile](guide:banking/reconcile)
- [Fixed assets](guide:accounting/fixed-assets)
- [Financial statements](guide:reports/financial-statements)
