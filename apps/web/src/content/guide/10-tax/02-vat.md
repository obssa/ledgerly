---
title: VAT
summary: Turn on VAT registration, charge and reclaim VAT, check the VAT return worksheet, record the return as filed and record its payment.
---

Evenbooks charges VAT on your sales, reclaims the VAT on your purchases and builds the VAT return from your books. In
Ethiopia the standard rate is 15%, with zero-rated and exempt supplies at 0%. This page follows the VAT cycle from
registration to paying the tax authority.

## Before you start

- Your company's TIN is set in [the company profile](guide:settings/company-profile).
- Your customers and suppliers have their TIN where they have one: it appears on the worksheet next to each document.

## Turn on VAT registration

VAT registration is set in the company's accounting settings. Only an owner or admin can change it.

1. Go to **Settings › Accounting**.
2. Under **VAT registration**, tick **The company is registered for VAT**.
3. In **VAT registration number**, enter the number from your registration certificate. It is required.
4. In **Registered for VAT from**, enter the date your registration takes effect. Leave it empty if the company was
   registered before its books started in Evenbooks.
5. Click **Save accounting settings**.

### What registration turns on

From the registration date:

- Sales forms offer the VAT rates (**VAT 15%**, **VAT zero-rated**, **VAT exempt**) and charge VAT.
- The VAT on bills and expenses is reclaimed as input VAT, instead of staying in their cost.
- VAT returns, the filing calendar and reminders appear in the Tax centre.
- Invoices print as a **Tax invoice** with the VAT registration number.

A company that is not registered charges no VAT on its sales, keeps the VAT it pays on bills and expenses as part of
their cost, and files no VAT return. Withholding tax is not affected either way.

> [!IMPORTANT]
> Before the registration date, a sale cannot carry a VAT rate. If you try, Evenbooks stops with "The company is not
> registered for VAT, so this sale cannot carry a VAT rate. Choose no tax, or set the VAT registration in Settings,
> Accounting." Bills dated before the registration keep their VAT in the cost.

## VAT on sales

On an invoice, quote, sales order or cash sale, choose a tax rate on each line. **Amounts are** says whether the prices
you type are **Exclusive of tax** or **Inclusive of tax**; the company's default is set in **Settings › Accounting**.

Under each line's amount the form shows its tax: **+ VAT 15%: 150.00** when the tax is added, or **Includes VAT 15%:
150.00 · Net 1,000.00** when the amount already includes it. It works the same on bills, expenses, purchase orders
and the category lines of a bill or expense. The totals show the tax of each rate and what it is on (**VAT 15% on
1,000.00**) and, with amounts that include tax, **Tax included in the amounts**. A credit note or supplier credit is
worked out the way the invoice or bill it corrects was.

Choose **Out of scope of tax** for a sale that is outside VAT altogether: it carries no tax and never appears on the
return.

**What posts:** approving an invoice to Sheger Grand Hotel for ETB 46,000.00 plus VAT 15% debits Accounts receivable
ETB 52,900.00, credits Sales ETB 46,000.00 and credits VAT payable (output VAT) ETB 6,900.00. A credit note reverses
the same accounts. See [Invoices](guide:sales/invoices).

## VAT on bills and expenses

On a bill, enter the supplier's own invoice number in **Bill no.** and choose the VAT rate the supplier charged on
each line. The worksheet lists that number beside the bill, because it is the number your input VAT is claimed on.
Expenses work the same way.

**What posts:** approving a bill from Addis Packaging PLC for ETB 40,000.00 plus VAT debits the expense or stock
account ETB 40,000.00, debits VAT receivable (input VAT) ETB 6,000.00 and credits Accounts payable ETB 46,000.00. See
[Bills](guide:purchases/bills).

## Reverse charge on services bought from abroad

> [!NOTE]
> Reverse charge is built but switched off. It is turned on for your company once your tax adviser confirms the rule.
> Until then, nothing about it shows.

When it is on, a VAT rate can be added in **Tax › Tax rates** with **Reverse charge: VAT on services bought from
abroad** ticked. Use that rate on a bill or expense line for a service from a supplier outside the country (a software
licence, a consultant abroad). The supplier is owed the price only: the bill charges no VAT. When the bill is approved,
Evenbooks posts the VAT your company accounts for itself:

| Account | Debit | Credit |
| --- | --- | --- |
| VAT receivable (input VAT) when registered for VAT on the bill's date, otherwise the line's expense account | VAT at the rate | |
| VAT payable (output VAT) | | VAT at the rate |

For example, a software licence of ETB 2,000.00 at a 15% reverse-charge rate: Accounts payable ETB 2,000.00, and
ETB 300.00 both owed and reclaimed. The VAT return worksheet shows it on the sales side as **Reverse charge on imported
services** and on the purchases side beside the bill. A reverse-charge rate cannot be used on a sale or on a manual
journal.

## Check the VAT return worksheet

1. Go to **Tax › Tax centre**. The **VAT** tab opens.
2. Click **Period**, and in **Report period** choose the month (usually **Last month**) and click **Run report**.
3. Read the **Figures** card:
   - **Output VAT (sales)**: the VAT you charged.
   - **Input VAT (purchases)**: the VAT you reclaim.
   - **Net for the period** and **Credit brought forward**: shown when an earlier VAT return left a credit. The credit
     links to the return it comes from.
   - **Due to the authority**: output less input, less any credit brought forward. When input and the credit are larger,
     this reads **Credit carried forward**: the amount set against the next returns.
