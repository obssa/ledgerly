---
title: Tax depreciation
summary: Give each fixed asset the depreciation rule the tax law allows, and see a year's tax depreciation beside the depreciation in your books.
---

Your books depreciate fixed assets the way IFRS for SMEs asks: over their useful life. The tax law often allows a
different rate. The **Tax depreciation** schedule shows, for a fiscal year, each asset's value for tax and the
depreciation the tax rule allows, beside the book figures, so you have what the profit tax return needs.

> [!NOTE]
> The schedule is beside the books: nothing posts. Your profit and loss and balance sheet always use the book
> depreciation.

## Before you start

- Your fixed assets are registered. See [Fixed assets](guide:accounting/fixed-assets).
- Your tax adviser has given you the tax rule for each kind of asset.

## Give an asset its tax rule

Each asset has a **For tax (a schedule beside the books: nothing posts)** section on its form. You fill it in when you
register the asset under **Accounting › Fixed assets › Register an asset**, or later when you edit it.

1. In **Tax depreciation**, choose:
   - **As in the books**: the tax schedule follows the asset's book rule. This is the default.
   - **Straight line**: the same amount each year.
   - **Reducing balance**: a percentage of the value left each year.
2. For straight line, enter **Over (months)**: how many months the tax law spreads the cost over.
3. For reducing balance, enter **Tax rate (%)**, as your tax adviser gives it.
4. For an asset brought in from your old books, enter **Allowed for tax before Evenbooks**: the tax depreciation
   already claimed before your books moved here.
5. Save the asset.

| Field | What to enter |
| --- | --- |
| **Tax depreciation** | The method the tax law uses for this asset. |
| **Over (months)** | Straight line only: the tax life, in months. |
| **Tax rate (%)** | Reducing balance only: the yearly rate, for example 20. |
| **Allowed for tax before Evenbooks** | Tax depreciation claimed before the conversion date. Leave empty for a new asset. |

## See the schedule

1. Go to **Tax › Tax depreciation**, or click **Tax depreciation** at the top of **Accounting › Fixed assets**.
2. The schedule opens on your current fiscal year. To see another year, type its last day in **Year ending** and click
   **Show**.

The line under the field confirms the year, for example "From 01/07/2026 to 30/06/2027. Each asset by its tax rule,
or its book rule when it has none."

![The tax depreciation schedule for the year, with each asset's tax and book figures](shot:tax-depreciation)

> [!TIP]
> A year ends on the last day of a month. If you type another day, the schedule shows the current fiscal year
> instead.

## Read the schedule

Each asset is one row; the coffee roaster in the demo company is **RST-01 Coffee roaster, 15 kg batch**.

| Column | What it shows |
| --- | --- |
| **Asset** | The asset's code and name, linked to the asset. A disposed asset shows the date it was disposed of. |
| **Tax rule** | The method with its months or rate. "as in the books" means the asset has no tax rule of its own. |
| **Tax value at start** | The written-down value for tax at the start of the year. |
| **Bought in the year** | The cost of an asset acquired during the year. |
| **Tax depreciation** | What the tax rule allows in the year. |
| **Tax value at end** | The written-down value for tax at the year end. |
| **Book depreciation** | The depreciation in your books for the year. |
| **Book value at end** | The carrying amount in your books at the year end. |
| **Difference** | The tax value less the book value at the year end. |

The **Total** row adds up every column.

## Using the figures

- On the profit tax return, the book depreciation in your profit is replaced by the **Tax depreciation** total. Your
  tax adviser makes this adjustment.
- The **Difference** column is what deferred tax is worked out from, where your accounts need it.

Evenbooks does not post either adjustment. If your accountant books deferred tax, they record it as a
[journal entry](guide:accounting/journal-entries).

## Who can see it

Everyone who can see the fixed asset register: owners, admins, accountants, bookkeepers, approvers and viewers. Only
owners, admins and accountants can register and edit assets, and so set their tax rules.

## Related

- [Fixed assets](guide:accounting/fixed-assets)
- [Close the books](guide:accounting/close-the-books)
- [Financial statements](guide:reports/financial-statements)
