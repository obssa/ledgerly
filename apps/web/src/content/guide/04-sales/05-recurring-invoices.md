---
title: Recurring invoices
summary: Bill the same customer the same lines every week, month, quarter or year, as drafts to check or posted automatically.
---

A recurring invoice makes an ordinary invoice for you on a schedule: a monthly coffee supply to a hotel, a yearly
service contract, a weekly delivery. You set it up once from an existing invoice, and Evenbooks makes each new invoice
on its date, dated that day and due by the customer's terms.

## Before you start

- Create one invoice the way every repeat should look, with the right customer, lines, prices and notes. It can be a
  draft or posted. See [Create and send invoices](guide:sales/invoices).
- Decide whether each new invoice should be posted at once or left as a draft for someone to check.

## Set up a recurring invoice

1. Open the invoice you want to repeat from **Sales › Invoices**.
2. On the right, click **Repeat this invoice** to open it.
3. In **Every**, choose **Week**, **Month**, **Quarter** or **Year**.
4. In **First on**, choose the date of the first new invoice. It is today or later.
5. In **Until**, choose the last date, or leave it empty to repeat until you pause it.
6. In **Name**, give it a name you will recognise, for example "Monthly retainer" or "Sheger Grand Hotel, monthly
   supply".
7. If you can post invoices, tick **Post each invoice (otherwise a draft to check and approve)** to post them
   automatically.
8. Click **Repeat it**. The **Recurring invoices** list opens.

![An invoice with the Repeat this invoice panel open, showing Every, First on, Until and Name](shot:sales-invoice-repeat)

Each new invoice copies the customer, lines and notes as they are when you set it up. Later changes to the original
invoice do not change the recurring invoice.

> [!NOTE]
> Only an invoice is repeated, not a credit note. A void invoice has no **Repeat this invoice** panel.

## The recurring invoice list

Go to **Sales › Recurring invoices**. The next to come is first.

![The recurring invoices list with each schedule's customer, frequency, next date and what it makes](shot:sales-recurring-invoices)

| Column | What it shows |
| --- | --- |
| **Name** | The name you gave it. A paused one shows **(paused)**; if it paused because of a problem, the reason is shown in red under the name. |
| **Customer** | Who is billed. |
| **Every** | **Week**, **Month**, **Quarter** or **Year**. |
| **Next** | The date of the next invoice. |
| **Until** | The last date, if any. |
| **Makes** | **Posted invoices** or **Drafts**. |
| **Made** | How many invoices it has made so far. |

## Pause, resume or make what is due now

The buttons on each row:

- **Make what's due**: makes, now, every invoice whose date has come. Useful on the day you set it up, or after a
  pause. If nothing is due yet, the row says when the next one is.
- **Pause**: stops it. Nothing is made while it is paused.
- **Resume**: starts a paused one again. The row says the next date.

Evenbooks also makes the invoices on its own: it checks every hour for schedules that have come due. If dates were
missed, it catches up. After the **Until** date it stops.

## When a recurring invoice pauses by itself

If an invoice cannot be made or posted on its date (for example the period is closed, or something on the invoice no
longer checks out), the recurring invoice pauses and shows the reason under its name. Put the problem right,
then click **Resume** and, if dates were missed, **Make what's due**.

> [!IMPORTANT]
> Each invoice is made as the person who set up the schedule or last resumed it, with their rights. If that person
> can no longer post invoices (their role changed, or they left the team), posted schedules pause. Ask someone who can
> post to resume them.

## What happens in your books

Setting up, pausing and resuming post nothing. Each invoice the schedule makes is an ordinary invoice:

- **Drafts** post nothing until someone approves them in **Sales › Invoices**.
- **Posted invoices** post when they are made: debit Accounts receivable, credit Sales (or the line's income account)
  and VAT payable, exactly like an invoice you approve by hand.

Each new invoice is numbered in the usual sequence and can be emailed, shared by WhatsApp or corrected like any other.

## Who can do what

- Setting up, pausing, resuming and making what is due: anyone whose role can write invoices (Owner, Admin, Accountant,
  Bookkeeper, Sales).
- Choosing **Post each invoice**: only a role that can also post invoices (Owner, Admin, Accountant). Bookkeeper and
  Sales make drafts for someone to approve.

## Related

- [Create and send invoices](guide:sales/invoices)
- [Statements and reminders](guide:sales/statements-and-reminders)
- [Recurring journals](guide:accounting/recurring-journals)
