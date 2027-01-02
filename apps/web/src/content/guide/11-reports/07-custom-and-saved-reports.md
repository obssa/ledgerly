---
title: Custom and saved reports
summary: Build your own report from the ledger, save any report with its period and options, and have it emailed to you every week or month.
---

When no standard report shows exactly what you need, build it with the **Custom report**. Any report you run often,
standard or custom, can be saved with its settings, so it opens in one click, and emailed to you on a schedule.

## Build a custom report

The custom report adds up the ledger lines of a period the way you choose.

1. Open **All reports** and click **Custom report** (under Management).
2. Click **Period** and choose the **Report period**.
3. Click **View** and set the choices:

| Field | Choices |
| --- | --- |
| **Rows** | **Account**, **Account type**, **Customer or supplier**, **Project**, **Location** or **Class** |
| **Columns** | **The whole period**, **Each month** or **Each quarter** |
| **Figure** | **Normal balance**, **Debits**, **Credits** or **Debits less credits** |
| **Accounts** | **All**, or only **Assets**, **Liabilities**, **Equity**, **Income** or **Expenses** |

4. To narrow it further, click **Filter**: some **Accounts** (with their sub-accounts), a **Location**, **Class**,
   **Project** (or **With no** one) or a **Tag**.
5. Click **Run report**.

![A custom report of expenses by location, one column per month](shot:reports-custom)

Each row has a **Total**. Year-end closing entries are left out.

### Which figure to choose

- **Normal balance** shows each account the way it is usually read: assets and expenses as debits less credits;
  liabilities, equity and income as credits less debits. Adding those across different types makes no sense, so a
  total appears only when you choose one type in **Accounts**.
- **Debits**, **Credits** and **Debits less credits** always add up, whatever the accounts.

### Examples

| You want | Rows | Columns | Figure | Accounts |
| --- | --- | --- | --- | --- |
| Expenses of each branch, month by month | **Location** | **Each month** | **Normal balance** | **Expenses** |
| Income from each customer by quarter | **Customer or supplier** | **Each quarter** | **Normal balance** | **Income** |
| What each project spent and earned | **Project** | **The whole period** | **Debits less credits** | **All** |

You can compare a custom report with other periods (see
[Compare with other periods](guide:reports/running-reports#compare-with-other-periods)), and download or print it.

## Save a report

1. Run the report with the period and options you want, for example the AR ageing summary with 15-day periods.
2. Click **Export** at the top right, then **Save this report**. The **Saved and scheduled reports** page opens with the form filled in.
3. In **Name**, keep the report's name or type your own, for example "Weekly debtors".
4. Check **Report** and **Period**. For a report at a date the field reads **At the end of**.
5. In **Email it to me**, choose **Not sent**, **Every Monday** or **On the 1st of each month**.
6. Click **Save report**.

![The Saved and scheduled reports page with the form filled in from the profit and loss](shot:reports-save-from-report)

Under the form, "With the options shown on the report: …" lists in words what is kept with it, as the report says
it: for example "By customer, Item: Roasted coffee 1 kg, Salesperson: Hana" or "Accounts 6000 to 6999, Accounts with a
balance, Compared with another period". Every report that can be saved keeps the choices under **Filter**, such as the
**Name** and **Amount from** of "payments received from Abebe Trading over 10,000.00". A filter with very many
accounts or names may be too long to save: Evenbooks says "Too many choices to save with the report: choose fewer
accounts or names."

You can also save a report from scratch: go to **Reports › Saved reports**, choose the **Report** in the form, and fill
in the rest.

### Rolling or fixed periods

- A preset such as **Last month** or **This fiscal year to date** is **rolling**: each time you open the report (or it
  is emailed) it covers the period as it is that day. "A rolling period moves with the calendar."
- **Custom dates** fixes the period: fill in **From** and **To** (or **As at** for a report at a date).

### What can be saved

Profit and loss, balance sheet, trial balance, general ledger (for an account or with a filter), cash flow statement,
changes in equity, financial health, profit by location, class or project, the custom report, sales and purchases
analysis, AR and AP ageing, inventory valuation, stock movement, stock ageing, and the transaction lists (transaction
list by date, invoice list, open invoices, bill list, unpaid bills, payments received and payments made). Reports
with no **Save this report** under **Export**, such as the journal report, cannot be saved.

## Open a saved report

1. Go to **Reports › Saved reports**.
2. In **Your saved reports**, click the report's name.

The list shows each report's **Name**, **Report**, **Period** (with the dates it covers today) and **Emailed**: **No**,
or the schedule with the next date it will be sent.

## Scheduled emails

A report emailed **Every Monday** or **On the 1st of each month** arrives in your inbox with a link to the report. The
email carries no figures: you sign in to see them, so nothing about your books sits in an inbox.

Saved reports are your own: no one else in the company sees your list, and the emails go only to you. If your role
later stops you seeing reports, nothing is sent.

## Change or remove a saved report

1. Go to **Reports › Saved reports**.
2. In **Your saved reports**, click **Change** on the report's row. The form at the top, now **Change** and the
   report's name, opens with its settings.
3. Change the **Name**, the **Period** (or its dates) or **Email it to me**. The report and the options saved with it
   stay as they are; to change those, run the report again and save it as a new one.
4. Click **Save changes**. Click **Done** to go back to saving new reports.

A changed schedule takes effect at once: the **Emailed** column shows the next date it will be sent.

To remove a saved report, click **Remove** on its row. Removing a saved report does not change your books.

## Who can save reports

Everyone who can see reports: owners, admins, accountants, bookkeepers and viewers, and custom roles with **Reports:
see and export reports**.

## Related

- [Run a report](guide:reports/running-reports)
- [Financial statements](guide:reports/financial-statements)
- [Receivables and payables reports](guide:reports/receivables-and-payables)
- [Ledger reports](guide:reports/ledger-reports)
