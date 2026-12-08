---
title: Credit notes and refunds
summary: Reduce what a customer owes for returns, cancellations or a discount agreed later, and pay credit back when they want their money.
---

A credit note reduces what a customer owes on a posted invoice: goods came back, an event was cancelled, a price was
agreed lower after the invoice went out. The original invoice stays exactly as it was; the credit note sits beside it.
If the customer has already paid, the credit stays on their account until you apply it to another invoice or refund
the money.

## Before you start

- A credit note is issued from the posted invoice (or cash sale) it corrects. A draft invoice is not credited: edit
  the draft instead.
- For an invoice that should never have existed and has nothing paid on it, voiding may be simpler: see
  [Fix a mistake](guide:sales/invoices#fix-a-mistake).

## The life of a credit note

| Status | What it means |
| --- | --- |
| **Draft** | Saved, nothing in the books yet. |
| **Awaiting approval** | Sent for approval by someone who cannot post. |
| **Unapplied** | Posted, and none of its credit has been used yet. |
| **Partially applied** | Part of its credit has been used; the rest is **Remaining credit**. |
| **Applied** | All of its credit has been used: against invoices, or paid back. |

## Issue a credit note

1. Open the posted invoice from **Sales › Invoices**.
2. In the **Fix a mistake** card, click **Issue a credit note**.
3. Check the **Date** (the invoice's date or later).
4. In **Reason (printed on the credit note)**, say why, for example "Two bags returned, damaged in transit". Required.
5. The **Lines credited** start as a copy of the invoice's lines. Keep the lines being credited and change their
   **Qty** or **Unit price**; remove the others with **×**.
6. If the goods came back, tick **The goods came back into stock**. Leave it off for a price correction on goods the
   customer keeps.
7. Check the **Credit** total, then click **Save credit note**. The credit note opens as a draft.
8. Click **Approve and post** (or **Send for approval** if your role cannot post).

![The credit note form with the reason, the restock box and the lines copied from the invoice](shot:sales-credit-note-new)

The customer, currency and exchange rate are the invoice's, and each line keeps the invoice line's tax (a customer
exempt from VAT keeps **VAT exempt**). The credit notes of one invoice can never add up to more
than the invoice: if you try, Evenbooks says how much can still be credited.

In the demo company, Addis Conference Centre's invoice for three coffee ceremony events was credited for one cancelled
event: ETB 6,500.00 plus VAT, ETB 7,475.00 in all.

> [!NOTE]
> An invoice registered with the tax authority can only be corrected with a credit note (and, if needed, a new
> invoice). Evenbooks does not offer to edit or void it.

### Credit a cash sale

Open the cash sale and click **Issue a credit note**. The form is the same. Because the sale was paid on the spot, the
whole credit stays as the customer's credit: refund it from the credit note, or apply it to one of their invoices.

## Use the credit

When the credit note is approved, it settles what its own invoice still owes, as far as it goes. If the invoice was
already paid (or the credit is bigger than what was owed), the rest stays on the credit note as **Remaining credit**.

![A posted credit note with its original invoice and the remaining credit](shot:sales-credit-note-detail)

### Apply it to another invoice

1. Open the credit note from **Sales › Credit notes**. The panel shows **Credit left**.
2. Choose the **Invoice** (open invoices of the same customer, in the same currency).
3. Check the **Amount** and click **Apply credit**.

If the customer has no other open invoice, the credit simply waits on their account.

## Use a credit

A credit note with credit left is also listed under **Credits available** when you choose its customer in **Sales ›
Payments received › Receive a payment**. Click **Apply** beside it to spread it over several invoices at once, the
oldest first, or over an amount the customer owes by journal. See
[Use a credit](guide:sales/payments-received#use-a-credit).

## Undo an application

A credit note taken off an invoice can be put back, while both stay posted.

1. Open the credit note or the invoice. Its **Applied** list shows each settlement: what it is with, the date and the
   amount.
2. Click **Un-apply** beside the one to undo, check **Date un-applied**, and click **Un-apply**.

The invoice owes that amount again and the credit note has it as **Remaining credit** again. Neither document changes
otherwise, and the credit can be applied again, to the same invoice or another. This works for the application made
when the credit note was approved too. See [Undo an application](guide:sales/payments-received#undo-an-application)
for the rules on dates and closed books.

## Refund a customer

When the customer wants their money back rather than a credit:

1. Open the credit note (or, for an overpayment, the payment). Find the panel **Pay the credit back**.
2. Check the **Amount**: at most what is left.
3. Choose the account it is **Paid from**, the **Method** and the **Date**.
4. Add a **Cheque number (cheques only)** or a **Reference**.
5. Click **Record refund**. The refund opens.

If you pay a foreign-currency credit from an ETB account, enter what the account actually paid; the difference from the
credit's rate is an exchange gain or loss.

### Save a refund as a draft

If the refund is not ready yet, click **Save draft** instead of **Record refund**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Sales › Refunds**, customer and supplier refunds together. **Open** brings back
the credit note, supplier credit or payment with the refund panel filled in. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Record refund** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may pay a customer back (for a customer
refund) or record a supplier's refund (for a supplier refund).

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

### The refund list

**Sales › Refunds** lists the money given back to customers (**Customer refund**) and received back from suppliers
(**Supplier refund**), with the **Date**, **Name**, what it is **Applied to** and the **Amount**. Click the date to
open a refund.

![The refund list with a customer refund for a payment made twice](shot:sales-refunds-list)

In the demo company, Sheger Grand Hotel paid ETB 5,000.00 twice, and the second payment was refunded by bank transfer.

![A refund's page showing what it gives back and the panel to reverse it](shot:sales-refund-detail)

### Reverse a refund

If a refund did not go through (the transfer came back), open it and, under **Reverse this refund**, enter the
**Date** and **Reason** and click **Reverse refund**. The credit is back on the customer's account.

## The credit note list

**Sales › Credit notes** lists every credit note with its **Date**, **No.**, **Customer**, **Original invoice**,
**Amount**, **Open balance** and **Status**.

![The credit note list with the original invoice of each credit note](shot:sales-credit-notes-list)

## What happens in your books

| Action | Debit | Credit |
| --- | --- | --- |
| Approve a credit note | Sales or the line's income account (before tax); VAT payable (tax) | Accounts receivable (total) |
| Goods came back into stock | Inventory (at the cost they left with) | Cost of goods sold |
| Apply credit to an invoice | Nothing new posts: the credit and the invoice are matched in Accounts receivable | |
| Refund a customer | Accounts receivable | The bank, cash or mobile money account |
| Reverse a refund | The refund's entry is reversed | |

A credit note reduces your sales and the VAT you owe in the period of its date.

## Who can do what

| Role | Credit notes and refunds |
| --- | --- |
| Owner, Admin, Accountant | Issue, approve and apply credit notes; refund customers; reverse refunds. |
| Bookkeeper, Sales | Write credit notes as drafts and send them for approval; apply credit and un-apply it. They cannot refund. |
| Approver | Approve credit notes. |

## Related

- [Create and send invoices](guide:sales/invoices)
- [Cash sales](guide:sales/cash-sales)
- [Payments received](guide:sales/payments-received)
- [VAT](guide:tax/vat)
