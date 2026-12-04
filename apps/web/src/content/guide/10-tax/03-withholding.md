---
title: Withholding tax
summary: Withhold tax when you pay a supplier, give them a certificate, record tax your customers withheld from you, and file and pay the withholding return.
---

Withholding tax is tax you keep back from a supplier's payment and pay to the tax authority for them. In Ethiopia
the rate is 3% of the price before VAT, or 30% when the supplier has no TIN, once a payment is above the threshold.
Evenbooks suggests the amount, keeps a register of every payment with tax withheld, and builds the monthly return.

## Before you start

- Each supplier's **TIN** is filled in. A supplier without a TIN is suggested the higher rate.
- A supplier with an exemption certificate is marked as exempt (see below).

## Mark a supplier as exempt

1. Open the supplier under **Purchases › Suppliers** and edit it.
2. Tick **Exempt from withholding tax**.
3. In **Exemption certificate**, enter the certificate's number or description. It is required when the box is ticked.
4. Save the supplier.

The supplier's page then shows "Exempt from withholding" with the certificate. Evenbooks refuses to withhold from
them: "… holds a withholding exemption certificate (…)". In the demo company, Yirgacheffe Coffee Farmers Cooperative
Union is exempt.

## Withhold tax when you pay a supplier

1. Go to **Purchases › Payments made** and start a new payment, or press <kbd>N</kbd> and choose **Payment made**.
2. Choose the supplier. Their open bills are listed.
3. Enter what you pay against each bill, or click **Pay all, with withholding**: every open bill is paid in full,
   the suggested tax is filled in, and **Amount paid** becomes what actually leaves the bank.
4. Check **Tax withheld**. Its hint shows the rule and what the payment is for, for example "WHT3: 3% of the price
   before VAT. This payment: goods 40,000.00, services 0.00; suggested 1,200.00.", or "within the thresholds, nothing
   to withhold".
5. In **Withholding receipt number**, enter the number of the receipt you give the supplier.
6. Fill in the date, method and **Paid from**, and save the payment.

The bills are settled by the amount paid plus the tax withheld. In the payments list, the **Withholding tax** column
shows what was kept back.

### How the suggestion is worked out

Evenbooks reads the bills you are paying and splits the price before VAT into goods and services:

- A bill line is **goods** when its product is not a service (a stock product, a non-stock product or a bundle), or,
  without a product, when it goes to a stock, cost of goods sold or fixed asset account.
- Any other line is a **service**, including a line with only an expense account, such as office supplies.
- When you pay part of a bill, the same share of its goods and services counts. Money paid beyond the bills (an
  advance) counts as services.

Goods and services are each tested against their own threshold: goods above ETB 20,000.00, services above
ETB 10,000.00. The rate applies to each part above its threshold. A mixed bill of ETB 17,000.00 goods and
ETB 5,000.00 services (plus VAT) is suggested nothing: neither part is above its threshold.

> [!IMPORTANT]
> The suggestion is advice: you confirm the amount. If a line is classed differently from what the law says for your
> purchase, type the right amount in **Tax withheld**.

The same suggestion, and the same **Tax withheld** and **Withholding receipt** fields, are on **Pay many bills** (one
per supplier, from the bills you tick) and on a scheduled payment when you confirm it. See
[Pay suppliers](guide:purchases/pay-suppliers).

### What posts

Paying Addis Packaging PLC a bill of ETB 46,000.00 (ETB 40,000.00 plus VAT), with 3% withheld:

| Account | Debit | Credit |
| --- | --- | --- |
| Accounts payable | ETB 46,000.00 | |
| Bank account | | ETB 44,800.00 |
| Withholding tax payable | | ETB 1,200.00 |

## Print the withholding certificate

1. Open the payment under **Purchases › Payments made**.
2. Next to **Withholding receipt**, click **Print it**.
3. Print it from your browser (<kbd>Ctrl</kbd> <kbd>P</kbd>), then sign and stamp it.

The certificate names your company and TIN as the withholding agent, the supplier and their TIN, the amount before
withholding, the part of it before VAT that the tax is on, the rate, the tax withheld and what was paid. The rate is
worked out on the price before VAT, so 3% withheld shows as 3%. If the payment is later reversed, the certificate shows
"Cancelled: the payment was reversed".

## When a customer withholds from you

When a customer pays you less because they withheld tax:

1. Record the payment under **Sales › Payments received**.
2. Enter what reached you in the amount, and the tax in **Tax withheld by the customer**.
3. In **Their certificate number**, enter the number on the certificate they gave you, and keep the certificate.

The invoice is settled by both together. Evenbooks debits Withholding tax receivable with the tax: it is a credit
against your profit tax, not part of the withholding return. See [Payments received](guide:sales/payments-received).

## Check the withholding return

1. Go to **Tax › Withholding**, or open **Tax › Tax centre** and click **Withholding tax**.
2. In **Report period**, choose the month and click **Run report**.
3. Read **Withheld from suppliers** and **Due to the authority**.
4. Check **Payments to suppliers with tax withheld**: each payment's **Date**, **Supplier**, **TIN**, **Certificate**,
   **Gross**, **Before VAT** and **Withheld**, with the totals. **Before VAT** is the price before VAT that the tax is
   on, in birr.

When customers withheld tax from you in the period, a second table lists those payments, under "Tax customers withheld
from payments to you (a credit against profit tax, not part of this return)".

![The withholding tab of the Tax centre with the register of payments to suppliers](shot:tax-withholding)

## File and settle the withholding return

Filing and settling work as for VAT (see [Record the return as filed](guide:tax/vat#record-the-return-as-filed)):

1. File with the tax authority, then, on the **Withholding tax** tab for that month, fill in **Filed on** and
   **Authority's reference** and click **Record as filed**.
2. On the return's page, in **Record the payment**, set **Paid on** and **Paid from**, and click **Record payment
   of …**.

Settling debits Withholding tax payable and credits the bank or cash account with the tax withheld. Filing locks the
period for the withholding accounts: a later correction goes in a later return.

> [!WARNING]
> Recording a return as filed cannot be undone, and settling posts a journal entry. Check the register against the
> receipts you issued before you record either.

## Turnover tax

The **Turnover tax** tab shows a worksheet only for a company that has a turnover tax rate. Ethiopia's country pack
has none, so the tab says "This company has no turnover tax", with a link to **Tax › Tax rates**, where an owner, admin
or accountant adds a TOT rate your tax adviser confirms. See [Tax rates](guide:tax/tax-centre#tax-rates).

## Related

- [The Tax centre](guide:tax/tax-centre)
- [Suppliers](guide:purchases/suppliers)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Tax calendar and reminders](guide:tax/tax-calendar-and-reminders)
