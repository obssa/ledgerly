---
title: Statements and reminders
summary: Show customers what they owe with statements, send them by email, and remind them about overdue invoices by hand or automatically.
---

A statement lists a customer's invoices, payments and credits for a period and what they owe at the end. Reminders are
emails about a single invoice that is still owed. Together they are how you collect: a statement at the month end for
every customer with a balance, and a reminder a few days after an invoice falls due.

## Before you start

- Statements and reminders go by email, so give each customer an **Email** on their page. See
  [Customers](guide:sales/customers).
- For automatic reminders and interest on late payment, set them up in
  [Sales settings](guide:settings/sales-settings).

## One customer's statement

1. Open the customer from **Sales › Customers**.
2. Click **Statement**.
3. Choose the period at the top (the last 90 days to start with) and run it.

![A customer's statement with the balance brought forward, every movement and what they owe at the end](shot:sales-customer-statement)

The statement starts with the **Balance brought forward**, lists every invoice, payment and credit note with a running
balance, and ends with what the customer **Owes** at the end of the period. Click a number to open that document.
When an invoice carries the customer's own number (their order number), **Customer ref.** shows it beside **No.**.

- **Columns** lets you add columns such as the journal number, the open balance, the foreign amount,
  currency and rate, or who created each line.
- **Export** gives it as a CSV or an Excel file, and **Print** prints it or saves it as a PDF.
- **Filter** shows some lines only: a **Number**, a **Transaction type** (such as **Payments received**), **Words** or an
  **Amount from** and **to**. Each line keeps its running balance from the whole statement, and the balance brought
  forward and what is owed at the end stay the customer's own. A supplier's statement works the same way.

## Statements for many customers

Go to **Sales › Statements** to make statements for one customer or many at once, to print or email.

1. It starts at this month to date. For another period, click **Period** and choose it in **Statement period**.
2. Click **Statements**. In **Statement type**, choose the kind of statement (see below).
3. In **Customer**, choose one customer, or leave **All customers**.
4. In **Which customers**, choose **With a balance**, **Overdue** or **All customers**.
5. Click **Show statements**.

![The customer statements page with the period, type and customer choices and one statement per customer](shot:sales-statements)

Each customer's statement follows, with the amount due and an ageing at the end of the period (current, and how many
days overdue). **Open … statement** under each opens that customer's own statement. At most 100 statements are shown at
once: choose one customer, or **Overdue**, to see the rest.

| Statement type | What it shows |
| --- | --- |
| **Balance forward** | What was owed before the period, every transaction in it, and the balance at the end. |
| **Open item** | Only what is still owed at the end of the period, with days overdue. |
| **Transaction statement** | Every transaction of the period, without a balance brought forward. |

### Print statements

Click **Print**, and in your browser's print window choose your printer or **Save as PDF**. Each statement prints on its own page.

### Email statements

1. Show the statements you want to send, as above.
2. Type a **Message with the statements**.
3. Click **Email N statements** (the button counts the customers with an email address).

Each customer receives their own statement. The message after sending says how many were sent, and names customers who
have no email address. A statement sent a moment ago is not sent again.

> [!TIP]
> At each month end, choose **Last month**, **Balance forward** and **With a balance**, and email them all at once.

## Payment reminders

### Send a reminder by hand

1. Open a posted invoice that is still owed.
2. Click **More**, then **Reminders**.
3. Click **Send a reminder now**.

The customer receives an email about that invoice and what is still due. The pop-up lists every reminder sent, with
the time, whether it was **sent by hand** or **automatic**, and the address. An invoice gets at most one reminder in 24
hours.

To send a reminder that fits how late the invoice is (friendly, firm or final), or to see which customers to chase
first, use [Who to chase first](guide:reports/receivables-and-payables#who-to-chase-first) on the AR ageing.

### Send reminders automatically

1. Go to **Settings › Sales**.
2. Under **Payment reminders**, tick **Send reminders automatically**.
3. In **Days after the due date**, enter when reminders go, for example `7, 30` for a week and a month after the due
   date.
4. Click **Save sales settings**.

From then on, every posted invoice still owed gets a reminder on those days, to the customer's email. Each one is
recorded on the invoice as **automatic, 7 days after due**. See [Sales settings](guide:settings/sales-settings).

## Interest on late payment

If your terms allow you to charge interest on late payment, set the rate first: in **Settings › Sales**, under
**Interest on late payment**, enter the **Rate, % a year** and the **Income account** it goes to.

1. Open an overdue invoice and click **More**, then **Interest**. The pop-up shows the days, the rate, what is owed
   and the interest.
2. In **Up to**, choose the last day to charge (today or earlier).
3. Click **Charge interest**.

A new draft invoice to the same customer opens, for the interest only, with no tax. Nothing posts until you approve
it. The pop-up then lists the interest invoices charged, and the next charge starts where the last one ended. If you
void an interest invoice, its days can be charged again.

## What happens in your books

- Statements and reminders post nothing: they only show and send what is already in the books.
- An interest invoice posts when you approve it: debit Accounts receivable, credit the income account chosen for
  interest.

## Who can do what

- Seeing statements: anyone who can see customers (Owner, Admin, Accountant, Bookkeeper, Sales, Purchasing).
- Emailing statements, sending reminders and charging interest: anyone who can write invoices (Owner, Admin,
  Accountant, Bookkeeper, Sales).
- Turning on automatic reminders and setting the interest rate: Owner and Admin, in Settings.

In the shared demo, statements and reminders are not emailed.

## Related

- [Customers](guide:sales/customers)
- [Payments received](guide:sales/payments-received)
- [Receivables and payables reports](guide:reports/receivables-and-payables)
- [Sales settings](guide:settings/sales-settings)
