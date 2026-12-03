---
title: Receivables and payables reports
summary: See who owes you and whom you owe, by how late it is, with the AR and AP ageing, open invoices and unpaid bills.
---

These reports answer two everyday questions: which customers owe you money and how late are they, and which suppliers
you owe and when it is due. Use them each week to decide whom to chase and whom to pay.

## AR ageing summary

What each customer owes, spread by how late it is.

1. Go to **Reports › AR ageing summary**.
2. In **Days late counted at**, keep **Today** or choose another date, and click **Run report**.

![The AR ageing summary, one row per customer, with what is current and what is overdue](shot:reports-ar-ageing)

Each customer is one row. The columns are the ageing periods: **Current** (not yet due), then **1–30 days**,
**31–60 days**, **61–90 days** and **Over 90 days** late. **Credit not used** is a credit note or payment the customer
has not yet applied, and **Owes** is their balance.

The total equals Accounts receivable in the trial balance. Amounts in another currency are shown in birr, each invoice
at its own rate.

### Change the ageing periods

1. In **Days per ageing period**, enter the length of each period, from 1 to 365 days (30 by default).
2. In **Number of periods**, enter how many, from 2 to 12 (4 by default).
3. Click **Run report**.

For example, 15 days and 6 periods gives Current, 1–15, 16–30, 31–45, 46–60, 61–75 and Over 75 days.

> [!TIP]
> Compare with **A month earlier** to see whether a customer's overdue amount is growing or shrinking.

## AR ageing detail

Every open invoice behind the summary.

1. On the AR ageing report, click **Detail** (beside **Summary**).
2. Choose the date and periods as for the summary, and click **Run report**.

Rows are grouped by ageing period. Each shows the **Date**, **Transaction type**, **No.**, **Name**, **Due date**,
**Past due (days)**, **Amount** and **Open balance**, and for a document in another currency its **Foreign open
balance** and **Currency**. When the rows are grouped by customer, click a customer's name to open their statement.

To change what you see, open **Customize: columns and grouping**:

1. Tick the columns to show. Others available include **Reference**, **Memo**, **Ageing period**, **Exchange rate**,
   **Location**, **Created by** and **Posted by**.
2. In **Group by**, choose **Ageing period** or **Customer or supplier**.
3. Click **Apply**. Use the arrows under **Column order** to move a column left or right, or **Back to the standard
   columns** to start again.

## AP ageing summary and detail

The same reports for what you owe suppliers. Go to **Reports › AP ageing summary**, and click **Detail** for the bills
one by one.

The columns read **Advances** (payments made in advance and supplier credits not yet used) and **We owe**. The total
equals Accounts payable in the trial balance.

![The AP ageing detail, every open bill grouped by how late it is](shot:reports-ap-ageing-detail)

## Open invoices

Every invoice not yet fully paid, grouped by customer.

1. Open **All reports** and click **Open invoices** (under Transactions).
2. It opens on **All dates**. Narrow the **Report period** if you want, and click **Run report**.

Each row shows the date, type, number, customer, due date, days past due, amount and open balance, with a subtotal per
customer. Click a number to open the invoice.

## Unpaid bills

Every bill not yet fully paid, grouped by supplier, with the supplier's own bill number in **Supplier or customer
ref.** Open **All reports** and click **Unpaid bills**. It works like open invoices.

> [!NOTE]
> **Open invoices** and **Unpaid bills** list documents by their date in the period you choose. The ageing reports
> show balances at a date and include credits not yet used, so use the ageing to reconcile with the trial balance.

## Customize, sort and group the lists

Open invoices, unpaid bills and the other transaction lists have **Customize: columns, sort and grouping**:

| Setting | Choices |
| --- | --- |
| Columns | Tick any column; the order is set with the arrows under **Column order**. |
| **Sort by** | Any column, **Ascending** or **Descending**. You can also click a column heading. |
| **Group by** | **No grouping**, **Customer or supplier**, **Transaction type**, **Month** or **Status**. |

Click **Apply**. A list shows at most 5,000 transactions; for more, choose a shorter period.

## Using these reports

- **To chase customers**: run the AR ageing summary, then open a customer's statement and send it. See
  [Statements and reminders](guide:sales/statements-and-reminders).
- **To plan payments**: run unpaid bills grouped by supplier, or sort by **Due date**. See
  [Pay suppliers](guide:purchases/pay-suppliers).
- **To check your books**: at the month end, the AR and AP ageing totals should match Accounts receivable and Accounts
  payable in the [trial balance](guide:reports/ledger-reports).

## Related

- [Run a report](guide:reports/running-reports)
- [Statements and reminders](guide:sales/statements-and-reminders)
- [Supplier statements](guide:purchases/supplier-statements)
- [Cash forecast and financial health](guide:reports/cash-forecast-and-health)
