---
title: Cash sales
summary: Record a sale the customer paid for on the spot, in cash, by card, transfer or mobile money, without an invoice to collect, save it as a draft to finish later, and edit it when a mistake was made.
---

A cash sale (a sales receipt) is a sale paid at the moment it happens: a customer at the Hawassa shop pays for five bags
of coffee in cash, or by telebirr at the counter. There is nothing to collect later, so instead of an invoice and a
payment you record one cash sale. It is recorded and posted at once, into the bank, cash or mobile money account the
money went into. If you are not ready to post it yet, save it as a draft and post it later.

## Before you start

- [Add the customer](guide:sales/customers). For walk-in customers, many businesses keep one customer called, for
  example, "Walk-in customer".
- Make sure the account the money goes into exists: see
  [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

## Record a cash sale

1. Go to **Sales › Cash sales** and click **+ Record a cash sale**. You can also click **New** at the top of any page
   and choose **Cash sale**.
2. In **Customer**, choose the customer.
3. In **Till slip or transaction number**, enter the card or wallet transaction number if you have one (optional). If
   another cash sale to the same customer already has it, a note says so as you type; you can still save.
4. In **Received into**, choose the account the money went into, for example the cash box or the bank account.
5. In **Payment method**, choose how they paid: **Cash**, **Card**, **Bank transfer**, **Mobile money**, **Cheque**,
   **Other**, or one of your company's own, such as **Telebirr**. **+ Add new** adds another: see
   [Payment methods of your own](guide:sales/payments-received#payment-methods-of-your-own).
6. Check the **Sales receipt no.** and the **Sale date**. The number is the next in the sequence for that date; keep
   it, or type your own. One already used is said as you type, with the next free number to take instead.
7. Add the lines: **Product/service**, **Qty**, **Unit price** and **Tax** on each. Click **+ Add line** for more.
   For a customer exempt from VAT, new lines start on **VAT exempt**.
8. If the customer withheld tax, click **+ Add withholding** beside **+ Add line** and enter it in the **Withholding**
   card, with **Their certificate number**: see [When a customer withholds on a cash sale](guide:tax/withholding#when-a-customer-withholds-on-a-cash-sale).
9. Check the **Total**, then click **Save and close**. The cash sale is posted and opens. **Save and new** posts it
   and opens an empty cash sale for the next one. Or click **Save draft** to keep it without posting: see
   [Save a draft and post it later](#save-a-draft-and-post-it-later).

![The cash sale form with the customer, the account the money went into and a line of roasted coffee](shot:sales-cash-sale-new)

The other fields (currency, amounts inclusive or exclusive of tax, salesperson, warehouse, message, tags and
attachments) work as on an invoice: see [the invoice form](guide:sales/invoices#the-invoice-form). A line can be below
zero, for example bottles returned, and the total counts it as you type; the total of a cash sale is above zero, as it
is money received. See [A line below zero](guide:sales/invoices#a-line-below-zero).

> [!TIP]
> Selling from stock at a counter? When your products have barcodes, the form shows **Scan or type a barcode**. Click
> into it and scan each product (or type the code and press <kbd>Enter</kbd>): a scanned product adds a line, or one
> more on its line if it is already there.

> [!NOTE]
> A company that is not registered for VAT cannot put a VAT rate on a cash sale. See
> [Accounting settings](guide:settings/accounting-settings).

## Save a draft and post it later

Use a draft when the sale is not final yet, for example the customer is still choosing, or a shop's sales are entered
during the day and checked before they go into the books.

1. Fill in the form as far as you can, then click **Save draft**. Everything the form checks on posting is checked now
   too, so a draft can be posted later without more changes.
2. The draft opens, marked **Draft**, with the number it will keep. Nothing is in the books yet: no sale or money is
   recorded and no stock leaves the warehouse.
3. To change it, click **Edit draft**, make the changes and click **Save draft** again, or **Save and close** to post
   it in the same step.
4. When it is ready, click **Post** in the bar at the top of its page. It is posted exactly as if you had clicked
   **Save and close** on the form, and keeps its number. Where e-invoicing applies, it is registered when it is posted, not before.

If the sale cannot be posted when you save it (the period is closed, for example), nothing is lost: it
is kept as a draft, and a message at the top of its page says why. Put it right with **Edit draft**, then post it.

A draft that should not be posted at all is voided: click **More**, then **Void**, type the **Reason** in the pop-up
and click **Void cash sale**. Nothing was posted, so nothing is reversed; the number is kept, marked **Void**.

> [!NOTE]
> If someone else changed the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## The cash sale list

**Sales › Cash sales** shows every cash sale, newest first, with its **Date**, **No.**, **Customer**, **Reference no.**,
**Deposit to** (the account the money went into) and **Amount**. A voided one is marked **Void**, and one not posted
yet **Draft**. Click **Show drafts only** to see the drafts still to finish. In the demo company
you will see a sale to Tomoca Café Bole of five bags of roasted Yirgacheffe coffee.

![The cash sale list with the account each sale went into](shot:sales-cash-sales-list)

Click a number to open the cash sale. It shows the customer, **Date**, **Slip**, **Received into** and **Payment method**,
the lines, the **Total received**, and its **Transaction journal**. The bar at the top has **Edit**, then the menus
**Print** and **More**; **More** has **Fix a mistake**, **Issue a credit note** and **Void** (see
[Correct a cash sale](#correct-a-cash-sale)). A draft has **Post** and **Edit draft** instead, and no journal
yet. Beside the sale, a panel shows the total received, with the tabs **Activity** and **Files** (and **E-invoice**
once it was sent to the tax authority). To keep the till slip or a photo with the sale, click **Files**, then
**Choose files**.

![A cash sale with its lines, the total received and the account it went into](shot:sales-cash-sale-detail)

### Print the receipt

Click **Print**, then **Print receipt**: the cash sale opens as a PDF beside the page, titled **Sales receipt**, for the
customer. It has your letterhead, **Sold to**, the date, the **Payment method** and the slip number, the lines, the
totals with tax for each rate, **Paid by** with how it was paid, **Balance due** 0.00, the total in words and a place
to sign as **Received by**. **Download PDF** saves it. A draft prints with **DRAFT** across the page, a void one with
**VOID**.

### Print a delivery note

When the goods go with someone, click **Print**, then **Delivery note**, on a posted cash sale. The delivery note for its
goods opens as a PDF in a new tab, without prices, with boxes for **Delivered by** and **Received by** to sign. It posts
nothing: the cash sale already took the goods out of stock. See
[Print a delivery note](guide:sales/sales-orders-and-delivery-notes#print-a-delivery-note).

## Correct a cash sale

A posted cash sale is never turned back into a draft (a draft is changed with **Edit draft**). Choose one of these:

### Edit it

For a mistake in what was recorded (the quantity, the price, the customer, the date, the account the money went into,
how it was paid, the slip number):

1. Open the cash sale and click **Edit** (in the bar, or in **More › Fix a mistake**).
2. Change what is wrong.
3. In **Reason for the change**, say why, for example "Three bags were sold, not two".
4. Click **Save and close**.

The cash sale keeps its number and shows the new figures, still paid; the lists and reports show it once, as it now
stands. To give it another number, type it in **Sales receipt no.** on the same form, or click **More**, then **Change
number**, on its page: each number is used once, and the one it had stays in its **History**. Its goods go back into stock and leave again at the new quantities. The version before is kept in its
**History** with your name, the time and the reason, and you can edit it again later if needed.

If the account the money went into is reconciled, or the sale is matched to a bank statement line, Evenbooks asks
first: click **Yes, edit it** to go on. If the books are closed for its date, an owner or admin confirms in the same
way; anyone else is asked to have an owner or admin do it.

A cash sale cannot be edited, and the **Fix a mistake** pop-up says why, when:

- it is registered with the tax authority: correct it with a credit note;
- a credit note was issued against it: void the credit note first, or correct the sale with another credit note;
- its VAT is in a VAT return already filed, and the edit changes that VAT.

### Void it

For a sale entered by mistake (wrong customer, entered twice):

1. Open the cash sale.
2. Click **More**, then **Void**.
3. In the pop-up, type the **Reason** and click **Void cash sale**.

The entry is reversed, any goods come back into stock and the number is kept. Then record it again correctly.

### Issue a credit note

For goods returned or a price taken off afterwards, or when the sale is registered with the tax authority (a registered
sale is corrected with a credit note, not voided):

1. Open the cash sale and click **More**, then **Issue a credit note**.
2. Fill in the credit note as described in [Credit notes and refunds](guide:sales/credit-notes-and-refunds).

Because the sale was paid on the spot, the credit stays as the customer's credit. Give the money back from the credit
note with a refund, or apply it to one of their invoices.

When the customer withheld tax on the sale, the credit note still credits the sale's value, and the tax withheld stays
in Withholding tax receivable: the customer's certificate stands, so it is still a credit against your profit tax. For
a sale of 2,300.00 with 60.00 withheld, a full credit note leaves 2,300.00 as the customer's credit, which you refund
in full. The page says so before you save. If the customer's certificate is cancelled instead, refund only what they
paid you, and ask your accountant to clear the rest of their credit against Withholding tax receivable with a journal.

> [!WARNING]
> Voiding cannot be undone. Void only a sale that should never have been recorded; for a return, issue a credit note.

## What happens in your books

| Action | Debit | Credit |
| --- | --- | --- |
| Save and close or Save and new, or post a draft | The account it was received into (total) | Sales or the line's income account (before tax); VAT payable (tax) |
| Tax withheld by the customer | Withholding tax receivable (the tax), and the account it was received into the rest | The total does not change |
| Save a draft | Nothing until it is posted | |
| Stock product sold | Cost of goods sold | Inventory (at cost) |
| Edit a posted cash sale | The entry is replaced by one with the new figures, under the same number; goods go back and leave again | |
| Void | The entry is reversed; goods come back into stock | |
| Print the receipt or a delivery note | Nothing | |

Nothing goes through Accounts receivable: the money is already in. Where e-invoicing applies, a cash sale is registered
with the tax authority like an invoice.

On a draft cash sale, **What will this do to my books?** shows the entry that posting it would make today, without
saving anything; the cost of stock products is marked **Estimate**. See
[See what a draft will post](guide:help/the-assistant#see-what-a-draft-will-post).

## Who can do what

- Recording a cash sale, and saving, changing and posting a draft, needs the right to write invoices and to receive
  money: Owner, Admin, Accountant, Bookkeeper and Sales.
- Editing a posted cash sale, and voiding one (posted or a draft), needs the right to edit posted documents: Owner,
  Admin, Accountant and Bookkeeper.

## Related

- [Create and send invoices](guide:sales/invoices)
- [Credit notes and refunds](guide:sales/credit-notes-and-refunds)
- [Transfers and cash counts](guide:banking/transfers-and-cash-counts)
