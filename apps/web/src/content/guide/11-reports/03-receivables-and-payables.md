---
title: Receivables and payables reports
summary: See who owes you and whom you owe, by how late it is, with the AR and AP ageing, open invoices and unpaid bills.
---

These reports answer two everyday questions: which customers owe you money and how late are they, and which suppliers
you owe and when it is due. Use them each week to decide whom to chase and whom to pay.

## AR ageing summary

What each customer owes, spread by how late it is.

1. Go to **Reports › AR ageing summary**.
2. It counts the days late at **Today**. For another date, click **As of**, choose it in **Days late counted at** and
   click **Run report**.

![The AR ageing summary, one row per customer, with what is current and what is overdue](shot:reports-ar-ageing)

Each customer is one row. The columns are the ageing periods: **Current** (not yet due), then **1–30 days**,
**31–60 days**, **61–90 days** and **Over 90 days** late. **Not applied** is the credit notes and payments the
customer has not yet applied to an invoice. **Owes** is their balance.

Click an amount to open the detail for that customer and that period: the invoices listed add up to the amount you
clicked. Click a customer's **Owes** to see everything behind their balance.

A journal line on Accounts receivable for a customer counts as well: one that raises what they owe is aged by its due
date (the journal's date when it has none) with the invoices, and one that lowers it is in **Not applied**. In the
detail it is type **Journal**, with its journal number.

A revaluation of foreign balances dated on the report's date shows in **Unrealised exchange difference**: the
invoices keep their own rates, and the revaluation restates them for that day only (it is reversed the next day). See
[Currencies and revaluation](guide:accounting/currencies-and-revaluation).

When a customer's balance holds anything else that is not an invoice, a credit or a journal's open item, it shows in
**Other ledger movement**, and the [payables and receivables check](#payables-and-receivables-check) explains it.
Each of these two columns appears only when some customer has an amount in it.

The report is as at the date you choose: a payment, credit note, write-off or void counts from its own date, so a
past date shows what was open on that day.

### Does it agree with the trial balance?

The line at the foot of the report answers it, for example: "Trade receivables in the ledger 1,234,500.00. This report
1,234,500.00. No difference." It is Accounts receivable in the trial balance at the report's date, every line on it
counted, set against the report's total.

When it says **Differs**, or when part of the total is other ledger movement, click **payables and receivables check**
in the line: it names the customer and the lines behind it. A line on the account with no customer is the usual cause.
The line is not shown when the report is filtered (by class or location, or with **Filter**), or narrowed to one customer
or column.

Amounts in another currency are shown in birr, each invoice at its own rate. An invoice paid in parts clears to the
cent: each part comes off at the invoice's rate, and the part that pays it off takes exactly what is left of it in
birr, so any cent of rounding goes to exchange gains and losses with that last part. The open balance in birr of a
partly paid invoice is what is still on Accounts receivable for it, so the report and the trial balance agree to the
cent.

### Filter the ageing

Click **Filter** to narrow the summary or the detail:

- **Name**: one or more customers. Their totals stay their whole balance.
- **Number**: one invoice, by its whole number or by the customer's own number on it. **INV-0012**, invoiced for
  1,050.00 with 50.00 paid and a 100.00 credit note applied, shows 900.00 in the column for how late it is.
- **Their reference**: the customer's own number, anywhere in it.
- **Currency**: the invoices in one currency, such as **USD**.
- **Location** or **Class**, when your company uses them.

Narrowed by number, reference or currency, a customer's total is what those invoices come to, not their whole
balance.

### Change the ageing periods

1. Click **View**. In **Days per ageing period**, enter the length of each period, from 1 to 365 days (30 by default).
2. In **Number of periods**, enter how many, from 2 to 12 (4 by default).
3. Click **Run report**.

For example, 15 days and 6 periods gives Current, 1–15, 16–30, 31–45, 46–60, 61–75 and Over 75 days.

> [!TIP]
> Compare with **A month earlier** to see whether a customer's overdue amount is growing or shrinking.

## AR ageing detail

Every open invoice behind the summary.

1. On the AR ageing report, click **Detail** (beside **Summary**).
2. Choose the date and periods as for the summary, and click **Run report**.

Rows are grouped by ageing period, then **Not applied** lists each credit note and payment not yet applied, then
**Unrealised exchange difference** and **Other ledger movement** (if any) show the rest of each customer's balance. Each row shows the **Date**, **Transaction type**, **No.**, **Name**, **Due date**,
**Past due (days)**, **Amount** and **Open balance**, and for a document in another currency its **Foreign open
balance** and **Currency**. When an item carries the customer's own number, **Reference** shows it beside **No.**. Click a number to open the invoice, credit note or payment. When the rows are grouped by
customer, click a customer's name to open their statement.

To change what you see, click **Columns**:

1. Tick the columns to show. Others available include **Memo**, **Ageing period**, **Exchange rate**,
   **Location**, **Created by** and **Posted by**.
2. In **Group by**, choose **Ageing period** or **Customer or supplier**.
3. Click **Apply**. Use the arrows under **Column order** to move a column left or right, or **Back to the standard
   columns** to start again.

## Who to chase first

While [the assistant](guide:help/the-assistant) is on, the AR ageing has a third view, **Who to chase first**, for
anyone who can see invoices. It lists the customers with overdue invoices, the most pressing first, and proposes the
next step for each. **Who to chase first** under **Needs attention** on the Overview opens it too.

The order is the amount overdue times how many days the oldest invoice is late. A customer counts half as much again
when they are paying at least 15 days later than they usually do (from at least three invoices paid in the last
year), and half as much when they were sent a reminder or a statement in the last seven days. Amounts are in your
base currency. Up to 25 customers are shown.

Each customer shows what is overdue, the oldest invoice and how late it is, how late they usually pay, and when they
were last sent a reminder or a statement. Then the next step:

| Next step | When |
| --- | --- |
| **Apply their credit first** | They hold a credit note not yet applied, which may settle part of what is overdue |
| **Give them until…** | They were sent a reminder or a statement in the last seven days |
| **Email a statement** | They have more than one overdue invoice and an email address: one message lists them all |
| **Send a reminder** | They have one overdue invoice and an email address |
| **Send by WhatsApp** | There is no email address, and the phone number is an international mobile number (starting with +) |
| **Call them** or **add a contact** | There is neither |

The reminder's words follow how late the oldest invoice is:

| Stage | Days late | What it says |
| --- | --- | --- |
| **Friendly** | Up to 30 | The usual reminder: what is still owed and when it was due |
| **Firm** | 31 to 60 | That it is overdue, and asks for payment this week or a date |
| **Final** | Over 60 | Asks for payment within seven days or a call to agree a date, and says further orders may be held until it is settled |

Open **The reminder** or **The WhatsApp message** to read the words before anything goes. **Send this reminder** emails
that invoice's reminder in those words, as **Reminders** on the invoice does. **Email a statement** sends an open-item
statement to the customer's email. **Open in WhatsApp** opens WhatsApp with the message written, for you to send from
your phone or computer. Each is recorded as it is when sent from the invoice or from Statements. Sending needs a role
that can create invoices; other roles see the list without the words and buttons.

> [!NOTE]
> Nothing is sent until you press a button, and nothing is ever sent automatically from this list. The final stage
> mentions holding orders, not legal steps or charges: those are your decision.

## AP ageing summary and detail

The same reports for what you owe suppliers. Go to **Reports › AP ageing summary**, and click **Detail** for the bills
one by one.

**Not applied** is the payments made in advance and supplier credits not yet applied to a bill, and the last column
reads **We owe**. The line at the foot sets the total against Accounts payable in the trial balance: "Trade payables in
the ledger … This report … No difference." A bill in another currency paid in parts clears to the cent the same way:
the last part books any cent of rounding to exchange gains and losses.
**Filter** works as on the AR ageing: for example, type **R-100** in **Their reference** to see the bill with the
supplier's number R-100 and what is still owed on it.

![The AP ageing detail, every open bill grouped by how late it is](shot:reports-ap-ageing-detail)

## Open invoices

Every invoice not yet fully paid, grouped by customer.

1. Open **All reports** and click **Open invoices** (under Transactions).
2. It opens on **All dates**. Click **Period** to narrow it if you want. To see one customer's, or only invoices over
   an amount, click **Filter** and choose a **Name** or type an **Amount from** (see
   [Filter a report](guide:reports/running-reports#filter-a-report)).
3. Click **Run report**.

Each row shows the date, type, number, customer, due date, days past due, amount and open balance, with a subtotal per
customer. Click a number to open the invoice.

## Unpaid bills

Every bill not yet fully paid, grouped by supplier, with the supplier's own bill number in **Supplier or customer
ref.** Open **All reports** and click **Unpaid bills**. It works like open invoices.

> [!NOTE]
> **Open invoices** and **Unpaid bills** list documents by their date in the period you choose. The ageing reports
> show balances at a date and include credits not yet applied, so use the ageing to reconcile with the trial balance.

## Payables and receivables check

Does Accounts receivable (and Accounts payable) agree with the open items behind it?

1. Open **All reports** and click **Payables and receivables check** (under Ledger and trial balance).
2. Click **As of**, choose the date and click **Run report**.

For each account the report shows the balance in the ledger, the open items (what is owed less credits not applied)
and the difference. A revaluation of foreign balances dated on the report's date is shown on its own row,
**Unrealised exchange difference**: it is in the ledger but in no open item, and it is not a difference. When they
differ the report lists:

- each customer or supplier whose balance differs from their open items;
- credits applied with no exchange difference (below);
- lines on the account with no customer or supplier, such as a journal entry. Click the journal number to open it;
- sub-accounts under the account that hold a balance.

An invoice or bill in another currency paid in parts is not a difference: the part that pays it off clears what is
left of it to the cent and books the rounding to exchange gains and losses. One paid off in parts before this was done
may have left a cent on its customer's or supplier's balance, and the check lists that name. Past payments are not
changed.

### Credits applied with no exchange difference

A credit note or supplier credit in another currency that settles an invoice or bill entered at another rate books
the exchange difference as it is applied, so the balance and the open items keep agreeing. A credit applied before
this was done booked none, and its customer's or supplier's balance differs by that much. The check lists each one: the
day it was applied, the credit and the invoice or bill, the amount, both rates, the gain or loss, and the day it would
be posted.

1. Check the row: the rates are the credit's and the invoice's (or bill's), as they were entered.
2. Click **Post the difference**.

It is posted as a journal entry to exchange gains and losses, dated the day the credit was applied, or the first open
day when the books are closed for that day. Nothing is posted until you click, and each click is kept in the audit
log. Un-applying the credit later reverses that entry with it. Owners, admins and accountants can post it; anyone
else sees the row with "An owner or accountant can post it".

How to clear each finding:

| Finding | What to do |
| --- | --- |
| A sub-account holds a balance | Click **Move to Accounts payable** (or **receivable**) on its row, choose the supplier or customer and move it. See [Move a balance to Accounts payable or receivable](guide:accounting/chart-of-accounts#move-a-balance-to-accounts-payable-or-receivable) |
| A line with no customer or supplier | Open the journal and edit it: choose the name on the line. See [Entries on Accounts payable or receivable](guide:accounting/journal-entries#entries-on-accounts-payable-or-receivable) |
| A credit applied with no exchange difference | Click **Post the difference** on its row (see above) |
| A name's balance differs from their open items | Open their statement and compare it with the lines listed; an entry made before open items were kept is usually the cause. Ask your accountant before correcting it |

The report itself only shows; it changes nothing. It is also an item of the month-end checklist (see
[Close the books](guide:accounting/close-the-books)). It has **Export** and **Print**, like the other
reports.

## The same balance everywhere

The supplier and customer lists, each one's page, the statements, the credit limit and these reports read the same
open items, so they agree: **Owes** (or **We owe**) is what is open on invoices or bills, **Not applied** is what is
waiting to be used, and the balance is one less the other. When you have not searched, the foot of the customer list
(and the supplier list) sets every balance, archived names included, against Accounts receivable (or payable) in the
ledger today, in the same one line as the aged reports. See [Customers](guide:sales/customers#the-customer-list) and
[Suppliers](guide:purchases/suppliers#the-supplier-list).

## Customize, sort and group the lists

Open invoices, unpaid bills and the other transaction lists have a **Columns** button. Its panel sets:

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
