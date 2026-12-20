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
6. Add a **Message on quote** if you want, for example how long prices hold.
7. Click **Save draft** to keep it as a draft, or **Save and mark as sent** if you are giving it to the customer now.

![A new quote with the customer, dates and one line filled in](shot:sales-quote-new)

The quote form is the same as the invoice form; see [the invoice form fields](guide:sales/invoices#the-invoice-form) for
every field. The card **A quote posts nothing** on the right reminds you that nothing reaches the books.

> [!NOTE]
> If your company is not registered for VAT, the **Tax** list offers no VAT rate on quotes. See
> [Accounting settings](guide:settings/accounting-settings) for the VAT registration.

## Send a quote

Open the quote from **Sales › Quotes**. The panel on the right shows what you can do next.

![A quote's page with its lines and the actions on the right](shot:sales-quote-detail)

### By email

1. In **Email to the customer**, check the address in **To**.
2. Type a **Message**.
3. Click **Send**.

**To** starts with the quote's own **Customer email** when it has one, else the email saved on the customer. You can
type another address, or several separated by commas. When the address is not the one saved on the customer, a note
under the box says so. The email goes to the address in the box, and the customer's saved email stays as it is.

The customer receives the quote with its lines and totals, and a link to accept or decline it online. Their answer is
recorded on the quote with their name. Replies to the email come to your company's email address. Sending a draft
marks it as sent.

### By WhatsApp

1. In **Send by WhatsApp**, click **Write the WhatsApp message**.
2. Click **Open WhatsApp**. WhatsApp opens with the message written, addressed to the customer's phone when the number
   is in international form (starting with `+`). Otherwise you choose the chat.
3. Press send in WhatsApp. Nothing goes until you do.

The message has a link where the customer can see the quote and accept or decline it. You can also copy the link from
**Or copy the link**. Sharing a draft marks it as sent.

### By hand

If you printed the quote or handed it over another way, click **Mark as sent**.

## Record the customer's answer

- They agreed: click **The customer accepted**.
- They said no: under **The customer declined: why**, type the reason and click **Mark as declined**.
- It expired and they still want it: under **Offer it again until**, choose a new date and click **Extend**. The quote
  goes back to **Sent**.

## Turn a quote into a sales order or an invoice

1. Open the quote. The panel **The customer agreed?** is shown while it is a draft, sent or accepted.
2. Click **Make a sales order** to deliver against an order first, or **Make an invoice** to bill straight away.
3. The new document opens as a draft dated today, with the same customer, lines and prices. Check it and save or
   approve it as usual.

The quote becomes **Converted**, and its **Linked documents** card shows the order or invoice made from it. A draft or
sent quote is marked accepted first.

> [!TIP]
> If your company types its numbers by hand, open **Numbering by hand?** and enter the **Number of the new document**
> before you convert.

## Change or cancel a quote

- A draft: click **Edit draft**, change what you need and save.
- A sent quote: click **Revise**. Evenbooks keeps the earlier version with what changed, and the number stays. Type
  what changed in **What changed (kept with the earlier version)** and click **Save the revision**. The quote's page
  then says how many times it was revised.
- To withdraw it: under **Cancel: reason**, type the reason and click **Cancel the quote**.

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
