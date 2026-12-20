---
title: E-invoicing
summary: What e-invoicing in Evenbooks does today, how to read an invoice's e-invoice status, and what waits on the tax authority.
---

In some countries, every invoice must be registered with the tax authority's system. Evenbooks is built for this,
country by country. Part of it runs today: posting an invoice puts it in a queue for the tax authority, and each
invoice shows its status. The connection itself waits on the tax authority. **Tax › E-invoicing** in the sidebar opens
a page that says what works today and what does not run yet for your country.

> [!NOTE]
> Until the connection to the tax authority runs for your country, nothing changes in how you work: you approve, send
> and print invoices as usual, and they post to your books as usual.

## What works today

### Posting queues the invoice

For Ethiopian companies, posting an invoice, a credit note or a cash sale puts it in the queue for the tax authority.
The invoice is in your books at once, as before.

On a new invoice, open **What this posts to the books** (click **Show**): it notes "Where e-invoicing applies, posting
also queues it for the tax authority."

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

Open an invoice that went to the tax authority: the **E-invoice** tab in the panel beside it says where it stands:

- "Queued for the tax authority."
- "Registered", followed by the number the tax authority gave it.
- "Rejected:", followed by the reason.

An invoice that did not go (it is not required, or the invoice is not posted yet) has no **E-invoice** tab. A cash sale
shows the same in an **E-invoice** card once it has a status.

## What is not running yet

Ethiopia's Ministry of Revenue has not yet published the technical specification and schedule for its Electronic
Invoice Registration System, and has not authorised Evenbooks to connect. Until it does, invoices stay **Queued**: they
are not registered and get no registration number. Keep issuing and printing invoices as you do now.

There is no tax-authority account to set up. Company set-up lists an **E-invoicing** step with the note "Nothing to set
up yet". When you choose your country, the countries Evenbooks supports with their own taxes and e-invoicing are listed
first, under "With local taxes and e-invoicing".

> [!TIP]
> Make sure each customer's TIN is right now. A wrong or missing buyer TIN is a common reason for a tax authority to
> reject an invoice.

## Correcting a registered e-invoice

Once an invoice is registered with the tax authority, it cannot be voided. The invoice's page no longer offers
**Void invoice**; instead it says "Registered with the tax authority: correct it with a credit note and, if needed, a
new invoice." See [Credit notes and refunds](guide:sales/credit-notes-and-refunds).

## Related

- [Invoices](guide:sales/invoices)
- [Cash sales](guide:sales/cash-sales)
- [Credit notes and refunds](guide:sales/credit-notes-and-refunds)
- [The Tax centre](guide:tax/tax-centre)
