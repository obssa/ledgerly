---
title: Run a report
summary: Find any report, choose its period, compare it with other periods, filter it, and export, print or save it.
---

Every report in Evenbooks is read from your books the moment you open it, so it is always up to date. All reports work
the same way: one row of buttons above the report says what it shows, and each button opens a panel where you change it.
This page explains those shared controls once; the following pages describe each report.

| Button | What it opens |
| --- | --- |
| **Period** (or **As of**) | The dates the report covers. |
| **Compare** | Up to three other periods beside it. |
| **Filter** | Fewer lines: one customer, one account, an amount. The number on it is how many filters are in use. |
| **View** | How it is laid out, such as **Rows**, **Account codes**, **Display columns by** or the accounting basis. |
| **Columns** | Which columns a list shows, and their order. |

Every panel ends with **Run report**, which applies what you chose in all of them. To close a panel without running the
report, press <kbd>Esc</kbd> or click anywhere else. A report shows only the buttons it has a use for. The tax centre, the
audit log, the bank register, journal entries, deposits, transfers, statements and timesheets have the same row. On a
phone, swipe the row sideways to reach the buttons past the edge.

## Find a report

There are three ways to open a report:

- **The sidebar**: go to **Reports**. The most used reports are tabs along the top: **Profit and loss**, **Balance
  sheet**, **Cash flow**, **Trial balance**, **General ledger**, **AR ageing summary**, **AP ageing summary**, **Cash
  forecast**, **Financial health**, **Changes**, **Budget vs actuals** and **Saved reports**.
