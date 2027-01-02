---
title: Create and send invoices
summary: Bill a customer, approve the invoice into your books, send it by email or WhatsApp, and put mistakes right.
---

An invoice asks a customer to pay for goods or work you have delivered. While it is a draft it changes nothing; when it
is approved it posts to your books and the customer owes the amount until they pay. This page covers the whole life of
an invoice, from the first line to a bad debt.

## Before you start

- [Add the customer](guide:sales/customers), or add one from the form with **+ Add new**.
- Add your [products and services](guide:inventory/products-and-services) so each line fills in its price and income
  account.
- Check what prints on your invoices (logo, payment details, footer) in [Sales settings](guide:settings/sales-settings),
  and how they are numbered in [Forms and numbering](guide:settings/forms-and-numbering).

## The life of an invoice

| Status | What it means |
| --- | --- |
| **Draft** | Saved, nothing in the books. Change anything, as often as you need. |
| **Awaiting approval** | Someone who cannot post sent it for approval. It waits for an approver. |
| **Due in 30 days**, **Due today** | Posted and not paid yet. |
| **Overdue 12 days** | Posted, past its due date and still owed. |
| **Partially paid** | Part of it is paid; the rest is still owed. |
| **Paid** | Nothing is left to pay. |
| **Void** | Cancelled with a reason. It no longer counts in the books; its number is kept. |

## The invoice list

Go to **Sales › Invoices**. Each row shows the **Date**, **No.**,
**Customer**, **Due date**, **Amount**, **Open balance** and **Status**. The
list shows all dates; choose a period at the top to narrow it, and use **Newer** and **Older** under the list to page
through.

![The invoice list with posted, paid, overdue and draft invoices](shot:sales-invoices-list)

## Create an invoice

1. Go to **Sales › Invoices** and click **+ New invoice**. You can also click **New** at the top of any page and choose
   **Invoice**, or **New invoice** on a customer's page.
