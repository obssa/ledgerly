---
title: Withholding tax
summary: Withhold tax when you pay a supplier or on a bill or an expense, give them a certificate, record tax your customers withheld from you, and file, pay and clear withholding.
---

Withholding tax is tax you keep back from a supplier's payment and pay to the tax authority for them. In Ethiopia
the rate is 3% of the price before VAT, or 30% when the supplier has no TIN, once a payment is above the threshold.
Evenbooks suggests the amount, keeps a register of every payment, bill, invoice, expense and cash sale with tax
withheld, and builds the monthly return.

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

A bill that already has its tax withheld on it (see [Add withholding to a bill](#add-withholding-to-a-bill)) is left out of
the suggestion, and the hint says so: "BILL-… already has tax withheld on it, so nothing more is suggested for it."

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

An expense or a bill that has tax withheld on it has the same certificate. Open the expense or the posted bill and
click **Print it** next to **Withholding receipt**, or choose **More › Withholding receipt**. A bill's certificate
says **Amount of the bill, before withholding** and **Payable to the supplier**, because the supplier is paid later.
When more than one tax is withheld, the certificate lists each tax with what it is on, in place of the one **Rate**.
A voided expense or bill shows "Cancelled" on its certificate.

## Withhold tax on an expense

An expense is paid on the spot, so the tax you keep back from the supplier is entered on the expense itself.

1. Record the expense under **Purchases › Expenses** as usual. See [Expenses](guide:purchases/expenses).
2. Click **+ Add withholding**, beside **+ Add line**. A **Withholding** card opens under the lines, with a line for the
   tax. When the country's rule applies to this supplier and these amounts, the line is the suggestion.
3. On the line, check the **Withholding tax** (one of your company's withholding taxes, for example "Withholding tax 3%
   (goods and services)"), what it is **On (before tax)** and the **Tax withheld**. The amount is the rate's part of
   what it is on, and both follow the expense's lines as you change them. To match the receipt, type its own amount;
   **Use it** goes back to the rate's. For a rate that is not in the list, choose **Another rate: type the amount**.
4. For a second tax withheld on the same expense, click **+ Add withholding** again. An expense takes up to 10 lines.
5. In **Withholding receipt number**, enter the number of the receipt you give the supplier.
6. Click **Save and close**.

Under **Totals**, a hint shows the rule and the expense's goods and services before VAT, for example "WHT3: 3% of the
price before VAT. This payment: goods 0.00, services 12,000.00; suggested 360.00.". Click **Add withholding of 360.00**
there to add the line, or **Use 360.00** when the line you have comes to another amount.

The totals show each withholding line under the **Subtotal**, for example "Withholding tax 3% (goods and services) on
12,000.00", then the **Total** (the expense, with VAT, as before), and after it **Less tax withheld** and **Paid to
the supplier**: what left the **Paid from** account. An expense saved before withholding had lines shows its amount as
one line, **Tax withheld**. The suggestion is worked out as on a payment (see
[How the suggestion is worked out](#how-the-suggestion-is-worked-out)); a line that is not a purchase, such as a loan
repaid, is left out. On an expense in another currency, the amount is converted at the expense's rate before it is
held against the thresholds, which are in birr: USD 111.00 of services at 134.523333 is ETB 14,932.09, above
ETB 10,000.00, so USD 3.33 is suggested.

Evenbooks refuses:

- a tax withheld below zero, or as much as the total: "The tax withheld is less than the total: the rest is what the
  supplier is paid.";
- any tax withheld from an exempt supplier: "This supplier holds a withholding exemption certificate: no tax is
  withheld.";
- an expense dated in a month whose withholding return is filed: "The withholding tax return for … was filed on …:
  date this after the period, or correct it in a later return."

Editing a posted expense can change the tax withheld or take it away; voiding the expense reverses it with the rest.

### What posts on an expense

Bookkeeping for November from Abebe Accounting Services, ETB 12,000.00 plus VAT ETB 1,800.00, paid by bank transfer, with
3% withheld (ETB 360.00):

| Account | Debit | Credit |
| --- | --- | --- |
| The line's account, 6900 Professional fees | ETB 12,000.00 | |
| VAT receivable | ETB 1,800.00 | |
| Withholding tax payable | | ETB 360.00 |
| Bank account | | ETB 13,440.00 |

The expense is in the withholding register with its number, and in the month's return. To print its certificate, open
the expense and click **Print it** next to **Tax withheld**, or **More › Withholding receipt**. It reads as a payment's
does, with "Cancelled: the expense was voided" once it is voided.

## Add withholding to a bill

When the tax is kept back as soon as the bill is recorded, not when it is paid, add it on the bill itself.

1. Record the bill under **Purchases › Bills** as usual. See [Bills](guide:purchases/bills).
2. Click **+ Add withholding**, beside **+ Add line**, and check the line in the **Withholding** card: the
   **Withholding tax**, what it is **On (before tax)** and the **Tax withheld**. It works as on an expense (see
   [Withhold tax on an expense](#withhold-tax-on-an-expense)): the country's rule suggests the line, the hint under
   **Totals** shows it, and a bill takes up to 10 lines.
3. In **Withholding receipt number**, enter the number of the receipt you give the supplier. If you write the receipt
   only when you pay, see [Enter a certificate number later](#enter-a-certificate-number-later).
4. Click **Save and close**.
5. To give the supplier the certificate, click **Print it** next to **Withholding receipt** on the posted bill. See
   [Print the withholding certificate](#print-the-withholding-certificate).

The totals show each withholding line under the **Subtotal**, then the **Total** (the bill, with VAT, as before), and
after it **Less tax withheld** and **Owed to the supplier**. The bill's **Balance due** is the total less the tax
withheld, so paying that amount settles it in full. The tax is owed to the authority from the bill's date: it is in
that month's withholding register and return, under the bill's number.

A bill from Abebe Accounting Services of ETB 12,000.00 plus VAT ETB 1,800.00, with 3% withheld (ETB 360.00):

| Account | Debit | Credit |
| --- | --- | --- |
| The line's account, 6900 Professional fees | ETB 12,000.00 | |
| VAT receivable | ETB 1,800.00 | |
| Withholding tax payable | | ETB 360.00 |
| Accounts payable | | ETB 13,440.00 |

Withhold on the bill or on its payment, not on both: when you pay a bill that has tax withheld on it, nothing more is
suggested for it.

### Type it as a line

You can also type the tax withheld as a line of the bill or the expense, in **Category details**, with a minus:

1. Enter what you bought as usual, with its tax code.
2. Click **+ Add line**. In **Category**, choose **Withholding tax payable**, write what it is in **Description**, and
   type the **Amount** with a minus, for example **-300.00**.
3. Enter the **Withholding receipt number** under the lines, if you have it, and click **Save and close**.

The amount is credited to **Withholding tax payable** and the supplier is owed that much less, or paid that much less
on an expense. It is the same tax withheld as with **+ Add withholding**: it follows the same rules, and it is on the
certificate and in the withholding return. Only the amount is yours to work out. The VAT does not change, because it is
charged on the full price. A book for ETB 10,000.00 plus VAT ETB 1,500.00, with a line of -300.00:

| Account | Debit | Credit |
| --- | --- | --- |
| The line's account, 5000 Cost of goods sold | ETB 10,000.00 | |
| VAT receivable | ETB 1,500.00 | |
| Withholding tax payable | | ETB 300.00 |
| Accounts payable | | ETB 11,200.00 |

Opened again, the form shows the line as you typed it. The saved page shows it with the totals, under the
**Subtotal**, by your description.

A supplier credit for such a bill gives back its part of the tax withheld: a credit for half of the bill takes back
half of the tax, and the supplier's credit is the rest. On the credit, **Give back the tax withheld** is ticked while
the bill still has a balance; untick it when the tax was already paid over and the receipt you gave stands. Editing a
posted bill can change the tax withheld or take it away, and voiding the bill reverses it with the rest. Evenbooks
refuses the same things as on an expense: tax withheld as much as the total ("The tax withheld is less than the
total: the rest is what is owed to the supplier."), any tax withheld from an exempt supplier, and a date in a month
whose withholding return is filed.

## When a customer withholds from you

When a customer pays you less because they withheld tax:

1. Record the payment under **Sales › Payments received**.
2. Enter what reached you in the amount, and the tax in **Tax withheld by the customer**.
3. In **Their certificate number**, enter the number on the certificate they gave you, and keep the certificate.

The invoice is settled by both together. Evenbooks debits Withholding tax receivable with the tax: it is a credit
against your profit tax, not part of the withholding return. See [Payments received](guide:sales/payments-received).
Under **Tax withheld by the customer**, the hint shows what is usual once you enter what the payment settles, for
example "WHT3: 3% of the price before VAT. This payment: goods 25,000.00, services 0.00; suggested 750.00.". Enter what
their certificate says, which may differ.

## When a customer withholds on a cash sale

1. Record the cash sale under **Sales › Cash sales**. See [Cash sales](guide:sales/cash-sales).
2. Click **+ Add withholding**, beside **+ Add line**. In the **Withholding** card, check the **Withholding tax**, what
   it is **On (before tax)** and the **Tax withheld**, and type the amount on their withholding certificate if it
   differs. The hint under **Totals** shows the usual amount, with **Add withholding of …** to add the line from there.
3. In **Their certificate number**, enter the certificate's number, and keep the certificate. Without it yet, see
   [Enter a certificate number later](#enter-a-certificate-number-later).
4. Click **Save and close**.

The sale itself does not change: its total, its VAT and its e-invoice are the full sale. The totals show each
withholding line under the **Subtotal**, and after the **Total**, **Less tax withheld** and **Received**, what went
into the **Received into** account. The receipt printed for the customer
shows "Tax withheld by you (certificate …)" and what they paid.

Ten bags of coffee to Sheger Grand Hotel, ETB 25,000.00 plus VAT ETB 3,750.00, with 3% withheld (ETB 750.00), received by bank
transfer:

| Account | Debit | Credit |
| --- | --- | --- |
| Bank account | ETB 28,000.00 | |
| Withholding tax receivable | ETB 750.00 | |
| Sales | | ETB 25,000.00 |
| VAT payable | | ETB 3,750.00 |

A stock product's cost posts as on any cash sale.

A credit note on such a sale credits its full value and leaves the tax withheld in Withholding tax receivable, because
the customer's certificate still stands: refund the customer the whole amount credited. See
[Issue a credit note](guide:sales/cash-sales#issue-a-credit-note).

## Add withholding to an invoice

When you know at the time of invoicing that the customer will withhold, add it on the invoice itself.

1. Record the invoice under **Sales › Invoices** as usual. See [Invoices](guide:sales/invoices).
2. Click **+ Add withholding**, beside **+ Add line**. In the **Withholding** card, check the **Withholding tax**, what
   it is **On (before tax)** and the **Tax withheld**. The hint under **Totals** shows the usual amount, with
   **Add withholding of …** to add the line from there.
3. In **Their certificate number**, enter the certificate's number when you have it. When it arrives later, with
   the payment or after it, see [Enter a certificate number later](#enter-a-certificate-number-later).
4. Click **Save and close**.

The invoice itself does not change: its total, its VAT and its e-invoice are the full sale. The totals show each
withholding line under the **Subtotal**, and after the **Total**, **Less tax withheld** and **Due from the customer**
(or the **Balance due**, when the invoice takes a deposit). The printed invoice shows the same rows. What the customer
owes is the total less the tax withheld, so their payment of that amount settles the invoice in full, and nothing more
is suggested under **Tax withheld by the customer** on the payment.

An invoice to Sheger Grand Hotel of ETB 25,000.00 plus VAT ETB 3,750.00, with 3% withheld (ETB 750.00):

| Account | Debit | Credit |
| --- | --- | --- |
| Accounts receivable | ETB 28,000.00 | |
| Withholding tax receivable | ETB 750.00 | |
| Sales | | ETB 25,000.00 |
| VAT payable | | ETB 3,750.00 |

A credit note for such an invoice gives back its part of the tax withheld, and the customer's credit is the rest.
**Give back the tax withheld** is ticked while the invoice still has a balance; untick it when the customer already
paid the tax over and their certificate stands. Withhold on the invoice or on its payment, not on both.

## Enter a certificate number later

A customer's withholding certificate often arrives with their payment or after it, and you may write a supplier's
receipt only when you pay the bill. By then the invoice or bill can no longer be edited, so the number is entered on
its own.

1. Open the invoice, bill, expense or cash sale. It must be posted and have tax withheld on it; it can be paid.
2. On an invoice, click **Enter it** next to **Their withholding certificate**, under the totals. On a bill, the link
   is next to **Withholding receipt**; on an expense or a cash sale, next to **Tax withheld**. The same is in
   **More**: **Enter certificate number**, or **Enter receipt number** on a bill or an expense.
3. Type the number and click **Save number**.

Once a number is there, the link reads **Change** and the menu **Change certificate number** or **Change receipt
number**: type the right number and, in **Why**, the reason. Leave the number empty to take it away.

Nothing else changes: the amounts, the entry in the books and what is due stay as they are. The number it had is kept
under **Activity**, with who changed it and when. The month's withholding worksheet shows the new number under
**Certificate**; a return already recorded as filed keeps the figures it was filed with.

You need the right to edit posted documents. When the books are closed for the document's date, only an owner or
admin can change the number. A draft takes its number on its form, a void document keeps what it had, and a credit
note or supplier credit has none: what it gives back is under the certificate of the invoice or bill it corrects.

## Pay the authority on a bill or an expense

Most companies pay the withholding by settling the return (see
[File and settle the withholding return](#file-and-settle-the-withholding-return)). If you pay the tax authority
through a bill or an expense instead, put the line on **Withholding tax payable**, above zero:

- The line carries no tax and is left out of any withholding base.
- On the **Withholding tax** tab, it is listed under **Paid to the tax authority on a bill or an expense**, and left out
  of the period's withheld figure: it pays tax already withheld, as settling a return does.
- Settling the return afterwards pays only what is left. Money paid to the authority after a period pays the oldest
  tax owed first, so it counts against that period's return.

For example, 60.00 was withheld from a supplier in November, and in December a bill from the tax authority has a line
of 25.00 on Withholding tax payable. Settling the November return in December records 35.00: Withholding tax payable
is debited 35.00 and the bank credited 35.00. Had the bill's line been the whole 60.00, nothing is left, and settling
says so instead of paying twice: "Already paid: 60.00 was paid to the tax authority after this period (bill
BILL-12-2026-0004), which covers this return."

A line below zero on **Withholding tax payable** is the opposite: tax you withhold from the supplier of that bill or
expense. See [Type it as a line](#type-it-as-a-line).

## Tax paid in advance

Withholding paid ahead of the profit tax, at customs for example, goes on a bill or an expense line on **Withholding
tax receivable**, above zero. Below zero it is refused: "A line on 1250 Withholding tax receivable is never below zero:
it is tax you paid in advance. Tax you withhold from a supplier goes on the withholding tax payable account." It is
listed under **Tax paid in advance on a bill or an expense** and, like tax customers withheld, is a credit against your
profit tax, not part of the withholding return.

## Clear tax customers withheld

Tax your customers withheld, and tax paid in advance, wait in Withholding tax receivable until you use them. Once your
profit tax return takes them as a credit, clear them:

1. Go to **Tax › Withholding** and choose the period.
2. Under **Clear tax withheld by customers**, choose **Use against profit tax** or **Write off to an expense** (a
   certificate never received, a credit the authority refused).
3. Set the **Date**, the **Amount** (at most what the account holds on that day) and the account: **2600 Income tax
   payable** to use it, or an expense such as **7100 Income tax expense** to write it off.
4. Type a **Note** saying why, and click the button.

One journal entry posts, and the register lists it under **Tax withheld by customers, cleared**. For example, with
ETB 4,000.00 of tax customers withheld, the profit tax return for the year takes ETB 3,600.00 as a credit, and a
customer never gave a certificate for the other ETB 400.00:

| Clearing | Debit | Credit |
| --- | --- | --- |
| Use against profit tax | 2600 Income tax payable ETB 3,600.00 | Withholding tax receivable ETB 3,600.00 |
| Write off to an expense | 7100 Income tax expense ETB 400.00 | Withholding tax receivable ETB 400.00 |

Evenbooks refuses more than the account holds ("Tax withheld by customers holds … on …: clear at most that."), a date
after today, and a date inside a month whose withholding return is filed. A clearing made by mistake is undone with
**Undo** on its row: it is reversed on the day you give, with a reason, and the tax is back to claim. Only roles that
file tax returns clear tax withheld or undo a clearing, and each one is in the audit log.


## Check the withholding return

1. Go to **Tax › Withholding**, or open **Tax › Tax centre** and click **Withholding tax**.
2. Click **Period**, and in **Report period** choose the month and click **Run report**.
3. Read **Withheld from suppliers** and **Due to the authority**.
4. Check **Payments, bills and expenses with tax withheld from suppliers**: each row's **Date**, **Supplier**,
   **TIN**, **Certificate**, **Gross**, **Before VAT** and **Withheld**, with the totals. **Before VAT** is the price
   before VAT that the tax is on, in birr.
5. Under it, check **By tax**: the total again, one row for each withholding tax.

The register lists bills and expenses with tax withheld too: under **Supplier**, each row says **Payment** or the
document's number, and opens it. A supplier credit that gave tax back is a row below zero. When customers withheld tax
from you in the period, a second table lists those payments, invoices and cash sales, under "Tax customers withheld on
payments, invoices and cash sales (a credit against profit tax, not part of this return)". Below them come the lines that paid the authority or paid tax in advance, the clearings, and **Balances**:
what Withholding tax payable and Withholding tax receivable hold at the end of the period. Any other entry on either
account (a manual journal, say) is listed under **Not explained by a current document**, with a **Payable** and a
**Receivable** column.

**By tax** is what the return asks for at each rate. Each row has the **Tax**, its **Rate**, how many **Documents**,
what the tax was **Withheld on** and the tax **Withheld**, and the rows add up to the total of the table above. A
bill, an invoice, an expense or a cash sale says its tax on each withholding line, so one document with two taxes is
in two rows. A line added with **Another rate: type the amount** is under **Tax withheld**. Tax typed on a payment
names no tax, so those payments are together under **On payments (no tax named)**. The table of tax customers
withheld has its own **By tax**. When you narrow the worksheet with **Filter**, both tables narrow alike, and the
export carries the same rows. **By tax** is left out when no document names a tax.

![The withholding tab of the Tax centre with the register of payments to suppliers](shot:tax-withholding)

## File and settle the withholding return

Filing and settling work as for VAT (see [Record the return as filed](guide:tax/vat#record-the-return-as-filed)):

1. File with the tax authority, then, on the **Withholding tax** tab for that month, fill in **Filed on** and
   **Authority's reference** and click **Record as filed**.
2. On the return's page, in **Record the payment**, set **Paid on** and **Paid from**, and click **Record payment
   of …**. Above the button, the form shows what will be paid on the day chosen and, when some of it was already
   paid to the authority after the period, those payments.

Settling debits Withholding tax payable and credits the bank or cash account with what is still owed: the tax withheld
in the period, less what was paid to the authority after it, on a bill, an expense or an earlier return's settlement
(see [Pay the authority on a bill or an expense](#pay-the-authority-on-a-bill-or-an-expense)). Returns can be settled
in any order: each pays its own. Filing locks the period for the withholding accounts: a later correction goes in a
later return.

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
