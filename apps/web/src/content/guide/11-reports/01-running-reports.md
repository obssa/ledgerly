---
title: Run a report
summary: Find any report, choose its period, compare it with other periods, filter it, and export, print or save it.
---

Every report in Evenbooks is read from your books the moment you open it, so it is always up to date. All reports work
the same way: you choose a period (or a date), add comparisons and filters if you want them, and click **Run report**.
This page explains those shared controls once; the following pages describe each report.

## Find a report

There are three ways to open a report:

- **The sidebar**: go to **Reports**. The most used reports are tabs along the top: **Profit and loss**, **Balance
  sheet**, **Cash flow**, **Trial balance**, **General ledger**, **AR ageing summary**, **AP ageing summary**, **Cash
  forecast**, **Financial health**, **Changes**, **Budget vs actuals** and **Saved reports**.
- **All reports**: on any report, click **All reports** (the bar above the report) and then **Show**. Every report is
  listed, grouped by stage of the accounting cycle: Financial statements, Ledger and trial balance, Transactions,
  Banking, Customers and suppliers, Inventory and assets, Foreign currency, Tax, Audit, Saved and Management. Under
  **Banking** are **Reconciliation reports** (see [Reconcile](guide:banking/reconcile#find-a-reconciliation-report))
  and the **Bank register**.
- **Search**: press <kbd>Ctrl</kbd> <kbd>K</kbd> and type part of the name, for example "ageing" or "trial".

![The All reports list opened above the profit and loss, grouped by stage of the accounting cycle](shot:reports-all-reports)

## Choose the period

Most reports cover a period. Above the report:

1. In **Report period**, choose a preset. They are grouped: **Days**, **Weeks**, **Months**, **Quarters**, **Years**,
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

1. Click **Compare with** to open it.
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

![The profit and loss with Compare with open, comparing the period with the same period last year](shot:reports-compare)

## Filter by location, class or project

If your company uses locations or classes (see [Tracking](guide:settings/tracking)), the period form has **Class** and
**Location** lists on the profit and loss, balance sheet, cash flow, trial balance, ageing and transaction reports.
Choose one and click **Run report**. The filter is printed under the report's title.

The general ledger also filters by **Project**, and the custom report by **Project**, **Location** and **Class**.

> [!IMPORTANT]
> A balance sheet, trial balance or cash flow filtered by class or location counts only the lines that carry it. The
> receivable, payable, bank and tax lines usually carry none, so a filtered statement may not balance. Evenbooks warns
> you on the report when this applies.

## Accrual or cash basis

The profit and loss can be shown two ways. Below the period form, click:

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

Most reports have these buttons at the top right:

| Button | What you get |
| --- | --- |
| **Save** | Keeps the report with its period and options, to open again or have emailed. See [Custom and saved reports](guide:reports/custom-and-saved-reports). |
| **Download CSV** | A CSV file for any spreadsheet program. Amharic names display correctly. |
| **Download Excel** | An Excel workbook. Dates are real dates in your date format (as text if you use the Ethiopian calendar). |
| **Print or save as PDF** | Your browser's print window. Choose your printer, or **Save as PDF**. |

The files and the printout open with the same header as the screen (your logo and company name, the report, the period
and any filters) and end with the footer (the basis, the currency and when it was prepared). Every download and print
is recorded in the [audit log](guide:settings/audit-log), with who, when, which report and period, and how many rows.

> [!TIP]
> The filters, comparisons and columns you chose go with the export: the file is the report as you see it.

## Who can see reports

Owners, admins, accountants, bookkeepers and viewers can see and export reports. A custom role needs **Reports: see
and export reports**. Without it, a report says "Not available in the demo, or for your role." The **Changes** report
is shown only to owners, admins and accountants.

## Related

- [Financial statements](guide:reports/financial-statements)
- [Custom and saved reports](guide:reports/custom-and-saved-reports)
- [Tracking](guide:settings/tracking)
- [Find your way around](guide:getting-started/find-your-way-around)
