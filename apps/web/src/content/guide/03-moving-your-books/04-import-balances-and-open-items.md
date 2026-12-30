---
title: Import balances and open items
summary: Bring in the trial balance, the invoices and bills still open, stock on hand, the fixed asset register and later journals.
---

Once your lists are in, bring in where things stood on the conversion date: the balance of every account, what
customers still owed, what you still owed suppliers, the stock on hand and your fixed assets. Then, if you need them,
the journals dated after it. Unlike the lists, most of these imports post to your books, so check each file carefully.

## Before you start

- The **Conversion date** is set under **Settings › Accounting**. See
  [Before you import](guide:moving-your-books/before-you-import#choose-your-conversion-date).
- The chart of accounts, customers, suppliers and products are in. See
  [Import your lists](guide:moving-your-books/import-your-lists).
- You are an accountant, owner or admin.

Each import here is run the same way: go to **Settings › Import**, click the tab, choose the file, click **Check**, fix
what it lists, then click **Import**. One refused row and nothing is added.

![The Import page on the Open invoices tab, with the columns read and the order of the imports](shot:moving-your-books-import-open-invoices)

## Opening balances

Your old system's trial balance at the conversion date, one line per account.

| Column | Required | What to enter |
| --- | --- | --- |
| **Code** | Required | The account's code in the chart. The code decides the account |
| **Name** | Optional | Only to make the file easier to read |
| **Debit** | Optional | The debit balance on the conversion date |
| **Credit** | Optional | The credit balance on the conversion date |

Instead of **Debit** and **Credit**, the file may have one **Balance** column: positive for a debit, negative (`-5000`)
for a credit. Accounts with no balance are skipped.

Leave out the receivable, the payable and inventory: their balances come from the open invoices, open bills and stock
on hand below. A line for one of them is refused.

A bank or wallet account kept in another currency is refused here too, because its balance is entered in its own
currency with the rate. Import the file first, then type those accounts on the
[Opening balances](guide:moving-your-books/opening-balances#accounts-in-another-currency) page and click **Replace
opening balances**: an import replaces everything entered before, including them.

**What it posts:** one entry dated the conversion date, debiting and crediting each account as in your file. If the
debits and credits differ, the difference goes to Opening balance equity, so the books still balance and the
difference stays visible. Importing again replaces the opening balances entered before: the opening entry keeps
its number and shows the new figures, and the version before stays in its History. See [Opening balances](guide:moving-your-books/opening-balances).

## Open invoices

Each invoice a customer had not fully paid on the conversion date, for the amount still open.

| Column | Required | What to enter |
| --- | --- | --- |
| **Customer** | Required | Named as the customer in Evenbooks, or a new customer (see below) |
| **Invoice number** | Required | The number in the old books |
| **Date** | Required | The invoice date, on or before the conversion date |
| **Due date** | Optional | When it falls due, for ageing and reminders |
| **Amount** | Required | What the customer still owed on the conversion date |
| **Currency** | Optional | Three letters; empty for the company's own |

A **Rate** (or **Exchange rate**) column may give the rate for an invoice in another currency.

**Add customers that are not in Evenbooks yet** is ticked at first. A customer the file names who is not in Evenbooks
is then added before the invoice: **Check** lists who would be added, and **Import** adds each one once, with the
**Email**, **Phone** and **TIN** columns of its row when the file has them, and the invoice's currency when it is not
your own. Each customer added is in the audit log, as if added by hand. Untick it to stop at any name not found.
Your role must be allowed to add customers.

Things that are refused, and why:

- **No customer of that name**, with the tick off. Add or import the customer first, or tick it.
- **Two customers share the name.** Enter that invoice by hand on the opening balances page instead.
- **A number that starts with your own Evenbooks invoice prefix.** Keep the old number with another prefix, such as
  `OLD-0042`.
- **A date after the conversion date.** Invoices after it are entered as usual.

**What it posts:** each invoice, dated the conversion date, debits Accounts receivable and credits Opening balance
equity. No sale, cost or VAT is recorded again (that was in the old books), and the invoice is never sent to the tax
authority. It keeps its own number and dates, and is paid, aged and stated like any other invoice.

## Open bills

Each supplier bill you had not fully paid on the conversion date.

| Column | Required | What to enter |
| --- | --- | --- |
| **Supplier** | Required | Named as the supplier in Evenbooks, or a new supplier |
| **Supplier invoice number** | Required | The number on the supplier's invoice |
| **Date** | Required | The bill date, on or before the conversion date |
| **Due date** | Optional | When it falls due |
| **Amount** | Required | What was still owed on the conversion date |
| **Currency** | Optional | Three letters; empty for the company's own |

If your bills are numbered by hand, add an **Our number** column with the number to give each bill.

**Add suppliers that are not in Evenbooks yet** works as for open invoices: a supplier not found is added first, with
the **Email**, **Phone** and **TIN** of its row. Two suppliers of the same name still stop the row.

**What it posts:** each bill debits Opening balance equity and credits Accounts payable, on the conversion date. It is
paid like any other bill.

## Stock on hand

What was on the shelves on the conversion date, per item and warehouse.

| Column | Required | What to enter |
| --- | --- | --- |
| **Item** | Required | The product's code or name in Evenbooks. It must be an inventory item |
| **Warehouse** | Optional | Where the stock is. A new name adds the warehouse. May be empty when there is only one |
| **Quantity** | Required | On hand on the conversion date, more than zero |
| **Unit cost** | Required | The cost of one unit, before tax |
| **Date** | Optional | Empty for the conversion date |

**Batch** and **Expiry date** columns are read too, for items you track by batch.

If two products share a name, name the item by its code. If the company keeps stock in more than one warehouse, every
row needs its **Warehouse**.

**What it posts:** each line is entered as opening stock, debiting Inventory and crediting Opening balance equity, at
quantity times unit cost.

## Fixed assets

Your fixed asset register, so Evenbooks can carry on depreciating each asset.

| Column | Required | What to enter |
| --- | --- | --- |
| **Code** | Required | The asset's tag or number, unique |
| **Name** | Required | What the asset is |
| **Category** | Optional | Such as Machinery, Vehicles, Furniture |
| **Acquired on** | Required | The date it was bought or put to use |
| **Cost** | Required | What it cost, before tax |
| **Method** | Optional | `straight line` (when empty) or `reducing balance` |
| **Useful life (months)** | Optional | For straight line, such as `120` for ten years |
| **Annual rate** | Optional | For reducing balance, such as `20%` |
| **Residual value** | Optional | What it is expected to be worth at the end |
| **Depreciation to date** | Optional | The depreciation in the old books up to the conversion date |
| **Asset account** | Optional | Its code; empty for the standard fixed asset account |
| **Accumulated depreciation account** | Optional | Its code; empty for the standard one |
| **Expense account** | Optional | Its code; empty for the standard depreciation expense |
| **Custodian** | Optional | Who keeps it |

A straight line asset needs its useful life; a reducing balance asset needs its annual rate. A **Useful life (years)**
column is read too and turned into months.

**What it posts:** nothing. The cost and the accumulated depreciation are already in your books through the opening
balances; the register records how each asset wears out. For an asset bought on or before the conversion date,
monthly depreciation starts from the month after the conversion date, so no month is charged twice.

> [!IMPORTANT]
> Make sure your opening balances include the cost of your assets (for example on 1500 Property, plant and equipment)
> and their accumulated depreciation (1590 Accumulated depreciation). Otherwise the register and the ledger will not
> agree.

## Journals

Entries dated after the conversion date that you would rather import than type, for example a month of adjustments
your accountant prepared. You can also open this from **Import journals** at the top of **Accounting › Journal
entries**. To bring one journal's lines into the form and check them before posting, use **Import lines** on the new
journal instead: see [Import lines from a spreadsheet](guide:accounting/journal-entries#import-lines-from-a-spreadsheet).

| Column | Required | What to enter |
| --- | --- | --- |
| **Journal number** | Optional | Rows with the same number are one journal, which keeps that number. Empty: the next number |
| **Journal date** | Required | After the conversion date, in your date format or as `2026-11-30`. One date for each journal |
| **Account** | Required | The account's code or its name (or both, such as `1100 Bank account`) |
| **Debit** | Optional | A debit or a credit on each row |
| **Credit** | Optional | |
| **Description** | Optional | The line's own words |
| **Name** | Optional | A customer or supplier. Needed on a line on Accounts receivable or payable |
| **Currency** | Optional | Three letters; empty for your company's own |
| **Exchange rate** | Optional | Your currency for one unit; empty for the day's rate |
| **Class**, **Location**, **Project** | Optional | By name or code |
| **Tax code** | Optional | The rate's code, such as `VAT15`. The amount is then before tax, and the tax is added on its own line |
| **Memo** | Optional | What the journal is for, on its first row |

A file without journal numbers makes one journal of each date. A file holds up to 2,000 rows and 500 journals.

**Check** sums up each journal: its rows, debits, credits and tax, and whether it is fine. Before anything is saved,
each journal must balance, its tax included; one that does not is named with the difference, for example "Journal
JV-1101 does not balance: debits 1100.00, credits 1150.00 (the tax included), a difference of 50.00 ETB."

Also checked, row by row:

- **A journal number already in Evenbooks** is refused, so the same file cannot be imported twice. Leave that journal
  out, or give it another number.
- **A journal's rows apart in the file** (JV-7, then JV-8, then JV-7 again) are put together as one journal, with a
  note under **Worth a look**. It does not stop the file.
- **Accounts receivable and payable** can be used: the line goes on the account of the customer or supplier under
  **Name**, as an open item. A line on one without a name is refused.
- **Add customers and suppliers that are not in Evenbooks yet** is ticked at first. A name not found is then added: as
  a supplier when its line is on Accounts payable, otherwise as a customer, with the **Email**, **Phone** and **TIN**
  columns of its row. **Check** lists who would be added. Untick it to stop at any name not found.
- An account, class, location, project or tax code not found, or two accounts of the same name, is refused with its
  row: use the code.

Every journal is dated after the conversion date and no later than today. A row dated on or before the conversion date
is refused, with its row number: the opening balances already cover everything up to the end of that day, so the entry
would be counted twice. Put what the old books still lacked into the opening balances instead. Stock, undeposited funds
and retained earnings are kept by their documents and cannot be used.

**What it posts:** each journal posts as a manual journal under its number, with its tax lines. If your company has an
approval limit for journals, a journal above it waits for someone else to approve it instead. See
[Journal entries](guide:accounting/journal-entries).

## Related

- [Opening balances](guide:moving-your-books/opening-balances)
- [After you import](guide:moving-your-books/after-you-import)
- [Fixed assets](guide:accounting/fixed-assets)
- [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand)
