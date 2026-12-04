---
title: Cash sales
summary: Record a sale the customer paid for on the spot, in cash, by card, transfer or mobile money, without an invoice to collect.
---

A cash sale (a sales receipt) is a sale paid at the moment it happens: a customer at the Hawassa shop pays for five bags
of coffee in cash, or by telebirr at the counter. There is nothing to collect later, so instead of an invoice and a
payment you record one cash sale. It is recorded and posted at once, into the bank, cash or mobile money account the
money went into.

## Before you start

- [Add the customer](guide:sales/customers). For walk-in customers, many businesses keep one customer called, for
  example, "Walk-in customer".
- Make sure the account the money goes into exists: see
  [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

## Record a cash sale

1. Go to **Sales › Cash sales** and click **+ Record a cash sale**. You can also click **New** at the top of any page
   and choose **Cash sale**.
2. In **Customer**, choose the customer.
3. In **Till slip or transaction number**, enter the card or wallet transaction number if you have one (optional).
4. In **Received into**, choose the account the money went into, for example the cash box or the bank account.
5. In **Paid by the customer**, choose how they paid: **Cash**, **Card**, **Bank transfer**, **Mobile money (telebirr,
   M-PESA …)**, **Cheque** or **Other**.
6. Check the **Sales receipt no.** and the **Sale date**.
7. Add the lines: **Product/service**, **Qty**, **Unit price** and **Tax** on each. Click **+ Add line** for more.
   For a customer exempt from VAT, new lines start on **VAT exempt**.
8. Check the **Total**, then click **Record cash sale**. The cash sale opens.

![The cash sale form with the customer, the account the money went into and a line of roasted coffee](shot:sales-cash-sale-new)

The other fields (currency, amounts inclusive or exclusive of tax, salesperson, warehouse, message, tags and
attachments) work as on an invoice: see [the invoice form](guide:sales/invoices#the-invoice-form).

> [!TIP]
> Selling from stock at a counter? When your products have barcodes, the form shows **Scan or type a barcode**. Click
> into it and scan each product (or type the code and press <kbd>Enter</kbd>): a scanned product adds a line, or one
> more on its line if it is already there.

> [!NOTE]
> A company that is not registered for VAT cannot put a VAT rate on a cash sale. See
> [Accounting settings](guide:settings/accounting-settings).

## The cash sale list

**Sales › Cash sales** shows every cash sale, newest first, with its **Date**, **No.**, **Customer**, **Reference no.**,
**Deposit to** (the account the money went into) and **Amount**. A voided one is marked **Void**. In the demo company
you will see a sale to Tomoca Café Bole of five bags of roasted Yirgacheffe coffee.

![The cash sale list with the account each sale went into](shot:sales-cash-sales-list)

Click a number to open the cash sale. It shows the customer, **Date**, **Slip**, **Received into** and **Paid by**,
the lines, the **Total received**, and its **Transaction journal**.

![A cash sale with its lines, the total received and the account it went into](shot:sales-cash-sale-detail)

## Correct a cash sale

A cash sale is posted the moment it is recorded, so it has no draft to edit. Choose one of these:

### Void it

For a sale entered by mistake (wrong customer, entered twice):

1. Open the cash sale.
2. Under **Void this cash sale**, type the **Reason**.
3. Click **Void cash sale**.

The entry is reversed, any goods come back into stock and the number is kept. Then record it again correctly.

### Issue a credit note

For goods returned or a price taken off afterwards, or when the sale is registered with the tax authority (a registered
sale is corrected with a credit note, not voided):

1. Open the cash sale and click **Issue a credit note**.
2. Fill in the credit note as described in [Credit notes and refunds](guide:sales/credit-notes-and-refunds).

Because the sale was paid on the spot, the credit stays as the customer's credit. Give the money back from the credit
note with a refund, or apply it to one of their invoices.

> [!WARNING]
> Voiding cannot be undone. Void only a sale that should never have been recorded; for a return, issue a credit note.

## What happens in your books

| Action | Debit | Credit |
| --- | --- | --- |
| Record a cash sale | The account it was received into (total) | Sales or the line's income account (before tax); VAT payable (tax) |
| Stock product sold | Cost of goods sold | Inventory (at cost) |
| Void | The entry is reversed; goods come back into stock | |

Nothing goes through Accounts receivable: the money is already in. Where e-invoicing applies, a cash sale is registered
with the tax authority like an invoice.

## Who can do what

- Recording a cash sale needs the right to write invoices and to receive money: Owner, Admin, Accountant, Bookkeeper
  and Sales.
- Voiding needs the right to edit posted documents: Owner, Admin, Accountant and Bookkeeper.

## Related

- [Create and send invoices](guide:sales/invoices)
- [Credit notes and refunds](guide:sales/credit-notes-and-refunds)
- [Transfers and cash counts](guide:banking/transfers-and-cash-counts)
