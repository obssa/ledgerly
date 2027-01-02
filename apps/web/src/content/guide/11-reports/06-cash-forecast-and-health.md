---
title: Cash forecast, financial health and budget vs actuals
summary: See your cash week by week for up to six months, read the key ratios of the business, and compare what happened with your budget.
---

Three reports help you look ahead and keep the business on course: the **Cash forecast** shows whether you will have
enough cash in the coming weeks, **Financial health** gives the main ratios at a glance, and **Budget vs actuals** sets
what happened beside what you planned.

## Cash forecast

Your cash week by week, from today, built from what is already in your books.

1. Go to **Reports › Cash forecast**.
2. Choose how far to look: **4 weeks**, **8 weeks**, **13 weeks** (the default) or **26 weeks**.

![The 13-week cash forecast, with money in, money out and cash at the end of each week](shot:reports-cash-forecast)

At the top you see the cash held now (all your bank, cash and mobile money accounts) and one of:

- **Stays above zero** in green, or
- **Below zero from the week of …** in red: the first week your cash would run out.

The first table has one row per week: **Money in**, **Money out**, **Net** and **Cash at the end**. Two tables below
break each week down:

| Money in, by week | Money out, by week |
| --- | --- |
| **From customers**: posted invoices still owed, by due date | **To suppliers**: posted bills still owed, by due date |
| **Cheques in**: post-dated cheques you hold | **Cheques out**: post-dated cheques you issued |
| **Recurring**: recurring journals and invoices on their dates | **Recurring**: recurring journals on their dates |
| **Sales orders**: confirmed orders not yet invoiced | **Purchase orders**: confirmed orders not yet billed |
| | **Scheduled payments**: supplier payments you have planned |

Amounts already overdue are counted in the first week, and a note says how much: "Overdue, counted in the first week:
… from customers, … to suppliers."

### How the forecast is worked out

- Amounts a journal entry put on a customer's or supplier's account as owed count with the invoices and bills, by
  their due date. Credits and advances not applied are left out: the forecast shows the bills in full until a credit
  is applied to them.
- Invoices and bills count by their due date. A recurring invoice counts by the customer's payment terms after each date.
- Confirmed sales and purchase orders count for what is not yet on a posted invoice or bill, by the date wanted plus the
  customer's or supplier's terms.
- A bill with a scheduled payment goes out on the planned day instead of its due date.
- Drafts are not counted.

> [!TIP]
> If the forecast goes below zero, look at the week it happens: chase the invoices due before it (see the
> [AR ageing](guide:reports/receivables-and-payables)), or move a supplier payment with
> [scheduled payments](guide:purchases/pay-suppliers).

## Financial health

Seven measures of the business for a period, each with the figures it is worked out from.

1. Go to **Reports › Financial health**.
2. Click **Period**, choose the **Report period** and click **Run report**.

![The financial health report with its seven ratio cards](shot:reports-financial-health)

| Measure | What it tells you | How it is worked out |
| --- | --- | --- |
| **Current ratio** | Can you pay what falls due soon? Above 1 means current assets cover current liabilities. | Current assets ÷ current liabilities |
| **Quick ratio** | The same without counting on selling stock. | (Current assets − inventory) ÷ current liabilities |
| **Cash runway** | How many months your cash lasts at the recent rate of spending. | Cash ÷ average monthly outflow over the last 3 months |
| **Days sales outstanding** | How long customers take to pay, on average. | Receivables ÷ credit sales × days in the period |
| **Days payable outstanding** | How long you take to pay suppliers. | Payables ÷ purchases × days in the period |
| **Gross margin** | What is left of each birr of sales after the cost of what you sold. | Gross profit ÷ revenue |
| **Net margin** | What is left after all costs. | Net profit ÷ revenue |

Balances are taken at the end of the period; margins, days sales outstanding and days payable outstanding are over the
whole period. "Current" means everything except fixed assets and loans. A measure with nothing to divide by shows a
dash, and if cash did not fall over the last three months, the runway card says so.

This report can be saved and scheduled, downloaded as CSV or Excel (each measure with the figures it is worked out
from), and printed.

## Budget vs actuals

Each income and expense account's actual figure beside its budget. Make a budget first: see
[Budgets](guide:accounting/budgets).

1. Go to **Reports › Budget vs actuals**.
2. Click **Budget**, and in the **Budget** list choose the budget (the demo company has a budget for its fiscal year).
3. In **From** and **To**, choose the budget periods to cover, for example the first to the fifth month.
4. Click **View**. If the budget is split by location, class or project, choose one, or keep **All locations** (or **All classes**,
   **All projects**).
5. Tick **By month** for a column group per month; leave it clear for the total only.
6. To see some accounts only, or one tag, click **Filter** and choose them in **Account** (tick **With their
   sub-accounts** for the accounts under them) or **Tag**.
7. Click **Run report**.

![Budget vs actuals with the actual, budget, amount over budget and percentage for each account](shot:reports-budget-vs-actuals)

Accounts are grouped under **Income**, **Cost of sales** and **Expenses**. For each, four figures:

| Figure | What it means |
| --- | --- |
| **Actual** | What the ledger shows, on the accrual basis as in the profit and loss. |
| **Budget** | What you planned. |
| **Over budget** | Actual less budget. On income, above zero means you earned more than planned; on expenses, that you spent more. |
| **% of budget** | Actual as a percentage of the budget. |

With no budget yet, the report says "There is no budget yet" with a link to **Make a budget**. Click **Budgets** at the
top to change the budget.

## Who can see these reports

Everyone who can see reports: owners, admins, accountants, bookkeepers and viewers. Making and changing budgets is for
owners, admins and accountants.

## Related

- [Run a report](guide:reports/running-reports)
- [Budgets](guide:accounting/budgets)
- [Post-dated cheques](guide:banking/post-dated-cheques)
- [Recurring invoices](guide:sales/recurring-invoices)
