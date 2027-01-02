---
title: Sales, purchases and stock reports
summary: Analyse sales and purchases, list invoices, bills and payments, value your stock, find slow-moving items, and see profit by branch, project or tag.
---

These reports look at the business from the trading side: what you sold and to whom, what you bought, what your stock
is worth and which items no longer sell. Most are under **All reports** on any report page; you can also find them with
<kbd>Ctrl</kbd> <kbd>K</kbd>.

## Sales analysis

Your sales for a period, grouped the way you choose. Credit notes are taken off, and everything is in birr.

1. Open **All reports** and click **Sales analysis** (under Customers and suppliers).
2. Click **Period** and choose the **Report period**.
3. Click **View**, and in **By** choose **Customer**, **Product/service**, **Month** or **Salesperson**.
4. Click **Run report**.

![Sales analysis by customer for the fiscal year to date, with each customer's share](shot:reports-sales-analysis)

Each row shows the number of **Documents**, the **Amount**, the **Tax** and the **Share** of the total.
By product or service, you also see the **Quantity** sold and the **Average price**. Compare with other periods, except
by month (the months are already side by side).

Click an **Amount** or **Tax** to list the documents behind that row under the report, with their total. Click an
amount in that list to open the document, or **Close** to put the list away.

Click **Filter** to narrow it: **Name** (one or more customers), **Number** (one document), **Item**, **Salesperson**,
**Location** or **Class**. For example, by **Customer** with **Item: Roasted coffee 1 kg** and **Salesperson: Hana**,
each customer's row is what Hana sold them of that coffee. With an item or a salesperson chosen, a customer's name no
longer opens their invoice list, which would show all their invoices.

## Purchases analysis

The same for what you bought: open **All reports** and click **Purchases analysis**. Under **View**, in **By**, choose **Supplier**,
**Product/service** or **Month**. **Filter** has **Name**, **Number**, **Item**, **Location** and **Class**.

## Invoice and bill lists

| Report | What it lists | Opens on |
| --- | --- | --- |
| **Invoice list** | Every invoice dated in the period, with its due date, amount, open balance and status. | This fiscal year to date |
| **Bill list** | Every bill dated in the period, with the supplier's bill number. | This fiscal year to date |
| **Open invoices** | Invoices not yet fully paid, by customer. | All dates |
| **Unpaid bills** | Bills not yet fully paid, by supplier. | All dates |

On the invoice and bill lists, **Status** narrows the list: **All but void** (the default), **Open**, **Overdue**,
**Paid**, **Draft or awaiting approval** or **Void**. **Filter** narrows any of the four further: a **Number**, the
customer's or supplier's own number in **Their reference** (a supplier's bill number such as R-100), one or more
customers or suppliers in **Name**, an **Account** on the lines, words in the notes or lines, **Amount from** and
**to** (the total in your currency), a **Currency**, a location, class, project or tag, or who entered it. See
[Filter a report](guide:reports/running-reports#filter-a-report). Open invoices and unpaid bills are described in
[Receivables and payables reports](guide:reports/receivables-and-payables).

## Payments received and payments made

Every payment in the period (it opens on **This month**), with the **Method**, the **Account** the money went into or
came out of, the **Amount** and what it was **Applied to**. Payments made also show **Applied to (their nos.)**: the
suppliers' own bill numbers. Open **All reports** and click **Payments received** or **Payments made**.

To narrow the list, click **Filter**: the payment's reference in **Number**, the bill or invoice it paid in **Their
reference**, one or more customers or suppliers in **Name**, the bank or cash **Account**, **Amount from** and **to**,
a **Currency**, a **Payment method** or who entered it. For example, for the payments received from Abebe Trading over
10,000.00, choose **Abebe Trading** in **Name**, type **10,000.00** in **Amount from** and click **Run report**.

> [!TIP]
> All these lists have a **Columns** button. Add **TIN**, **Amount before tax** and **Tax** to the
> invoice list for a quick sales register.

## Inventory valuation

What your stock is worth at a date, at cost.

1. Open **All reports** and click **Inventory valuation** (under Inventory and assets).
2. Click **As of**, choose the date and click **Run report**.

![The inventory valuation, each product by warehouse with its quantity, average cost and value](shot:reports-inventory-valuation)

Each product in each warehouse shows its **Quantity**, **Average cost** and **Value**. The total is set against the
**Inventory account in the ledger**. If they differ, Evenbooks warns you: "The inventory account differs from the stock
by …: a journal entry was posted to it directly. Correct it with a stock adjustment."

Click a **Value** to open the item's bin card in that warehouse up to the date: its last line, **At the end of the
period**, is the value you clicked.

Click **Filter** and choose an **Item** or a **Warehouse** to see one. For example, **Warehouse: Main store** with 20
bags of Roasted coffee 1 kg at 50.00 shows a value of 1,000.00. Narrowed this way, the stock is not set against the
inventory account, so no difference is shown.

## Stock movement

How much of each product came in, went out and was sold in a period.

1. Open **All reports** and click **Stock movement**.
2. Choose the **Report period**. To see one warehouse (the demo company has Bole roastery and Hawassa shop) or one
   product, click **Filter** and choose a **Warehouse** or an **Item**. Click **Run report**.

Each product shows **Opening**, **In**, **Out**, **Sold**, **Closing** and **Closing value**. With **All warehouses**,
transfers between your own warehouses are left out.

When the report is for one warehouse (or you have only one), click the value under **Opening** to open the item's bin
card for the period, which is brought forward from that value.

## Stock ageing

Which stock is selling and which is not, by the days since each item last sold.

1. Open **All reports** and click **Stock ageing (slow-moving)**.
2. Choose **As of** and, if you want, click **Filter** and choose a **Warehouse** or an **Item**. Click **Run report**.

Cards at the top show the value in each band: **Sold in the last 30 days**, **31 to 90 days**, **91 to 180 days**
(slow-moving), **Over 180 days** (dead stock) and **Never sold** (dead stock). Below, each product shows **On hand**,
**Value**, **Last sold**, **Last received**, **Days since sale** and its **Band**. When the report is for one warehouse
(or you have only one), click a **Value** to open the item's bin card up to the date.

![Stock ageing with the value in each band and the products that have not sold](shot:reports-stock-ageing)

## Profit by location, class or project

Your profit and loss split by branch, class or project.

1. Open **All reports** and click **Profit by location, class or project** (under Management).
2. Click **Period** and choose the period. Click **View**, choose **Location**, **Class** or **Project** in **By**, and
   click **Run report**.

Each row shows **Income**, **Cost of sales**, **Expenses**, **Profit** and **Margin**. Lines with no location (or class,
or project) appear as not tagged, so the total is the profit and loss of the period. Click a name to open the profit and
loss of that location, class or project alone. **Filter** narrows it to some **Accounts** (with their sub-accounts), a
**Location**, **Class**, **Project** or **Tag**.

## Profit by tag

Income and expenses by the tags you put on invoices, bills, expenses and journal entries.

1. Open **All reports** and click **Profit by tag**.
2. Click **Period**, choose the period and click **Run report**.

Each tag shows the accounts it touched and the amount on each. A transaction with two tags counts under each. With no
tags yet, the report says so; click **Manage tags** to add them. See [Tags](guide:accounting/tags). **Filter** narrows
it to some **Accounts**, a **Location**, **Class**, **Project** or one **Tag**.

## Foreign exchange gains and losses

For companies that trade in other currencies (the demo company sells to Hamburg Kaffee Import GmbH in US dollars):

- **Realized gains and losses** (under Foreign currency): every gain or loss booked when money moved in the period,
  with the **Currency**, **Foreign amount**, **Exchange rate** and **Gain or loss**. A gain is positive, a loss negative.
  **Filter** narrows it by **Number**, **Transaction type**, **Words** or **Amount**; the total is of the lines shown.
- **Unrealized gains and losses**: what each open foreign balance (a bank balance, an unpaid invoice or bill) would gain
  or lose at the rate of the date you choose. Nothing is booked by this report; click **Revalue foreign balances** to
  book it. See [Currencies and revaluation](guide:accounting/currencies-and-revaluation).

## Export and save

Every report on this page has **Export** (**Download CSV** and **Download Excel**) and **Print**, with its filters.
The analysis reports, the lists, inventory valuation, stock movement, stock ageing and profit by location, class or
project can also be saved and scheduled. See [Custom and saved reports](guide:reports/custom-and-saved-reports).

## Related

- [Run a report](guide:reports/running-reports)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
- [Tracking](guide:settings/tracking)
- [Tags](guide:accounting/tags)
