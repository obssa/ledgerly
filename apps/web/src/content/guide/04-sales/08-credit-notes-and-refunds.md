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
2. Click **More**, then **Issue a credit note**.
3. Check the **Credit note no.** (the next in the sequence; type your own if your company allows it, each number
   once) and the **Date** (the invoice's date or later).
4. In **Reason (printed on the credit note)**, say why, for example "Two bags returned, damaged in transit". Required.
5. The **Lines credited** start as a copy of the invoice's lines. Keep the lines being credited and change their
   **Qty** or **Unit price**; remove the others with **×**.
6. If the goods came back, tick **The goods came back into stock**. Leave it off for a price correction on goods the
   customer keeps.
7. Check the **Credit** total, then click **Save and close**. The credit note is saved and posted in one step, and
   opens on its own page. If your role cannot post, the bar says "Saving sends it for approval.", and it waits for
   someone who can.

To keep it unposted for now, click **Save draft** instead, and post it later with **Post** at the top of its page. If
it cannot be posted (the period is closed, for example), it is kept as a draft and its page says why.

![The credit note form with the reason, the restock box and the lines copied from the invoice](shot:sales-credit-note-new)

The customer, currency and exchange rate are the invoice's, and each line keeps the invoice line's tax (a customer
exempt from VAT keeps **VAT exempt**). Its lines are above zero, as the credit note itself takes the amount away: a minus
in **Qty** or **Unit price** is refused as you type, with Save off. The credit notes of one invoice can never add up to more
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

1. Open the credit note from **Sales › Credit notes** and click **Apply credit**, at the top of the page. The pop-up
   shows the **Credit left**.
2. Choose the **Invoice** (open invoices of the same customer, in the same currency).
3. Check the **Amount** and click **Apply credit**. More than the credit left, or than the invoice owes, shows in red
   with the reason, and the button stays off.

If the customer has no other open invoice, the credit simply waits on their account.

In another currency, the credit note keeps the rate of the invoice it corrects, and the invoice you apply it to may
have been entered at another rate. Applying it then books the difference to exchange gains and losses, so Accounts
receivable in the trial balance and the customer's open invoices keep agreeing. For example, USD 30.00 of a credit
note at 130 (ETB 3,900.00) settling USD 30.00 of an invoice at 128 (ETB 3,840.00) books an exchange gain of
ETB 60.00. Un-applying it reverses that entry.

## Use a credit

A credit note with credit left is also listed under **Credits available** when you choose its customer in **Sales ›
Payments received › Receive a payment**. Click **Apply** beside it to spread it over several invoices at once, the
oldest first, or over an amount the customer owes by journal. See
[Use a credit](guide:sales/payments-received#use-a-credit).

## Undo an application

A credit note taken off an invoice can be put back, while both stay posted.

1. Open the credit note or the invoice and click the **Applied** tab in the panel beside it. It lists each
   settlement: what it is with, the date and the amount.
2. Click **Un-apply** beside the one to undo, check **Date un-applied**, and click **Un-apply**.

The invoice owes that amount again and the credit note has it as **Remaining credit** again. Neither document changes
otherwise, and the credit can be applied again, to the same invoice or another. This works for the application made
when the credit note was approved too. See [Undo an application](guide:sales/payments-received#undo-an-application)
for the rules on dates and closed books.

## Fix a mistake on a credit note

A posted credit note with a wrong quantity, price, date or reason is edited in place, like an invoice. On the credit
note, click **More**, then **Fix a mistake**: the pop-up shows whether it can be edited now.

1. Open the credit note from **Sales › Credit notes**.
2. If its credit is applied, un-apply it first: on the **Applied** tab, click **Un-apply** beside each one (see
   [Undo an application](guide:sales/credit-notes-and-refunds#undo-an-application)). Approving a credit note applies
   it to its own invoice, so most credit notes need this step.
3. Click **Edit**, at the top of the page.
4. In **What changed and why**, say what you are correcting, for example "Three bags came back, not two". Required.
5. Change the **Date**, the **Reason (printed on the credit note)** or the **Lines credited**.
6. Click **Save and close**. The credit note opens again with **Changes saved**.
7. Apply the credit again if it should settle an invoice: see
   [Apply it to another invoice](guide:sales/credit-notes-and-refunds#apply-it-to-another-invoice).

The credit note and its entry keep their numbers and show the new figures. An edit is not a reversal: the ledger, the
customer's statement and the reports show the credit note once, as it stands. **Activity** keeps the version before
with your name, the time and the reason.

Some things an edit never changes:

- The **Customer**, the **Currency** and the **Original invoice** stay as they are.
- Whether **the goods came back into stock** stays as it was chosen when the credit note was made. When they did come
  back, changing a quantity moves the stock with it, and no more of a product can come back than the invoice sold.
- The credit notes of one invoice still cannot add up to more than the invoice.

A credit note cannot be edited while its credit is applied or has been paid back (un-apply it, or reverse the refund,
first), or once it is registered with the tax authority. The **Fix a mistake** pop-up then says why.

When the credit note is dated in a closed period, clicking **Edit** opens a box, **This period is closed**, before
anything changes. An owner or admin clicks **Yes, edit it** to go on or **Cancel** to leave it; everyone else sees
**Ask an owner or admin**. See [Close the books](guide:accounting/close-the-books).

## Refund a customer

When the customer wants their money back rather than a credit:

1. Open the credit note and click **More**, then **Pay the credit back**. For an overpayment, open the payment and
   find the panel **Pay the credit back**.
2. Check the **Amount**: at most what is left. More shows in red, and **Save and close** stays off.
3. Choose the account it is **Paid from**, the **Payment method** and the **Date**.
4. Add a **Cheque number (cheques only)** or a **Reference**.
5. Click **Save and close**. The refund is recorded and opens.

If you pay a foreign-currency credit from an ETB account, enter what the account actually paid; the difference from the
credit's rate is an exchange gain or loss.

### Save a refund as a draft

If the refund is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Sales › Refunds**, customer and supplier refunds together. **Open** brings back
the credit note, supplier credit or payment with the refund form filled in. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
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

A refund's page has **Edit** in the bar at the top, and the menus **Print** and **More** (**Fix a mistake**, **Reverse**).
Beside it, a panel shows the amount and its **Activity**.

![A refund's page showing what it gives back and the panel beside it](shot:sales-refund-detail)

### Edit a refund

A recorded refund with a wrong date, account, method, reference or amount is edited in place.

1. Open the refund and click **Edit** (in the bar, or in **More › Fix a mistake**).
2. In **Reason for the change**, say why. Required.
3. Change the **Amount** (at most what the credit or the payment has left, counting this refund), the account, the
   **Payment method**, the **Date**, the **Cheque number** or the **Reference**.
4. Click **Save and close**.

The refund and its entry keep their numbers and show the new figures, and the lists and reports show the refund once,
as it stands. The credit note, supplier credit or payment it gives back has that much less left. The **History** keeps
the version before the change. Who the refund is for, its currency and what it gives back never change: for those,
reverse the refund and record it again.

A refund cannot be edited while its account is inactive (make it active again first), or once it is reversed; the
**Fix a mistake** pop-up says why. One the bank already agrees with (reconciled, or matched to a bank statement line),
or dated in closed books, is edited or reversed after Evenbooks asks first, in a box that says what the change touches;
in closed books only an owner or admin can go ahead.

### Reverse a refund

If a refund did not go through (the transfer came back), open it and click **More**, then **Reverse**. In the pop-up,
enter the **Date** and **Reason** and click **Reverse refund**. The credit is back on the customer's account.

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
| Apply it in another currency, the invoice at another rate | Accounts receivable at the credit note's rate; exchange loss, if any | Accounts receivable at the invoice's rate; exchange gain, if any |
| Refund a customer | Accounts receivable | The bank, cash or mobile money account |
| Reverse a refund | The refund's entry is reversed | |

A credit note reduces your sales and the VAT you owe in the period of its date.

## Who can do what

| Role | Credit notes and refunds |
| --- | --- |
| Owner, Admin, Accountant | Issue, approve and apply credit notes; refund customers; reverse refunds. |
| Bookkeeper, Sales | Write credit notes as drafts and send them for approval; apply credit and un-apply it. They cannot refund. |
| Owner, Admin, Accountant, Bookkeeper | Edit a posted credit note or a recorded refund. A custom role needs **Edit posted invoices and bills**. |
| Approver | Approve credit notes. |

## Related

- [Create and send invoices](guide:sales/invoices)
- [Cash sales](guide:sales/cash-sales)
- [Payments received](guide:sales/payments-received)
- [VAT](guide:tax/vat)
