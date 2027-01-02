---
title: Quotes
summary: Offer a price to a customer, send it by email or WhatsApp, and turn it into a sales order or an invoice when they agree.
---

A quote (also called an estimate or proforma) tells a customer what you would charge before they commit. It posts
nothing to your books. When the customer agrees, you turn it into a sales order or an invoice with one click, with the
same lines and prices.

## Before you start

- [Add the customer](guide:sales/customers). You can also add one from the quote form with **+ Add new**.
- Products and services with their prices make quotes quicker: see
  [Products and services](guide:inventory/products-and-services).

## The life of a quote

| Status | What it means |
| --- | --- |
| **Draft** | Saved, not yet given to the customer. You can change anything. |
| **Sent** | Given to the customer. You can still revise it; the number stays. |
| **Accepted** | The customer agreed. Turn it into a sales order or an invoice. |
| **Declined** | The customer said no. |
| **Expired** | Its expiration date passed while it was sent. Evenbooks marks it expired on its own. You can offer it again. |
| **Converted** | A sales order or an invoice was made from it. |
| **Cancelled** | You withdrew it. |

## The quote list

Go to **Sales › Quotes**. Each quote shows its **Date**, **No.**, **Customer**, **Expiration date**, **Amount** and
**Status**, newest first. Choose a period at the top to narrow the list.

![The quote list with a draft quote for Sheger Grand Hotel](shot:sales-quotes-list)

## Create a quote

1. Go to **Sales › Quotes** and click **+ New quote**. You can also click **New** at the top of any page and choose
   **Quote**.
2. In **Customer**, choose the customer. Their email and billing address fill in.
3. Check the **Quote no.** (the next in the sequence, for example `QT-0007`; you can type your own if your company
   allows custom numbers), the **Quote date**, and the **Expiration date**. It starts 30 days after the quote date.
   The quote takes its number when you first save it, even as a draft.
4. Choose the **Currency** if it is not ETB, and check **Amounts are**: **Exclusive of tax** (the usual), **Inclusive
   of tax**, or **Out of scope of tax**.
5. Add the lines: in each, choose a **Product/service** (or type a **Description**), then the **Qty**, **Unit price**
   and **Tax**. Click **+ Add line** for more. For a customer exempt from VAT, new lines start on **VAT exempt**.
6. If the customer gave you their own order or request number, type it in **Customer's PO number**. It is printed on
   the quote and goes with it to the sales order and the invoice.
7. Add a **Message on quote** if you want, for example how long prices hold.
8. Click **Save draft** to keep it as a draft. If you are giving it to the customer now, click **Save and close**, which
   saves the quote and marks it as sent (the bar says "Saving marks it as sent."), or **Save and new** to do the same
   and start the next quote.

![A new quote with the customer, dates and one line filled in](shot:sales-quote-new)

The quote form is the same as the invoice form; see [the invoice form fields](guide:sales/invoices#the-invoice-form) for
every field. A line can be below zero, and its total cannot: see [A line below zero](guide:sales/invoices#a-line-below-zero). The card **A quote posts nothing** on the right reminds you that nothing reaches the books.

> [!NOTE]
> If your company is not registered for VAT, the **Tax** list offers no VAT rate on quotes. See
> [Accounting settings](guide:settings/accounting-settings) for the VAT registration.

## Send a quote

Open the quote from **Sales › Quotes**. The bar at the top has the main next step as a button, then **Edit draft** (or
**Revise**), and the menus **Send**, **Print** and **More**. Each action opens in a pop-up over the page. Beside the
quote, a panel shows its total and the date it is valid until, with the tabs **Activity**, **Linked** and **Files**.

![A quote's page: the bar with its buttons, the quote, and the panel beside it](shot:sales-quote-detail)

### By email

1. Click **Send**, then **Email**.
2. In the pop-up, check the address in **To**.
3. Type a **Message**.
4. Click **Send**.

**To** starts with the quote's own **Customer email** when it has one, else the email saved on the customer. You can
type another address, or several separated by commas. When the address is not the one saved on the customer, a note
under the box says so. The email goes to the address in the box, and the customer's saved email stays as it is.

The customer receives the quote with its lines and totals, and a link to accept or decline it online. Their answer is
recorded on the quote with their name. Replies to the email come to your company's email address. Sending a draft
marks it as sent.

### By WhatsApp

1. Click **Send**, then **WhatsApp**. In the pop-up, click **Write the WhatsApp message**.
2. Click **Open WhatsApp**. WhatsApp opens with the message written, addressed to the customer's phone when the number
   is in international form (starting with `+`). Otherwise you choose the chat.
3. Press send in WhatsApp. Nothing goes until you do.

The message has a link where the customer can see the quote and accept or decline it. You can also copy the link from
**Or copy the link**. Sharing a draft marks it as sent.

### By hand

If you printed the quote or handed it over another way, click **More**, then **Mark as sent**, and confirm in the pop-up.
To print it, click **Print**, then **Print**: the quote opens as a PDF in a new tab, with a place for the customer to sign
it as **Accepted by**. **Download PDF** saves the file. The email carries the same PDF. See
[What every printed document shows](guide:settings/sales-settings#what-every-printed-document-shows).

## Record the customer's answer

- They agreed: click **More**, then **Mark as accepted**, and confirm in the pop-up.
- They said no: click **More**, then **Mark as declined**. Type why and click **Mark as declined**.
- It expired and they still want it: click **More**, then **Offer it again**. Choose a date in **Offer it again until**
  and click **Extend**. The quote goes back to **Sent**.

## Turn a quote into a sales order or an invoice

1. Open the quote and click **Convert** in the bar. On a draft, the bar leads with **Send by email**: click **More**,
   then **Make an invoice or sales order**.
2. In the pop-up, click **Make a sales order** to deliver against an order first, or **Make an invoice** to bill
   straight away.
3. The new document opens as a draft dated today, with the same customer, lines and prices. Check it and save or
   approve it as usual.

The quote becomes **Converted**, and the **Linked** tab beside it shows the order or invoice made from it. A draft or
sent quote is marked accepted first.

> [!TIP]
> If your company types its numbers by hand, open **Numbering by hand?** and enter the **Number of the new document**
> before you convert.

## Change or cancel a quote

- A draft: click **Edit draft**, change what you need and save.
- A sent quote: click **Revise**. Evenbooks keeps the earlier version with what changed, and the number stays unless
  you type another in **Quote no.** (each number once; the earlier version keeps the one it had). Type
  what changed in **What changed (kept with the earlier version)** and click **Save the revision**. The quote's page
  then says how many times it was revised.
- To withdraw it: click **More**, then **Cancel the quote**. Type the reason and click **Cancel the quote**.

## Keep files with a quote

Click the **Files** tab in the panel beside the quote, then **Choose files**, or drop the files on the frame: the
customer's request, a drawing, a signed copy. PDF, PNG, JPEG or WebP, up to 10 MB each.

An accepted, declined or converted quote can no longer be changed.

## What happens in your books

Nothing. A quote is an offer, so it posts no entry and does not count in sales, receivables or VAT. The sale is
recorded when the invoice made from it is approved.

## Who can do what

Anyone whose role can write invoices (Owner, Admin, Accountant, Bookkeeper and Sales) can create, send, revise, convert
and cancel quotes. Approvers and Viewers can see them. In the shared demo, nothing is emailed.

## Related

- [Sales orders and delivery notes](guide:sales/sales-orders-and-delivery-notes)
- [Create and send invoices](guide:sales/invoices)
- [Forms and numbering](guide:settings/forms-and-numbering)
