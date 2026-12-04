---
title: Budgets
summary: Plan what you expect to earn and spend, account by account and month by month, and compare it with what happened.
---

A budget is your plan for a fiscal year: the income you expect and what you expect to spend, for each account and each
month. Set beside your real figures in the **Budget vs actuals** report, it shows early where the year is going better
or worse than planned. A budget posts nothing to your books.

## Before you start

- Anyone who can see reports can see budgets and Budget vs actuals.
- Creating, changing and deleting budgets needs an accountant, owner or admin.
- To budget by branch, department or job, set up your locations, classes or projects first. See
  [Tracking](guide:settings/tracking).

## See your budgets

Go to **Accounting › Budgets**.

| Column | What it shows |
| --- | --- |
| **Budget** | Its name. Click it to open the amounts |
| **Fiscal year** | The year it plans |
| **Subdivided by** | Location, Class or Project, or — when it is one budget for the whole company |
| **Income**, **Expenses** | The year's totals. Expenses include cost of sales |
| **Net income** | Income less expenses, in red when it is a loss |

Each row has buttons to **Edit** (or **View**) the budget, open its **Budget vs actuals**, and **Delete** it.

![The Budgets page with the New budget form and the demo company's budget for the year](shot:accounting-budgets)

The demo company has a budget for this fiscal year, with monthly sales of ETB 150,000.00, service income of
ETB 12,000.00, cost of goods sold of ETB 70,000.00, rent of ETB 25,000.00 and telephone and internet of ETB 3,500.00.

## Create a budget

1. In **New budget**, give it a **Name**, such as "Budget 2026/27". Each budget needs its own name.
2. Choose the **Fiscal year**. This year is chosen to begin with.
3. In **Subdivide by**, choose **Not subdivided** for one budget for the whole company, or **Location**, **Class** or
   **Project** to plan each of them separately.
4. In **Start from**, choose:
   - **Nothing (enter the amounts)**, to type every amount yourself;
   - **Actual figures of** last year, to start from what really happened, period for period;
   - **A copy of another budget**, then choose the **Budget to copy**. It must be subdivided the same way.
5. Click **Create budget**. The budget opens, ready for its amounts.

## Enter the amounts

The budget's page is a grid: a row for each income and expense account, a column for each period of the fiscal year,
and a **Total** for each row. The rows are grouped under **Income**, **Cost of sales** and **Expenses**, each with its
total, and **Net income** at the foot. The totals update as you type.

1. Type each amount in its period, as a positive number: income and expenses alike.
2. To repeat an amount through the year, type it in a period and click **Copy across** at the end of the row. The
   amount you last typed in the row is copied into every period after it. If you have typed nothing in the row since
   the page opened, its first amount is copied instead.
3. Tick **Only accounts with amounts** to hide the empty rows while you check your work.
4. Click **Save budget** at the foot.

![A budget's grid with a row per account and a column per period](shot:accounting-budget-grid)

What you type is kept in this browser until you save, so a closed tab does not lose your work. Saving replaces the
amounts of the budget (or of the location, class or project you are editing). An amount that is not a number with at
most two decimals is outlined in red, and the budget cannot be saved until it is corrected.

> [!TIP]
> If your company uses the Ethiopian calendar, the periods follow it, and the short thirteenth month, Pagume, shares
> a period with Nehase, so a year still has twelve columns.

### A subdivided budget

A budget subdivided by location, class or project is entered one of them at a time.

1. Choose the location, class or project in the box above the grid, and click **Show**.
2. Enter its amounts and click **Save budget**.
3. Choose the next one and repeat. Save before moving to another, because each has its own amounts.

If the company has no location, class or project of that kind yet, the page says so and links to add one.

## Compare with what happened

Click **Budget vs actuals** on the budget's page or beside it in the list. The report sets each account's budget for
the period beside its actual figure and the difference, so you can see where you are ahead or behind. For a subdivided
budget, it opens for the location, class or project you were looking at. See
[Running reports](guide:reports/running-reports).

## Rename or delete a budget

- **To rename it,** change the **Name** above the grid and click **Save budget**.
- **To delete it,** click **Delete** beside it in the list, then **Yes, delete**. Its amounts are gone; the audit log
  keeps its totals.

## What happens in your books

Nothing. A budget posts nothing to the books, and changing it changes no report except Budget vs actuals. Every change
is kept in the audit log.

## Related

- [Running reports](guide:reports/running-reports)
- [Tracking](guide:settings/tracking)
- [Chart of accounts](guide:accounting/chart-of-accounts)