4. Under **By rate**, check the **Sales** and **Purchases** tables: the taxable amount and the tax at each rate.
   Click an amount to narrow the documents below to that rate, each with its amount at the rate and a total that
   equals the amount you clicked. Click the **×** beside the rate to list every document again.
5. Check **Sales documents** and **Purchase documents**: each document with its date, number, the other party's
   reference, name, TIN, taxable amount, tax and gross. A document in another currency also shows its currency and
   rate; its amounts are in birr at the document's own rate. A manual journal whose lines carry a tax code is listed
   here too, as a **Journal**: see [Tax on a journal line](guide:accounting/journal-entries#tax-on-a-journal-line).
   So is a bank deposit whose other money carries a tax code, as **Bank deposit** and its number (DEP-2): see
   [Tax on a deposit line](guide:banking/bank-deposits#tax-on-a-deposit-line).
6. If **Not explained by a current document** appears, open each entry and make sure it belongs in this period.

![The sales documents of the VAT worksheet, each with its TIN, taxable amount and VAT](shot:tax-vat-documents)

> [!TIP]
> A figure looks wrong? Click the document number to open it. A posted invoice or bill can be corrected while its
> period is open; the worksheet updates at once.

## Record the return as filed

You file the return on the tax authority's own system. Then record it in Evenbooks, so the figures are kept and the
period is protected.

1. File the return with the tax authority and note the receipt or acknowledgement number.
2. In the Tax centre, open the period you filed (the **VAT** tab, the right **Report period**).
3. In **Record the return as filed**, set **Filed on** to the day you filed. It must be after the period ends and no
   later than today.
4. In **Authority's reference**, enter the receipt or acknowledgement number.
5. Click **Record as filed**. The return opens on its own page.

The form appears only when the period has ended, your role can file returns, the company is registered for VAT, and no
VAT return already covers part of the period.

> [!WARNING]
> Filing keeps the figures exactly as they are and locks the period for VAT. After this, nothing that touches VAT
> payable or VAT receivable can be posted with a date inside the period: Evenbooks refuses it with "The vat return
> for … is filed …: date the entry after the period, or correct it in a later return". A filed return cannot be
> changed or removed. Put any correction in a later return.
>
> Editing a posted invoice, bill or expense dated in the period is still possible when its VAT stays exactly as filed:
> a description, an address, an income or expense account, or another day in the same period. An edit that changes the
> VAT, or moves the document out of the period, is refused with "… was filed on …: this edit changes the tax in it".

## Settle a VAT return

Settling records what you paid the tax authority and clears the VAT accounts for the period.

1. Open the return: in **Returns filed**, click **VAT** on its row (or click its status in the filing calendar).
2. In **Record the payment**, set **Paid on** to the day the money left. It must be after the period and no later
   than today.
3. In **Paid from**, choose the bank, wallet or cash account you paid from. It must be in birr.
4. Click **Record payment of …** (the button shows the amount due).

![A filed VAT return with its reference, the payment form and the figures as filed](shot:tax-return-filed)

The **Settled** field then links to the journal entry, and the return shows **Paid**.

### What posts when you settle

With output VAT of ETB 48,300.00 and input VAT of ETB 21,150.00, one journal entry is posted on the payment date:

| Account | Debit | Credit |
| --- | --- | --- |
| VAT payable (output VAT) | ETB 48,300.00 | |
| VAT receivable (input VAT) | | ETB 21,150.00 |
| Bank account | | ETB 27,150.00 |

When a credit was brought forward from an earlier return, it is set against the output VAT too: the bank pays only
what is left, and VAT receivable is credited with the input VAT and the credit used.

When input VAT and any credit brought forward are larger than output VAT, nothing is paid: the button reads **Set the
input VAT and any credit against it**, and the entry debits VAT payable and credits VAT receivable by the output VAT
only. The rest stays in VAT receivable as your credit. When a return has no output VAT at all, there is nothing to
settle and no payment form.

## A VAT credit carried forward

When a month's input VAT is larger than its output VAT, the difference is a credit. It is carried to the next VAT
return and set against what that return owes, until it is used. For example:

| Month | Output VAT | Input VAT | Credit brought forward | Due to the authority | Credit carried forward |
| --- | --- | --- | --- | --- | --- |
| December | ETB 1,200.00 | ETB 3,000.00 | ETB 0.00 | ETB 0.00 | ETB 1,800.00 |
| January | ETB 1,500.00 | ETB 300.00 | ETB 1,800.00 | ETB 0.00 | ETB 600.00 |
| February | ETB 3,000.00 | ETB 900.00 | ETB 600.00 | ETB 1,500.00 | ETB 0.00 |

Settling February pays ETB 1,500.00 from the bank and credits VAT receivable with ETB 1,500.00: the month's input VAT
of ETB 900.00 and the ETB 600.00 credit.

The credit comes from the last VAT return filed before the period, and it is used once. Each return keeps its credit
brought forward and carried forward as filed, and the **Due** column of **Returns filed** shows what it owed after the
credit. A return filed before Evenbooks carried credits forward passes on only its own month's credit.

> [!NOTE]
> File your VAT returns in order, month after month, so each one picks up the credit of the one before it.

## Who can do what

Owners, admins and accountants can record returns as filed and settle them. Viewers can look. Only owners and admins
change the VAT registration. See [Team and roles](guide:settings/team-and-roles).

## Related

- [The Tax centre](guide:tax/tax-centre)
- [Tax calendar and reminders](guide:tax/tax-calendar-and-reminders)
- [Accounting settings](guide:settings/accounting-settings)
- [Close the books](guide:accounting/close-the-books)
