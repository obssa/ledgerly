---
title: Before you import
summary: Choose your conversion date, gather the files from your old system and learn the order the imports go in.
---

Moving your books into Evenbooks means bringing in what you already have: your accounts, customers, suppliers and
products, and the balances they had on the day you switch. A little planning first saves a lot of correcting later.
This page explains the one date everything hangs on, what to export from your old system or spreadsheets, and the order
to bring it in.

## Choose your conversion date

The **conversion date** is the last day your old books cover. Everything you bring in is "as at" that day: the trial
balance, what customers still owed, what you still owed suppliers, the stock on the shelves and the fixed assets. From
the next day on, you record everything in Evenbooks.

Pick a day you have a bank statement for, so the balances can be checked. The end of a month works best, and the end
of your fiscal year is easiest of all, because the income and expense accounts then start from zero.

To set it:

1. Go to **Settings › Accounting**.
2. Under **Foundation of the books**, enter the **Conversion date**. The hint under the field says it: the last bank
   statement date before Evenbooks.
3. Click **Save accounting settings**.

> [!WARNING]
> The currency of the books, the calendar, the fiscal year and the conversion date can change only until the first
> entry is posted. After that they are fixed, and a company that needs different ones starts new books. Check the
> conversion date before you import any balances.

Opening balances, open invoices and bills, and stock on hand all need the conversion date. If it is not set, those
imports stop with a message asking you to set it under **Settings, Accounting** first.

## What to gather from your old system

Export each list from your old accounting system as Excel or CSV. If you kept your books in spreadsheets, you already
have most of these files. You do not need to rename the columns: Evenbooks reads the common column names other systems
use.

| What | As at | Brought in on the tab |
| --- | --- | --- |
| The chart of accounts (account list), with codes | Today | **Chart of accounts** |
| Bank accounts, cash boxes and mobile money wallets, with their details | Today | **Bank and cash accounts** |
| The customer list | Today | **Customers** |
| The supplier (vendor) list | Today | **Suppliers** |
| The products and services list | Today | **Products and services** |
| The trial balance, with account codes | Conversion date | **Opening balances** |
| Invoices customers had not fully paid | Conversion date | **Open invoices** |
| Bills you had not fully paid | Conversion date | **Open bills** |
| Stock on hand: quantity and unit cost per item and warehouse | Conversion date | **Stock on hand** |
| The fixed asset register, with depreciation charged so far | Conversion date | **Fixed assets** |
| Any journals dated after the conversion date | After the conversion date | **Journals** |

> [!TIP]
> If your old system can show account numbers, turn them on before you export the chart. A system without account
> codes needs a **Code** column added to the file, because opening balances and journals name accounts by their code.

## The order of the imports

Go to **Settings › Import**. At the bottom of the page, the card **Moving from another accounting system** lists the
imports in the order they go in, and each name opens its tab. Follow it from top to bottom:

1. **Chart of accounts**: code, name and type. It comes first because the open invoices, opening balances and journals
   name its accounts.
2. **Bank and cash accounts**: each bank account, cash box and wallet with its bank details.
3. **Customers**.
4. **Suppliers**.
5. **Products and services**.
6. **Opening balances**: the trial balance at the conversion date.
7. **Open invoices**: what each customer still owed on the conversion date.
8. **Open bills**: what you still owed each supplier on the conversion date.
9. **Stock on hand**: the quantity and unit cost of each item, per warehouse.
10. **Fixed assets**: the asset register with the depreciation charged so far.
11. **Journals**: any entries dated after the conversion date that you want to bring in rather than type.

![The Moving from another accounting system card on the Import page, listing the eleven imports in order](shot:moving-your-books-migration-order)

You can skip any step you do not need. A service business with no stock skips **Stock on hand**; a new business with
no history may only need its customers, suppliers and products.

## How every import works

Every import follows the same rules, whatever it brings in:

- **Check first.** The **Check** button runs every row through the same rules as adding it by hand, and keeps nothing.
  It lists each row that needs a fix, with the row number and what to change.
- **All or nothing.** The **Import** button adds every row, or none. If even one row is refused, nothing is added, so
  you never end up with half a list.
- **The same rules as by hand.** A customer imported from a file is checked exactly like a customer typed into the
  form. The same permissions apply, and every addition is recorded in the audit log.
- **The file is read, never stored.** Evenbooks reads the rows and keeps only what they add.

## Who can import what

Each import needs the permission to add that kind of record by hand. If your role cannot, the page says "Your role
cannot add these."

| Import | Who can run it |
| --- | --- |
| Chart of accounts | Accountant, owner, admin |
| Bank and cash accounts | Bookkeeper, accountant, owner, admin |
| Customers, Suppliers | Sales, purchasing, bookkeeper, accountant, owner, admin |
| Products and services | Purchasing, bookkeeper, accountant, owner, admin |
| Opening balances, Open invoices, Open bills | Accountant, owner, admin |
| Stock on hand | Accountant, owner, admin |
| Fixed assets | Accountant, owner, admin |
| Journals | Accountant, owner, admin |

A custom role can be given any of these permissions by an owner or admin. See
[Team and roles](guide:settings/team-and-roles).

> [!NOTE]
> Receivables, payables and stock are never entered as one figure. Their balances come from the open invoices, open
> bills and stock counts behind them, so the control account in the ledger always agrees with its detail.

## Related

- [Import templates and file formats](guide:moving-your-books/import-templates)
- [Import your lists](guide:moving-your-books/import-your-lists)
- [Opening balances](guide:moving-your-books/opening-balances)
- [Accounting settings](guide:settings/accounting-settings)
