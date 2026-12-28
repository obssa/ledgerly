---
title: Sales settings
summary: How your invoices, quotes and sales orders look, their terms and conditions, how customers pay you, delivery notes for orders delivered in parts, automatic payment reminders, interest on late payment, payment terms and your payment methods.
---

**Settings › Sales** decides what customers see on an invoice, quote or sales order and what happens when they pay late:
the accent colour, the payment details printed on invoices, the terms and conditions for each kind of document, a footer line, whether sales orders are delivered in parts with delivery
notes, automatic reminders and interest on late payment. It also holds the **Terms** list (Net 30, Due end of month),
which sets the due dates of both invoices and bills, and your **Payment methods**, which every payment uses.

## Before you start

- Only an **owner** or **admin** can change these settings. Everyone else can read them.
- To fill in the payment details in one click, first add your bank or mobile money account, with its details, under
  **Banking**. See [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

![The Sales settings page with the invoice template, payment reminders and interest on late payment](shot:settings-sales)

## Set up your documents

Invoices, credit notes, quotes and sales orders all print in the same layout. Under **Documents on paper and as PDF files**:

1. **Accent colour**: click the colour box and choose the colour of the headings on your invoices, for example your
   brand's colour.
2. **How to pay (bank, account, reference)**: type how customers should pay you. Under the box, **Use an account of
   yours** lists your bank and mobile money accounts that have their details; click one to fill the box with its bank,
   branch, account number and your company's name. You can edit the text afterwards.
3. **Footer line**: a line at the foot of every document, for example "Thank you for your business".
4. **Terms and conditions on invoices**, **on quotes**, **on sales orders** and **on purchase orders**: the terms
   printed under the totals of each kind, for example "Prices valid for 30 days" on quotes, or "Quote our order number
   on your invoice" on purchase orders. Leave a box empty to print none.
5. Click **Save sales settings**.

For example, choosing a Commercial Bank of Ethiopia account fills the box with something like: "Commercial Bank of
Ethiopia, Bole branch, account 1000123456789, Abyssinia Coffee Export. Quote the invoice number."

> [!TIP]
> Ask customers to quote the invoice number when they pay. It makes matching their payment in
> [your bank statement](guide:banking/bank-statements) much quicker.

Your [logo](guide:settings/company-profile#add-or-change-the-logo) and company details come from **Settings ›
Company**. A VAT-registered company's invoices print as **Tax invoice** with its VAT registration number.

## What every printed document shows

**Print** on an invoice, credit note, quote, sales order, cash sale or purchase order opens its PDF in a new tab, so
what you print is exactly the file the customer or supplier gets by email. The page shows, in order:

- your logo and company details, then the title, number, dates, the **Customer's PO no.** and the currency;
- **Bill to** and **Ship to** (a cash sale: **Sold to**; a purchase order: **Supplier** and **Deliver to**);
- the lines with their item code, quantity, unit, unit price, discount, tax and amount (a column nothing fills is left
  out);
- the subtotal, the discount, the tax for each rate, the total, the total in your own currency when the document is in
  another, any deposit, the balance due on an invoice (on a cash sale's receipt: what was paid and how), and the total
  in words;
- your notes, the terms and conditions, and on an invoice how to pay;
- on a quote a place for the customer to sign it as **Accepted by**, on a sales order and a purchase order
  **Authorised by**, on a cash sale's receipt **Received by**;
- **Page 1 of 2** at the foot of each page.

A draft prints with **DRAFT** across the page, and a void or cancelled one with **VOID**, so a copy never reads as live.

A payment received prints as a **Payment receipt** in the same style (see
[Payments received](guide:sales/payments-received)), and a delivery note with its item codes, the quantities ordered,
delivered and outstanding, and its packages, weight, driver and vehicle (see
[Sales orders and delivery notes](guide:sales/sales-orders-and-delivery-notes)).

## Delivery notes

Every posted invoice and cash sale prints a delivery note without prices (**Print**, then **Delivery note**, on
the invoice or cash sale), whatever you choose here, and the invoice or cash sale takes its goods
out of stock.

Under **Delivery notes**, tick **Deliver sales orders in parts with delivery notes** only if the goods of one sales
order leave in several loads before you invoice them, then click **Save sales settings**. A confirmed sales order then
offers **Goods leaving?**, and **Sales › Delivery notes** appears in the menu. Each delivery note takes its goods out of
stock on its date; the invoice then bills them without moving them again.

It is off for a new company. Untick it to stop recording new delivery notes: those already recorded stay, and can still
be opened from their sales order, printed and voided. See
[Two kinds of delivery note](guide:sales/sales-orders-and-delivery-notes#two-kinds-of-delivery-note).

## Send payment reminders automatically

Evenbooks can email a customer when an invoice is overdue and something is still owed.

1. Under **Payment reminders**, tick **Send reminders automatically**.
2. In **Days after the due date**, enter up to three numbers separated by commas, for example `7, 30`. Each number is
   between 1 and 365.
3. Click **Save sales settings**.

With `7, 30`, a customer receives one reminder 7 days after the due date and another 30 days after it, if the invoice
is still not fully paid. Each step goes once per invoice. A reminder goes to the email address on the customer, so a customer without one gets none.

You can also send a reminder by hand from an invoice, or send statements. See
[Statements and reminders](guide:sales/statements-and-reminders).

## Interest on late payment

Under **Interest on late payment**, set simple interest a year on what an overdue invoice still owes:

1. **Rate, % a year**: for example `12`. Leave it empty to charge none.
2. **Income account**: the income account the interest goes to, for example an "Other income" account.
3. Click **Save sales settings**.

Evenbooks never charges interest by itself. Once a rate is set, an overdue invoice shows an **Interest on late
payment** box with the days late, the amount still owed and the interest it comes to. Clicking **Charge interest** there
puts the interest on a new draft invoice to the same customer, in the same currency and with no tax. Nothing is posted
until that draft is approved like any other invoice: then it debits Accounts receivable and credits the income account
you chose here.

## Payment terms

A term sets the due date of an invoice or bill from its date. Every company starts with **Due on receipt**, **Net 15**,
**Net 30**, **Net 60** and **Due end of month**. You choose a term on each customer and supplier, and the due date can
still be changed on any document.

![The Terms list with each term's name and when it falls due](shot:settings-terms)

### Add a term

1. In the **Terms** card, go to **Add a term** at the end of the list.
2. Type the **Name**, for example "Net 45".
3. Under **Due**, choose how it works:
   - **In a number of days**: enter the **Days** after the document's date.
   - **On a day of the month**: choose the **Day** (1 to 30, or **Last day of the month**). In **Next month if dated
     within (days)**, enter how close to that day a document can be dated and still fall due this month; closer than
     that and it falls due the month after.
4. Click **Add term**.

For example, a term due on day 10 with **Next month if dated within (days)** at 5: an invoice dated 3 March is due on
10 March; one dated 7 March is due on 10 April, because 7 March is within 5 days of 10 March. A document dated after
the day (12 March) is always due the next month.

### Change or turn off a term

1. Change the term's fields in its box.
2. To stop it being offered, untick **In use (turned off, it stays on the documents that have it)**.
3. Click **Save**.

A term is never deleted. Turned off, it stays on the customers, suppliers and documents that already have it, but new
ones cannot choose it.

## Payment methods of your own

The **Payment methods** card lists how money is paid and received in your company: the six built-in methods
(**Bank transfer**, **Cash**, **Cheque**, **Mobile money**, **Card** and **Other**) and your own. A company in
Ethiopia starts with **Telebirr** and **CBE Birr** as well, both working like mobile money. Every payment, expense,
cash sale, refund and scheduled payment chooses one, and so can each line of other money on a deposit.

Each method works like one of the six kinds, for good, and follows that kind's rules: a cheque needs its number, a bank
transfer or mobile money payment goes in the bank payment file, cash gets the cash limit's warning. A built-in method
keeps its name; your own can be renamed at any time.

### Add a payment method

1. In the **Payment methods** card, go to **Add a payment method** at the end of the list.
2. Type the **Name**, for example "Telebirr business". Each name is used once.
3. In **Works like**, choose the kind, for example **Mobile money (telebirr, M-PESA …)**.
4. Click **Add method**.

You can also add one while you record a payment: choose **+ Add new** in **Payment method**, as in
[Payment methods of your own](guide:sales/payments-received#payment-methods-of-your-own). Adding a method is open to
the Owner, Admin, Accountant, Bookkeeper and Sales roles.

### Rename or switch off a method

1. Change the method's **Name** in its box, for example from "Telebirr business" to "Telebirr merchant".
2. To stop it being offered, untick **In use (switched off, it stays on the payments that have it)**.
3. Click **Save**.

A renamed method shows its new name everywhere, on the payments it was used for as well. A method is never deleted.
Switched off, it is no longer offered on new payments, but the payments that have it keep it: editing one keeps its
method, and a payment scheduled by it can still be confirmed. Tick **In use** again to offer it again. What a method
works like never changes: to pay another way, add another method. Only an **owner** or **admin** can rename or switch
off a method.

## What is recorded

Changes to the sales settings are recorded in the [audit log](guide:settings/audit-log) with their values before and
after, and so is each payment method added, renamed or switched off.

## Related

- [Invoices](guide:sales/invoices)
- [Sales orders and delivery notes](guide:sales/sales-orders-and-delivery-notes)
- [Statements and reminders](guide:sales/statements-and-reminders)
- [Customers](guide:sales/customers)
- [Forms and numbering](guide:settings/forms-and-numbering)
