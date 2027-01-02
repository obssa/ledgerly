---
title: Financial statements
summary: The profit and loss, balance sheet, cash flow statement and changes in equity, and the printable pack of statements and notes.
---

The four financial statements of IFRS for SMEs are always ready in Evenbooks, because every transaction posts as you
save it. Use them to see how the business is doing, and print the full pack with notes for your owners, your bank or
your auditor.

## Before you start

- Read [Run a report](guide:reports/running-reports) for the period, comparison, filter and export controls every
  statement shares.
- For a year you are closing, post depreciation, accruals and adjustments first. See
  [Close the books](guide:accounting/close-the-books).

## Profit and loss

Income less costs for a period: did the business make money?

1. Go to **Reports › Profit and loss**.
2. It opens on **This fiscal year to date**. To change it, click **Period**, choose the **Report period** and click
   **Run report**.

![The profit and loss for the fiscal year to date, with gross and net margin beside it](shot:reports-profit-and-loss)

The statement shows income, cost of sales, gross profit, expenses and net profit, account by account. It opens
compared with the previous period of the same length, with a **% change** column. Beside it, **Gross margin** and
**Net margin** show each as a percentage of income.

To see the period alone, click **Compare**, choose **No comparison** and click **Run report**. The other options are
under **View** and **Filter**:

| Option | What it does |
| --- | --- |
| **Display columns by** | **Total only** (one column), or a column per **Months**, **Quarters** or **Years**, or per **Customers and suppliers**, **Locations**, **Classes** or **Projects**. Up to 60 columns. |
| **% of income** | Adds a column with each line as a share of income. |
| **Compare** | Up to three other periods, with change columns. Only with **Total only**. |
| **Accrual** / **Cash basis** | When income and expenses count. Only with **Total only**. It opens on the basis set in **Settings › Accounting**, **Profit and loss defaults to**. |
| **Transaction type** | Counts the income and expenses of one kind of transaction only, for example **Invoices**, **Expenses** or **Manual journals**. The report's heading says **Only:** and the type. The full list is in [Journal entries](guide:accounting/journal-entries#find-an-entry). |

A closed year still shows the profit it made: the closing entries are left out.

> [!TIP]
> To see each branch side by side, click **View** and choose **Display columns by › Locations**. To see one branch alone,
> click **Filter** and choose it in **Location** instead. The demo company has Addis Ababa head office and Hawassa branch.

## Balance sheet

What the business owns and owes at a date.

1. Go to **Reports › Balance sheet**.
2. It opens on **Today**. For another date, click **As of** and choose it.
3. Click **View**. In **Rows**, keep **All accounts** to list every account, those at nil too, or choose **Accounts with
   activity** or **Accounts with a balance**.
4. Click **Run report**.

The statement opens with your logo and company name, centred. Accounts are in the standard groups, each with its total:

- **Assets**: **Current assets** (**Bank and cash**, **Accounts receivable**, **Other current assets** such as stock,
  prepayments and VAT receivable), **Fixed assets** (with their accumulated depreciation) and **Other assets**
  (deposits paid).
- **Liabilities**: **Current liabilities** (**Accounts payable**, **Other current liabilities** such as VAT, payroll and
  accruals) and **Long-term liabilities** (loans).
- **Equity**, with the profit for the year not yet closed to retained earnings.

A sub-account is listed under its parent, indented, and the parent ends with its own **Total** line.

Under the header, Evenbooks checks the accounting equation. **Assets = Liabilities + Equity** in
green means it balances; **Out by …** in red shows the difference. A filtered balance sheet may not balance (the
report warns you); if an unfiltered one does not, ask your accountant to look at it.

