---
title: E-invoicing
summary: What e-invoicing in Evenbooks is today, how to read an invoice's e-invoice status, and what is still to come.
---

In some countries, every invoice must be registered with the tax authority's system before it is issued. Evenbooks
is built for this, country by country. In the sidebar, **Tax › E-invoicing** is marked **Soon**: its page is not open
yet. This page explains what you see in the app today.

> [!NOTE]
> Until e-invoicing is switched on for your country, nothing changes in how you work: you approve, send and print
> invoices as usual, and they post to your books as usual.

## What you see today

### In the menu

**Tax › E-invoicing** is greyed out with a **Soon** label, and you cannot open it. It does not appear in the
<kbd>Ctrl</kbd> <kbd>K</kbd> search either.

### On the invoices list

Where your country's invoices go to the tax authority, the **Sales › Invoices** list has an **E-invoice** column. Each
invoice shows one of:

| Status | What it means |
| --- | --- |
| **Queued** | The invoice is posted and waiting to go to the tax authority. |
| **Cleared** | The tax authority has registered the invoice. |
| **Rejected** · reason | The tax authority refused it, with the reason it gave. |
| — | Nothing to send: a draft, or an invoice that does not need it. |

For Ethiopian companies, posted invoices show **Queued** today.

![The invoices list with the E-invoice column showing each invoice's status](shot:tax-einvoice-invoices)

### On an invoice

Open an invoice: the **E-invoice** card on the right says where it stands:

- "Not required, or not posted yet."
- "Queued for the tax authority."
- "Registered", followed by the number the tax authority gave it.
- "Rejected:", followed by the reason.

A cash sale shows the same card once it has a status.

### On the invoice form

On a new invoice, open **What this posts to the books** (click **Show**): it notes "Where e-invoicing applies, posting also sends it to the tax
authority." Posting is the moment an invoice goes into the queue.

## Correcting a registered e-invoice

Once an invoice is registered with the tax authority, it cannot be voided. The invoice's page no longer offers
**Void invoice**; instead it says "Registered with the tax authority: correct it with a credit note and, if needed, a
new invoice." See [Credit notes and refunds](guide:sales/credit-notes-and-refunds).

## What is planned

What the app shows of the plan today:

- Company set-up lists an **E-invoicing** step, "Tax-authority account", still to do.
- When you choose your country, the countries Evenbooks supports with their own taxes and e-invoicing are listed first,
  under "With local taxes and e-invoicing".
- The **Tax › E-invoicing** menu entry is in place, marked **Soon**.

Evenbooks does not yet say when the page opens. Until it does, there is nothing for you to set up.

> [!TIP]
> Make sure each customer's TIN is right now. A wrong or missing buyer TIN is a common reason for a tax authority to
> reject an invoice.

## Related

- [Invoices](guide:sales/invoices)
- [Cash sales](guide:sales/cash-sales)
- [Credit notes and refunds](guide:sales/credit-notes-and-refunds)
- [The Tax centre](guide:tax/tax-centre)
