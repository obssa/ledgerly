---
title: After you import
summary: Check that the books agree with your old system, clear opening balance equity, lock the conversion date and start working.
---

When everything is in, take an hour to prove that Evenbooks starts exactly where your old books ended. Each check below
compares one report in Evenbooks with the same report from your old system at the conversion date. When they all agree,
lock the books up to that date and start your everyday work.

## Check the trial balance

1. Go to **Reports › Trial balance**.
2. Set the date to your conversion date and run the report.
3. Check the badge beside the title reads **Balanced**.
4. Compare each account with your old system's trial balance at the same date: the debit and credit columns should
   match line for line.

![The Trial balance report with its Balanced badge, debits and credits by account](shot:moving-your-books-trial-balance)

The receivable, payable and inventory lines should match too, even though you did not enter them as one figure: they
are the totals of the open invoices, open bills and stock on hand you brought in.

## Check opening balance equity

Find **Opening balance equity** on the trial balance. Once the trial balance, open invoices, open bills and stock are
all in, it should be **zero**.

If it is not, the amount tells you what to look for:

- **It equals one invoice, bill or stock line.** That item was missed, or brought in twice.
- **It equals the receivable, payable or stock total.** Those were also typed into the trial balance as one figure, or
  their open items were not brought in.
- **Some other amount.** A balance on your trial balance differs from the old one. Compare them line by line.

Correct the cause: replace the opening balances, void a duplicated invoice or bill, or bring in what was missed. See
[Opening balances](guide:moving-your-books/opening-balances).

> [!TIP]
> After the conversion date, nothing should post to opening balance equity. The
> [review queue](guide:accounting/review-queue) flags any entry that does, under **Opening equity**.

## Check what customers and suppliers owe

1. Open the receivables ageing report and compare its total, and each customer's balance, with your old system's aged
   debtors at the conversion date.
2. Open the payables ageing report and compare it with the old aged creditors.
3. If a customer or supplier differs, open the opening balances page: the table **Open invoices and bills from the old
   books** lists every one you brought in.

See [Receivables and payables](guide:reports/receivables-and-payables).

## Check stock and fixed assets

- **Stock.** Compare the inventory valuation report at the conversion date with your old stock valuation, item by
  item. See [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports).
- **Fixed assets.** Go to **Accounting › Fixed assets**. The register lists each asset with its **Cost**,
  **Depreciated** and **Book value**. The cost total should equal your fixed asset account, and the depreciated total
  your accumulated depreciation, on the trial balance. See [Fixed assets](guide:accounting/fixed-assets).

## Check your bank and cash accounts

Each bank, cash and wallet balance on the trial balance should equal the closing balance on its statement for the
conversion date. Your first reconciliation in Evenbooks then starts from that balance. See
[Reconcile](guide:banking/reconcile).

## Lock the books up to the conversion date

Once everything agrees, close the period up to the conversion date so nothing can be posted on or before it by
accident. Only an owner or admin can then edit or void what is dated in it, giving a reason.

1. Go to **Accounting › Close the books**.
2. In **Period ends on**, enter your conversion date and click **Check**.
3. Read the checklist. Items marked **To do** are worth a look, but they do not stop you.
4. Click **Close the books through** and the date.

See [Close the books](guide:accounting/close-the-books) for the checklist and what closing does.

> [!WARNING]
> Once the period is closed, the opening balances, open invoices and bills and opening stock, all dated on or before
> it, are protected. Only an owner or admin can change them, after a pop-up asks them to confirm, and the change is
> recorded in the audit log.

## Tidy up and start

- **Archive accounts you will not use.** An account that holds nothing can be archived in the chart of accounts. See
  [Chart of accounts](guide:accounting/chart-of-accounts).
- **Invite your team.** Give each person the role that fits their work. See
  [Team and roles](guide:settings/team-and-roles).
- **Start your everyday work** from the day after the conversion date: invoices, bills, expenses and bank statements.

## Related

- [Opening balances](guide:moving-your-books/opening-balances)
- [Close the books](guide:accounting/close-the-books)
- [Financial statements](guide:reports/financial-statements)
- [Ledger reports](guide:reports/ledger-reports)