- **All reports**: on any report, click **All reports** at the top right. Every report is listed,
  grouped by stage of the accounting cycle: Financial statements, Ledger and trial balance, Transactions, Banking, Customers and suppliers, Inventory and assets, Foreign currency, Tax, Audit, Saved and Management. Under
  **Banking** are **Reconciliation reports** (see [Reconcile](guide:banking/reconcile#find-a-reconciliation-report))
  and the **Bank register**.
- **Search**: press <kbd>Ctrl</kbd> <kbd>K</kbd> and type part of the name, for example "ageing" or "trial".

![The All reports list opened above the profit and loss, grouped by stage of the accounting cycle](shot:reports-all-reports)

## Choose the period

Most reports cover a period. The **Period** button says which, for example **This fiscal year to date**. To change it:

1. Click **Period**, and in **Report period** choose a preset. They are grouped: **Days**, **Weeks**, **Months**, **Quarters**, **Years**,
   **Fiscal** (your fiscal year and quarters), **Rolling** (such as **Last 30 days** or **Last 12 months**) and
   **Since** (such as **Since 90 days ago**). **All dates** is everything.
2. Or type dates in **From** and **To**: the preset changes to **Custom** by itself.
3. Click **Run report**.

A preset such as **Last month** or **This fiscal year to date** moves with the calendar: open the report next month and
it shows the new month. Fiscal presets follow your fiscal year and, if you use it, the Ethiopian calendar.

Reports at a single date (the balance sheet, the trial balance, ageing, inventory valuation) have **As of** instead,
with choices such as **Today**, **End of last month** and **End of last fiscal year**, or a **Date** of your own.

> [!NOTE]
> Each report opens on a sensible default. The profit and loss and the other statements open on **This fiscal year
> to date**; reports at a date open on **Today**.

## Compare with other periods

The profit and loss, balance sheet, cash flow, changes in equity, AR and AP ageing summaries, sales and purchases
analysis, profit by location, class or project, profit by tag, inventory valuation, trial balance and the custom report
can be compared with up to three other periods.

1. Click **Compare**. The button says what is compared now, or **None**.
2. In **Compare with**, choose a quick choice: **Previous period**, **Same period last year** or **Same period two
   years ago**. For a report at a date: **A month earlier**, **A quarter earlier**, **A year earlier** or **Two years
   earlier**. You can also choose any preset, or **Custom dates** and type them in **From (custom)** and **To
   (custom)**.
3. To add more, fill in **and with (2)** and **and with (3)**.
4. In **Change columns (against the first comparison)**, choose **No change columns**, **Change (amount)**, **% change**
   or **Change and % change**.
5. Click **Run report**.

The profit and loss opens already compared with the **Previous period**; choose **No comparison** to remove it. The
other reports open without a comparison.

![The profit and loss with Compare open, comparing the period with the same period last year](shot:reports-compare)

## Filter a report

Every report you might want to narrow has a **Filter** button beside its period: the financial statements, the ageing
reports and statements, the bank register, the sales and purchases analyses, the stock reports, profit by tag and by
location, class or project, the custom report, budget vs actuals, the exchange gains, the audit log, **Changes**, the
tax worksheets, and the ledger and list reports.

1. Click **Filter**. The filters that report takes open under the button.
2. Fill in the ones you want. In **Account**, **Name** and **Transaction type**, hold <kbd>Ctrl</kbd> (<kbd>⌘</kbd> on
   a Mac) to choose several.
3. Click **Run report**.

Each filter in use shows as a chip above the report, such as **No. INV-0012** or **Amount 10,000.00 or more**, and
**Filter** shows how many are in use. Click the **×** on a chip to take that filter away, or **Clear all** to take them
all away. The filters are in the page's address, so a bookmark or a link you send opens the report filtered the same
way. They are printed under the report's title, written at the top of the CSV and the Excel file, and kept by
**Columns** and **Save this report**.

### What each report can be filtered by

| Report | Its filters |
| --- | --- |
| General ledger, journal report, transaction list by date | Number, Their reference, Account, Kind of account, Name, Transaction type, Words, Amount, Currency, Payment method, Location, Class, Project, Tag, Entered by |
| Invoice list, open invoices, bill list, unpaid bills | Number, Their reference, Account, Name, Words, Amount, Currency, Location, Class, Project, Tag, Entered by |
| Payments received, payments made | Number, Their reference, Account, Name, Amount, Currency, Payment method, Entered by |
| Profit and loss, balance sheet, trial balance, cash flow, changes in equity | Kind of account, Account codes from and to, Transaction type, Location, Class, Project |
| AR and AP ageing | Name, Number, Their reference, Currency, Location, Class |
| Customer and supplier statements, bank register, realized gains and losses | Number, Transaction type, Words, Amount |
| Sales analysis | Name, Number, Item, Salesperson, Location, Class |
| Purchases analysis | Name, Number, Item, Location, Class |
| Inventory valuation, stock movement, stock ageing | Item, Warehouse |
| Profit by tag, profit by location, class or project | Account, Location, Class, Project, Tag |
| Custom report | Account, Kind of account, Location, Class, Project, Tag |
| Budget vs actuals | Account, Tag |
| Audit log, Changes | Words in the record |
| VAT, withholding and turnover tax worksheets | Documents (sales or purchases), Rate, Name or TIN, Number |

### What each filter finds

| Filter | What it finds |
| --- | --- |
| **Number** | The whole number, in capitals or not, yours or theirs: **inv-0012** finds INV-0012 but not INV-00120, and **R-100** finds the bill the supplier numbered R-100, or the expense with that receipt number. On the general ledger, journal report and transaction list it also finds a payment's reference or cheque number, a journal's number (such as **JE-14**), a deposit (**DEP-3**, or the number of its slip) or a transfer (**TRF-2**), and the entries that reverse them. On a tax worksheet, the document's number or their reference. |
| **Their reference** | The customer's or supplier's own number, anywhere in it: **R-10** finds R-100. Use it when you have only part of their number. On the payments lists, the payments applied to a document with that reference. |
| **Account** | One or more accounts. Tick **With their sub-accounts** to add the accounts under them. On the invoice and bill lists: the documents with a line on the account. On the payments lists: the account the money went into or came out of. |
| **Account codes from** and **to** | On the financial statements: the accounts whose codes fall in the range, the two codes included. **6000** to **6999** shows the accounts from 6000 up to 6999. Leave one empty for "from" or "up to". |
| **Kind of account** | Accounts of one kind, such as **Expense accounts**. |
| **Name** | One or more customers and suppliers, or **No name**, as the **Name** column shows them: a line's own name, otherwise the name on its invoice, bill or payment. |
| **Transaction type** | One or more kinds, such as **Invoices** and **Payments received**. |
| **Words in the memo or description** | Words anywhere in a memo, a line's description or a document's notes. A **%** or **_** you type is looked for as itself. On the audit log and **Changes**: words in the reason, in what a record was before or after, or in its document's number. |
| **Amount from** and **to** | Amounts in your company's currency, the two figures included. Leave one empty for "or more" or "up to". On the general ledger and journal report: a line's debit or credit. On the transaction list: the transaction's total. On the lists: the document's or payment's amount. On a statement or the bank register: the amount in or out on the line. |
| **Currency** | Transactions in one currency. |
| **Payment method** | One of your payment methods, your own ones too (for example **Telebirr business**), as the **Payment methods** card in **Settings › Sales** lists them: a payment's method, or an expense's or cash sale's. A method you switched off is still there, marked (switched off), for the payments made with it. |
| **Item** | One product or service: the sales and purchases with a line of it, or its stock. |
| **Warehouse** | The stock in one warehouse. |
| **Salesperson** | The sales documents with that person as salesperson. |
| **Location**, **Class**, **Project** | One of them. On the ledger and list reports and the analysis reports also **With no location** (class, project). Shown when your company uses them. |
| **Tag** | Transactions with the tag, as the profit by tag counts them. |
| **Entered by** | The person who made the document, or who posted the entry or payment. |
| **Documents**, **Rate**, **Name or TIN** | On a tax worksheet: the sales or the purchase documents only; those at one rate (on both sides when **Documents** is on both); those whose customer's or supplier's name or TIN holds the words. |

Each report shows only the filters it takes.

For example:

- **The general ledger for INV-0012**: on **Reports › General ledger**, choose **All dates**, click **Filter**, type
  **INV-0012** in **Number** and click **Run report**. Only the accounts the invoice posted to are listed, such as
  Accounts receivable, the income account and the VAT account, each with the invoice's line. If it was voided, the
  reversing lines are there too.
- **Payments received from Abebe Trading over 10,000.00**: open **Payments received**, click **Filter**, choose
  **Abebe Trading** in **Name**, type **10,000.00** in **Amount from** and click **Run report**. The chips read
  **Name: Abebe Trading** and **Amount 10,000.00 or more**.
- **The expense accounts on the trial balance**: on **Trial balance**, click **Filter**, type **6000** in **Account
  codes from** and **6999** in **to**. Only those accounts are listed, each with the balance it has on the whole
  trial balance; the totals are theirs. The chip reads **Accounts 6000 to 6999**.
- **What is still open on one invoice**: on the **AR ageing summary**, type **INV-0012** in **Number**. If the invoice
  was 1,050.00 and the customer paid 50.00 and had a 100.00 credit note on it, the customer's line shows 900.00, in the
  column for how late it is.
- **Stock in one warehouse**: on **Inventory valuation**, choose **Main store** in **Warehouse**: 20 bags at 50.00, a
  value of 1,000.00. Narrowed to one warehouse or item, the valuation is not set against the inventory account, so no
  difference is shown.
- **The large amounts in a bank account**: open the account under **Banking**, click **Filter** and type **1,000.00**
  in **Amount from**. Only those lines are listed, each with its running balance as it is on the whole register; the
  balances at the start and the end are the account's own.

> [!NOTE]
> On the general ledger and the journal report the filter picks lines, so a filtered journal may not balance. The
> transaction list and the other lists pick whole transactions.

## Filter by location, class or project

If your company uses locations, classes or projects (see [Tracking](guide:settings/tracking)), they are under **Filter**
on every report that takes them (see [What each report can be filtered by](#what-each-report-can-be-filtered-by)). The
filter is printed under the report's title.

On the profit and loss, balance sheet, trial balance, cash flow and changes in equity, the filters choose two things:

- **Which accounts are shown**: **Kind of account** and **Account codes from** and **to**. The totals are those of the
  accounts shown.
- **Which lines are counted**: **Transaction type**, **Location**, **Class** and **Project**. Only the lines that carry
  them count.

> [!IMPORTANT]
> A filtered statement may not balance. The receivable, payable, bank and tax lines usually carry no location, class or
> project, so a balance sheet or trial balance filtered by one leaves them out. Evenbooks says so above the report.

### Find a number

A statement is never filtered down to one document. To see what one invoice, bill or journal did, type its number in
**Find a number**, at the right of the buttons above the statement, and click **Find**: the general ledger opens on
that number, for all dates.

## Accrual or cash basis

The profit and loss can be shown two ways. The **View** button says which. Click it, then:

- **Accrual**: income when you invoice and expenses when you are billed.
- **Cash basis**: income and expenses when the money moved: invoices and bills as they are paid, cash sales and
  expenses on their day.

It opens on the basis chosen in **Settings › Accounting**, under **Profit and loss defaults to** (accrual unless you
change it). The figures, the title, the footer and the CSV and Excel exports always follow the basis shown. Columns by
month, customer and so on (**Display columns by**) are always on the accrual basis, and so are the other statements.

## Open the transactions behind a figure

On a report, click an amount: the lines behind it open for the same period and filters, ending in the same total, with
**‹ Back to …** at the top to return. On the financial statements this is the general ledger for the account; on an
ageing summary, the ageing detail for the customer or supplier; on a stock report, the bin card. On transaction
reports, click a number to open the document. See
[An amount opens the lines behind it](guide:reports/ledger-reports).

## Have a report explained

On the profit and loss, balance sheet, cash flow statement, trial balance, AR and AP ageing summaries, budget vs
actuals, cash forecast, financial health and the sales and purchases analyses, click **Explain** under the report's
heading. A few sentences say what the figures show, such as "Net profit was 84,200.00, down 12,400.00 (12.8%) on Nov
2026". Each amount in them opens the lines behind it. On the profit and loss, click **Why?** beside an account that
moved the profit to see the customers or suppliers behind the change and the largest entries. See
[Explain a report](guide:help/the-assistant#explain-a-report).

## Export, print and save

Every report has **Export** and **Print** at the top right (the bank register is printed from its page):

| Button | What you get |
| --- | --- |
| **Export**, then **Save this report** | Keeps the report with its period and options, to open again or have emailed. See [Custom and saved reports](guide:reports/custom-and-saved-reports). |
| **Export**, then **Download CSV** | A CSV file for any spreadsheet program. Amharic names display correctly. |
| **Export**, then **Download Excel** | An Excel workbook. Dates are real dates in your date format (as text if you use the Ethiopian calendar). |
| **Print** | Your browser's print window. Choose your printer, or **Save as PDF**. |

The files and the printout open with the same header as the screen (your logo and company name, the report, the period
and any filters) and end with the footer (the basis, the currency and when it was prepared). Every download and print
is recorded in the [audit log](guide:settings/audit-log), with who, when, which report and period, and how many rows.

> [!TIP]
> The filters, comparisons and columns you chose go with the export: the file is the report as you see it, with the
> filters written under its title.

## Who can see reports

Owners, admins, accountants, bookkeepers and viewers can see and export reports. A custom role needs **Reports: see
and export reports**. Without it, a report says "Not available in the demo, or for your role." The **Changes** report
is shown only to owners, admins and accountants.

## Related

- [Financial statements](guide:reports/financial-statements)
- [Custom and saved reports](guide:reports/custom-and-saved-reports)
- [Tracking](guide:settings/tracking)
- [Find your way around](guide:getting-started/find-your-way-around)