2. In **Customer**, choose the customer. Their email, billing address, terms and usual currency fill in.
3. Check the **Invoice date**, the **Terms** and the **Due date** that the terms work out.
4. Add a line: choose the **Product/service**, check the **Description**, then enter the **Qty** and **Unit price** and
   choose the **Tax**, for example VAT 15%. Click **+ Add line** for each further line, and **×** to remove one. For a
   customer exempt from VAT, new lines start on **VAT exempt**; see [VAT and your registration](guide:sales/invoices#vat-and-your-registration).
5. Add a **Message on invoice** if you want one printed, for example your thanks or a delivery note.
6. Check the **Totals** card: **Subtotal**, **Tax** and **Total**. If you already know the customer will withhold tax,
   click **+ Add withholding** beside **+ Add line**: see
   [Add withholding to an invoice](guide:tax/withholding#add-withholding-to-an-invoice).
7. Click **Save draft** to keep it as a draft, or **Save and close** to post it now and open it. **Save and new** posts
   it and opens an empty invoice, with a line at the top that says which invoice was saved. If your role cannot post
   invoices, the bar says "Saving sends it for approval.": the invoice is saved and waits for an approver.

![A new invoice with the customer, dates and a line of roasted coffee filled in](shot:sales-invoice-new)

> [!TIP]
> Open **What this posts to the books** at the bottom of the form to see the entry before you save it: Accounts
> receivable, income by account and tax payable.

If the invoice cannot be posted when you save it (the period is closed, for example), the draft is still saved, and a
message at the top of its page says why. An invoice above your approval limit is saved and sent for approval in the
same step, and its page says so: someone else approves and posts it.

## The invoice form

| Field | What to enter |
| --- | --- |
| **Customer** | Who you are billing. The line under it shows their TIN and usual terms, and, for a customer exempt from VAT, the reason. |
| **Customer email** | Where the invoice is emailed. Filled from the customer; an address typed here is used for this invoice only, and a note says when it is not the customer's saved email. Separate several addresses with a comma. **Cc** and **Bcc** appear when turned on in Customize. |
| **Billing address** | Filled from the customer; change it for this invoice only if needed. |
| **Ship to**, **Ship via**, **Shipping date**, **Tracking no.** | Shown when shipping is turned on in Customize. |
| **Invoice no.** | The next number in the sequence, for example `INV-0042`, given when the invoice is first saved, draft or not. It follows the **Invoice date**: pick a date in another month and the number shown moves with it. You can type your own when your company allows custom numbers; if you number from a book, type it. Each number is used once: one already used is said as you type, with the next free number to take instead. If someone takes the number shown while you are still filling in the form, the invoice is saved with the next free one and its page says so. |
| **Invoice date** | The date of the sale. It decides the VAT period. |
| **Terms** | Sets the due date from the invoice date. **Terms list** opens the terms in Settings. |
| **Due date** | Worked out from the terms; you can change it. |
| **Currency** | ETB, or another currency your company uses. For a foreign currency, **Exchange rate** shows your rate for the date, or the official rate with its source when you entered none; type the rate you agreed if it differs. |
| **Salesperson** | Optional: the person who made the sale, for sales reports. |
| **Customer's PO number** | The customer's own order number. It is printed on the invoice, and carried over from the quote or sales order the invoice was made from. |
| **Goods leave from** | The warehouse, shown when a line is a stock product. It starts on your main warehouse. |
| **Amounts are** | **Exclusive of tax** (tax is added to the prices), **Inclusive of tax** (prices include it), or **Out of scope of tax** (no tax on any line and left off the VAT return). |
| **Class**, **Location**, custom fields | Shown when your company tracks them. Usually **Class** and **Location** are columns of each line, after **Tax**, with **Class for every line…** and **Location for every line…** beside **+ Add line**; see [Tracking](guide:settings/tracking). |
| **Unit price (USD)**, **Amount (USD)** | When your company uses more than one currency, the line headings carry the invoice's currency. |
| **Message on invoice** | Printed on the invoice. |
| **Message on statement** | What the customer's statement says for this invoice. |
| **Tags**, **Attachments** | Tags for your own analysis; files (PDF, PNG, JPEG or WebP, up to 10 MB each) sent once the invoice is saved. See [Attach files](guide:sales/invoices#attach-files). |

The button **Customize this form**, at the top right beside the title, opens [Forms and numbering](guide:settings/forms-and-numbering),
where you choose which of these fields the form shows.

Click the title **Line items** to minimise the lines to one line that says how many there are and what they come to,
for example "3 lines · ETB 12,500.00", and click it again to show them. Nothing typed is lost. The same works on quotes,
sales orders and cash sales, and on the **Category details** and **Item details** tables of the purchase forms.

### Discount and deposit

When turned on in Customize, the **Totals** card also offers:

- **Discount percent** or **Discount value**: a discount on the whole invoice before tax. The card then shows the
  **Taxable subtotal**.
- **Deposit**: money the customer paid with the order. Choose where it went in **Deposit received into**. When the
  invoice is approved, the deposit is recorded as a payment and applied to it, and the **Balance due** is the rest.

### A line below zero

A line can be below zero: a discount on one product, bottles or crates returned, a deposit already taken. Type a minus
before the **Qty** or the **Unit price**, for example **−1** × 200.00 or **1** × **−200.00**. The form counts it as you
type, before anything is saved:

- The line's **Amount** shows −200.00, and under it what the line does, for example **Takes 200.00 off the subtotal and
  30.00 off VAT 15%**. With amounts that include tax: **Takes 230.00 off the total: 200.00 before tax and 30.00 of VAT
  15%**.
- The **Totals** card (the subtotal, the tax of each rate and the total) and the **Posting preview** include it at once,
  in the same rows the saved invoice shows.
- A **Discount** on the whole invoice is worked out on the lines above zero only. A line below zero keeps its full
  amount and its tax, and the card says so under the discount.

Two things are refused, with the reason under the line or in the **Totals** card. **Save** stays off until it is
changed:

| Refused | What to do instead |
| --- | --- |
| A total below zero: **The total is −200.00. Record a credit note instead.** | Issue a [credit note](guide:sales/credit-notes-and-refunds) on the invoice it corrects. It takes the amount off what the customer owes. |
| A stock product at a quantity below zero: **Goods coming back go on a credit note, so stock and cost stay right.** | Issue a credit note and tick **The goods came back into stock**: the goods come back in at their cost. A stock product at a price below zero (a price corrected) is allowed. |

The same holds on quotes, sales orders and cash sales. A cash sale's total is above zero, as it is money received.

### VAT and your registration

If your company is not registered for VAT, the **Tax** list offers no VAT rate and the form says so, and an invoice
with a VAT rate is refused. An invoice from a registered company is titled **Tax invoice** and shows your VAT number,
both on its PDF and when you print it from the page; otherwise it is titled **Invoice**. The registration is set in
[Accounting settings](guide:settings/accounting-settings). See also [VAT](guide:tax/vat).

When the customer is marked **Exempt from VAT** on their page, the form says so under **Customer**, with the reason, and
every new line starts on **VAT exempt** instead of the standard rate (each such line says **Customer exempt**). To charge
VAT on a line after all, choose another rate in its **Tax**. This applies on invoices, quotes, sales orders and cash
sales, from the day your company is registered for VAT. A credit note takes the tax of the invoice it corrects.

## Approve and post an invoice

1. Open the draft from **Sales › Invoices**.
2. Click **Post**, at the top of the page.

![A draft invoice with the Post button at the top of the page](shot:sales-invoice-draft)

A green message at the top of the page says the invoice is posted. If it cannot be posted, a red message says why and
stays until you close it.

If your role can write invoices but not post them, you see **Send for approval** instead. The invoice becomes
**Awaiting approval** until an approver (or an owner, admin or accountant) opens it and clicks **Approve and post**.

To send it back instead, the approver clicks **Reject**, types the **Reason** (at least three characters) and clicks
**Reject** again. The invoice returns to **Draft**, unposted, and the reason is kept under **Activity**. Whoever wrote
it can then change it and send it for approval again.

Your company may also set an approval limit under **Approval**, **Invoices above** in
[Accounting settings](guide:settings/accounting-settings). An invoice above that amount cannot be posted by the
person who created it. **Post**, and **Save and close** or **Save and new** on the form, send it for approval instead
and say so, and someone else approves it.

When the invoice would take the customer over their credit limit, a yellow message says so. It is a warning only: the
invoice still posts.

## The invoice page

Everything you can do with an invoice is in the bar at the top of its page. The bar stays in sight while you scroll.

- **The main button** is the next step: **Post** on a draft, **Approve and post** on one awaiting approval, **Receive
  payment** on an invoice that is owed.
- **Edit** opens the invoice to change it (**Edit draft** on a draft).
- **Send** has **Email** and **WhatsApp**.
- **Print** has **Print**, **Download PDF** and, on a posted invoice, **Delivery note**.
- **More** has everything else: **Change number**, **Enter certificate number** (on an invoice with tax withheld),
  **Fix a mistake**, **Issue a credit note**, **Make recurring**,
  **Send to more customers**, **Reminders**, **Retention**, **Interest**, **Write off** and, last and in red, **Void**.

A menu lists only what can be done with the invoice as it is: a draft has no **Send** yet, and **Void** is missing on an
invoice that cannot be voided.

Most of these open a pop-up over the page. Fill it in and click its button. To leave everything as it was, click
**Cancel** or the cross at its corner, or press <kbd>Esc</kbd>. After a save the pop-up closes and a green message at
the top of the page says what was done. If the save is refused, the pop-up stays open and says why.

Beside the invoice, a panel shows what is owed and what belongs to the invoice:

- **The summary**, at the top: the **Balance due** in large figures with the due date, then the **Total** and what
  came off it (**Paid**, and **Retention held** or **Written off** when there is any).
- **Activity**: who did what and when, with the version before each edit. **In the audit log** opens the full record.
- **Files**: the files kept with the invoice, with how many there are. See
  [Attach files](guide:sales/invoices#attach-files).
- **Tags**: the invoice's tags.
- **Applied**: the payments and credits that settle the invoice. **Un-apply** beside one takes that settlement back.
- **E-invoice**: the registration with the tax authority, where there is one.

The panel stays beside the invoice while you scroll, and a long list scrolls inside its own tab. **Transaction
journal**, under the invoice, shows the entry it posted.

![A posted invoice: the bar with its buttons, the invoice, and the panel beside it](shot:sales-invoice-detail)

On a phone, the buttons are in a bar at the foot of the screen: the main button, and an **Actions** menu that holds
**Edit** and everything in **Send**, **Print** and **More**. The panel comes under the invoice.

## Send an invoice

Only a posted invoice can be sent.

### By email

1. Open the invoice. Click **Send**, then **Email**.
2. Check the address in **To**.
3. Type a **Message**.
4. Click **Email the invoice**.

![The Email the invoice pop-up with the To box and a message](shot:sales-invoice-email)

**To** starts with the invoice's own **Customer email** when it has one, else the customer's email. You can type
another address, or several separated by commas; it is used for this email only. When the address is not the one saved
on the customer, a note under the box says so, and the customer's saved email stays as it is. **Cc** and **Bcc** are
the invoice's own.

The email carries the lines, the totals and the invoice as a PDF. Replies go to your company's email. An invoice is
emailed once every few minutes at most. A payment reminder goes to the same address as the invoice.

### By WhatsApp

1. Open the invoice. Click **Send**, then **WhatsApp**.
2. Click **Write the WhatsApp message**.
3. Click **Open WhatsApp** (or copy the link from **Or copy the link**).
4. Press send in WhatsApp.

The message has a link where the customer sees the invoice, what is still due, and its PDF. The link works until the
date shown.

### PDF and print

Click **Print** at the top of the page. **Print** opens the invoice as a PDF in a new tab, to print or save, and
**Download PDF** saves the file. It is the same file the customer gets by email, titled **Tax invoice** for a
VAT-registered company, otherwise **Invoice**. A draft prints with **DRAFT** across the page. See
[What every printed document shows](guide:settings/sales-settings#what-every-printed-document-shows).

### Delivery note

On a posted invoice, click **Print**, then **Delivery note**. It opens a delivery note for the goods as a PDF in a new
tab: the products with their quantities and units, where they go, and boxes for **Delivered by** and **Received by** to
sign. It
shows no price, amount, tax or total, and it posts nothing: the invoice already took the goods out of stock. See
[Print a delivery note](guide:sales/sales-orders-and-delivery-notes#print-a-delivery-note).

## Fix a mistake

Click **More**, then **Fix a mistake**. The pop-up shows the ways to put the invoice right for the state it is in, each
with its button.

- **A draft**: click **Edit draft**, change anything and save.
- **A posted invoice with nothing paid**: click **Edit**. A card **Editing a posted invoice** asks for a **Reason for
  the change**. Change what is wrong and click **Save and close**. The invoice and its entry keep their numbers and show
  the new figures. An edit is not a reversal: the ledger, the customer's statement and the reports show the invoice
  once, as it stands. **Activity** keeps the version before with your name, the time and the reason.
- **Part of it was wrong, or it is paid**: click **Issue a credit note**. See
  [Credit notes and refunds](guide:sales/credit-notes-and-refunds).
- **It should never have existed**: click **Void**, type the **Reason** (at least three characters) and click **Void
  invoice**. This works on a draft too: nothing was posted, so nothing is reversed, and its number stays used. An
  invoice awaiting approval is rejected back to draft first.

**Edit**, **Issue a credit note** and **Void** are also at the top of the page: **Edit** beside the main button, the
other two in **More**.

An invoice cannot be edited or voided in place when it has a payment, is matched to a delivery note, holds retention,
has a bad debt written off, or is registered with the tax authority. The pop-up then says why and what to do instead.

When the invoice is dated in a closed period, or its entry is reconciled or matched to a bank statement line, Evenbooks
asks first. Clicking **Edit** or **Void invoice** opens a box that says what the change touches (**This period is
closed**, **This transaction is reconciled**) and what happens if you go ahead. Click **Cancel** to leave everything as
it is, or **Yes, edit it** (**Yes, void it**) to go on. In a closed period only an owner or admin can go ahead; everyone
else sees **Ask an owner or admin**. See [Close the books](guide:accounting/close-the-books). If something changed
since you opened the invoice, the same box opens when you save, and **Cancel** keeps what you typed.

> [!WARNING]
> Voiding reverses the invoice's entry on its own date and cannot be undone. The number stays used, so enter a new
> invoice if the sale was real.

## More on the invoice page

**Receive payment**, the main button of an invoice that is owed, opens the payment form for this customer. See
[Payments received](guide:sales/payments-received).

The rest is in the **More** menu:

![The More menu open on a posted invoice](shot:sales-invoice-more)

- **Change number** gives the invoice another number, with a reason kept under **Activity**. When you edit a posted
  invoice, you can also type another number in **Invoice no.** on the form: it is taken with your other changes.
- **Enter certificate number**, on a posted invoice with tax withheld on it, takes the number of the customer's
  withholding certificate once it arrives, on a paid invoice too. See
  [Enter a certificate number later](guide:tax/withholding#enter-a-certificate-number-later).
- **Make recurring** sets it up as a recurring invoice. See [Recurring invoices](guide:sales/recurring-invoices).
- **Send to more customers** makes a copy of this invoice for each customer you tick, dated the same day and due by
  their own terms. Tick **Post them now** to post them, or leave them as drafts. All are made, or none.
- **Reminders** lists the payment reminders sent and lets you send one now. See
  [Statements and reminders](guide:sales/statements-and-reminders).
- **Retention** records part of the invoice a customer holds back until work is complete (invoices in your company's
  currency only): **Hold** moves it from Accounts receivable to retention receivable; **Release** makes it owed again.
  The summary beside the invoice shows it as **Retention held**.
- **Interest** is offered on an overdue invoice when your company has set a rate. **Charge interest** makes a draft
  invoice for the interest, with no tax.
- **Write off**: when the customer will never pay, enter the **Amount**, **Date** and **Reason** and click **Write
  off**. If they pay after all, reverse it in the same pop-up.

## Attach files

Keep the customer's order, a signed delivery note or any other paper with the invoice: PDF, PNG, JPEG or WebP files of
up to 10 MB each, and up to 20 files on one invoice.

1. Open the invoice and click the **Files** tab in the panel beside it.
2. Drop the files on the dashed frame, or click **Choose files** and pick one or several.

![The Files tab beside an invoice, with Choose files and the frame to drop files on](shot:sales-invoice-files)

Each file is sent at once and joins the list, with a bar that fills while it goes. A file that cannot be kept (too
large, or not one of the kinds above) is shown in red with the reason, and the others still go. Click a file's name to
open it. Click the cross beside it to remove it.

You can also attach files while you write the invoice. Under **Attachments** on the form, choose or drop the files
before you save: they are listed with their size, and sent once the invoice is saved. On a draft, and when you edit a
posted invoice, the form shows the files already kept, and each file you add is kept at once.

## What happens in your books

| Action | Debit | Credit |
| --- | --- | --- |
| Approve an invoice | Accounts receivable (total) | Sales or the line's income account (before tax); VAT payable (tax) |
| Stock product on the invoice | Cost of goods sold | Inventory (at cost) |
| Discount on the invoice | Discounts given (the discount) | Sales is credited before the discount; Accounts receivable takes the total after it |
| A line below zero | The line's income account (its amount) and VAT payable (its tax) | Accounts receivable takes the total after it |
| Void | The approval entry is reversed on the invoice date | |
| Edit a posted invoice | The entry keeps its number and shows the new figures; no reversal is shown | |
| Write off a bad debt | Bad debts | Accounts receivable |
| Hold retention | Retention receivable | Accounts receivable |

Saving a draft, sending and printing (the invoice or its delivery note) post nothing. Where e-invoicing applies, posting also sends the invoice to the tax
authority; see [E-invoicing](guide:tax/e-invoicing).

On a draft invoice or credit note, **What will this do to my books?** shows the entry that approving it would post
today, in plain words ("Customers owe you 2,645.00 more") and as debits and credits, without saving anything. The cost
of stock products is marked **Estimate**: it is worked out at the average cost when the goods leave. See
[See what a draft will post](guide:help/the-assistant#see-what-a-draft-will-post).

## Who can do what

| Role | Invoices |
| --- | --- |
| Owner, Admin, Accountant | Everything: write, approve, edit posted invoices, void, write off. |
| Bookkeeper | Write and send drafts for approval, edit posted invoices, void. Cannot approve or write off. |
| Sales | Write drafts and send them for approval, send invoices, record payments. |
| Approver | See invoices, and approve them or reject them back to draft. |
| Viewer | See invoices only. |

## Related

- [Payments received](guide:sales/payments-received)
- [Credit notes and refunds](guide:sales/credit-notes-and-refunds)
- [Cash sales](guide:sales/cash-sales)
- [Withholding](guide:tax/withholding)