![The balance sheet at today's date, with the accounting equation checked](shot:reports-balance-sheet)

- Click the arrow beside a group or a parent account to fold it into one line of its total, and again to open it.
  **Collapse all** keeps only the main groups; **Expand all** opens everything. The statement prints and downloads as
  you see it.
- Click any amount to see the transactions behind it in the general ledger. A parent's total opens the parent with its
  sub-accounts.
- In **Account codes**, choose **Hide** to list the accounts by name alone.
- Tick **Show foreign currency** to add a **Foreign balance** column: beside each account kept in another currency (a
  US dollar bank account, for example), its balance in that currency.
- Compare with up to three earlier dates, such as **A year earlier**, with the change in amount or per cent.

## Cash flow statement

Where cash came from and went in a period. Cash means your cash, bank and mobile money accounts, including receipts not
yet banked.

1. Go to **Reports › Cash flow**.
2. Click **Period**, choose the **Report period** and click **Run report**.
3. Click **View** and choose the method:
   - **Indirect (from the profit)**: starts from the profit, adds back depreciation (a charge that used no cash) and
     shows the change in working capital, then investing (property, plant and equipment at cost) and financing
     (loans and capital).
   - **Direct (cash received and paid)**: every entry that moved a cash account, shown by its other side: received from
     customers, paid to suppliers, and so on. Moves between your own cash accounts cancel out.

**Agrees with the cash accounts** in green confirms that the statement's movement equals what your cash accounts
moved. The class and location filter applies to the indirect method only.

## Changes in equity

How equity moved over the period, by equity account.

1. On any report, open **All reports** and click **Changes in equity** (under Financial statements).
2. Click **Period**, choose the **Report period** and click **Run report**.

Each equity account shows **At the start**, **Movement** and **At the end**, with **Total equity** at the foot and
the profit for the period printed under the title. Retained earnings include the profit, closed or not, so the total
is the same before and after a year-end close. When you compare periods, the report shows equity at the end of each
period instead.

## Statements and notes

All four statements and the notes behind them, on one page made for printing.

1. On any report, open **All reports** and click **Statements and notes (to print)**.
2. Click **Period**, choose the **Report period**, usually **Last fiscal year**, and click **Run report**.
3. Click **Print or save as PDF**, and in your browser's print window choose your printer or **Save as PDF**.

![The statements and notes pack: a cover, the four statements and the notes](shot:reports-notes-pack)

The pack has a cover with the company name, period and currency, then:

- **Statement of profit or loss**: revenue, cost of sales, gross profit, operating expenses and profit for the period
  (with other comprehensive income when there is a revaluation surplus).
- **Statement of financial position** at the end of the period.
- **Statement of cash flows**.
- **Statement of changes in equity**.
- **Notes to the financial statements**: 1. Accounting policies, 2. Property, plant and equipment, 3. Trade and other
  receivables, 4. Inventories, 5. Trade and other payables, 6. Taxes payable, 7. Borrowings.

The notes are drawn from the books. Before the statements are signed, add any judgements, commitments and events after
the period that the books cannot know about.

> [!NOTE]
> The pack is read from the books as they stand. If you post an adjustment afterwards, run the pack again before you
> print it.

## Filter a statement

Each statement has **Filter** in its period form, with **Kind of account**, **Account codes from** and **to**,
**Transaction type**, **Location**, **Class** and **Project** (see
[Filter a financial statement](guide:reports/running-reports#filter-by-location-class-or-project)).

- **Only the expenses**: on the profit and loss, choose **Expense accounts** in **Kind of account**. Income is empty
  and the expenses are as on the whole report, so **Net profit** reads as minus the expenses: for example, rent of
  475.00 (400.00 billed, a 40.00 credit, 115.00 paid in cash) gives a net loss of 475.00.
- **A range of codes**: on the balance sheet, type **1000** and **1999** to see the assets only.
- **One project**: choose it in **Project**; only the lines with the project are counted.

Each filtered statement says above the figures that it is filtered and may not balance. To see what one document did,
type its number in **Find a number** and click **Find**.

## Export and save

The profit and loss, balance sheet, cash flow and changes in equity each have **Export** (**Save this report**,
**Download CSV** and **Download Excel**) and **Print**. The filters go with them: they are written under the title of the file and the
printout, and a saved statement opens with them. The statements and notes pack has **Print or save as PDF** only.

## Related

- [Run a report](guide:reports/running-reports)
- [Ledger reports](guide:reports/ledger-reports)
- [Close the books](guide:accounting/close-the-books)
- [Custom and saved reports](guide:reports/custom-and-saved-reports)
