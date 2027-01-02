---
title: Accounting settings
summary: The foundation of the books, dates, tax defaults, VAT registration, approval limits, closed periods and foreign currencies.
---

**Settings › Accounting** holds the rules your books are kept by: their currency, calendar and fiscal year, how dates
are written, how tax works on new documents, whether the company is registered for VAT, when a second person must
approve, which periods are closed, and the foreign currencies you deal in.

## Before you start

| What | Who can change it |
| --- | --- |
| The **Books** form (foundation, dates, tax, VAT, approval) | Owners and admins |
| **Close the books up to** (moving the lock date forward) | Accountants, owners and admins |
| Reopening a closed period | Owners and admins, with a reason |
| Adding and turning off currencies | Owners and admins |
| **Enter a rate** | Accountants, owners and admins |
| **Official rates** (offering them, and which figure) | Owners and admins |

Everyone else can read the page.

![The Accounting settings page with the Books form, the fiscal year, closed periods and currencies](shot:settings-accounting)

## Foundation of the books

| Field | What it means |
| --- | --- |
| **Currency of the books** | The currency every amount in your reports is in. |
| **Calendar** | Gregorian or, for an Ethiopian company, the Ethiopian calendar (E.C.). |
| **Fiscal year starts in** | The first month of your financial year. **Fiscal year now** under it shows the year this gives. |
| **Conversion date** | The last bank statement date before Evenbooks. Opening balances are entered as at this date. Once they are [locked](guide:moving-your-books/opening-balances#finish-and-lock), it reads **Locked with the opening balances**. |
| **Profit and loss defaults to** | **Accrual basis** (income and costs when invoiced or billed), or **Cash basis (a view of the same books)** (when the money moved). The profit and loss opens on this basis, and its footer and exports say so; you can switch it on the report. The other statements are always on the accrual basis. |

The label at the top of the **Books** card tells you whether you can still change the first four:

- **Nothing posted yet**: the currency, calendar, fiscal year and conversion date can change until the first entry is
  posted. Changing them moves the first fiscal year to match.
- **Books started**: something is posted, so they are fixed and shown greyed out. A company that needs other ones
  starts new books.

> [!IMPORTANT]
> Check the currency, calendar, fiscal year and conversion date before you post your first invoice, bill or opening
> balance. After that they cannot be changed.

## Dates

- **Time zone**: where the company is. It decides when "today" starts and ends for the company, for example which day
  a payment late in the evening falls on. The default for Ethiopia is Addis Ababa.
- **Date format**: how every date is written in lists, reports, documents, emails and exports: DD/MM/YYYY, MM/DD/YYYY
  or YYYY-MM-DD. Each choice shows today's date written that way.

## Tax defaults

**New documents: amounts are** sets how new invoices, bills, cash sales and bank deposits start: **Exclusive of tax**
(tax is added on top of the amounts you type), **Inclusive of tax** (the amounts you type already include it) or
**Out of scope of tax**. You can change it on any document.

Tick **Email the people who file tax when a return is due within ten days, and when it is overdue** to have Evenbooks
remind them. It is on unless you turn it off. See
[Tax calendar and reminders](guide:tax/tax-calendar-and-reminders).

## VAT registration

1. Under **VAT registration**, tick **The company is registered for VAT**.
2. Enter the **VAT registration number**. It is required: it is printed on every tax invoice.
3. In **Registered for VAT from**, enter the date the registration took effect. Leave it empty if it was before your
   books start in Evenbooks.
4. Click **Save accounting settings**.

![The VAT registration box with its number, date and what registration turns on](shot:settings-vat)

The box under the fields explains what your choice does. Under **What VAT registration turns on**:

- Sales forms offer the VAT rates (standard, zero-rated, exempt) and charge VAT from the registration date. A customer
  marked **Exempt from VAT** has new lines start on the exempt rate.
- The VAT on bills and expenses is reclaimed as input VAT, instead of staying in their cost.
- VAT returns, the filing calendar and reminders appear in the **Tax centre**.
- Invoices print as a **Tax invoice** with the VAT registration number, on the PDF and when printed from the page.

When the company is **Not registered for VAT**, sales carry no VAT, the VAT paid on bills and expenses is part of their
cost, there are no VAT returns, and invoices print as **Invoice**. Withholding tax is not affected either way.

> [!WARNING]
> Changing the registration changes how every new document is taxed and posted from then on. Documents already posted
> keep the tax they were posted with. Talk to your tax adviser before registering or deregistering.

See [VAT](guide:tax/vat) for VAT returns.

## Approval limits

Under **Approval**, set amounts in your currency above which **someone other than the person who made it** must approve:

- **Invoices above**, which also holds a credit note
- **Bills above**, which also holds a supplier credit and an expense
- **Manual journals above**

Leave a field empty for no limit. For example, with **Invoices above** at ETB 50,000.00, an accountant who writes an
invoice for ETB 80,000.00 cannot post it alone: another person who may post invoices (an approver, another accountant,
an owner or an admin) approves it, and only then does it post to the books. Saving it sends it for approval in the same
step. Below the limit, whoever may post invoices posts their own. An expense above **Bills above** stays a draft until
someone other than the person who recorded it posts it. See [invoices](guide:sales/invoices) and [journal entries](guide:accounting/journal-entries).

Click **Save accounting settings** to save any change on the **Books** form. Every change is recorded in the audit log.

## Fiscal year

The **Fiscal year** card shows the current fiscal year, from its first to its last day, and whether it is **open**.
After a year-end close, the next year appears under it as **Next**. The card also shows the calendar, the day each year
opens, the framework (IFRS for SMEs) and the country.

## Closed periods

Closing a period locks it: nothing new can be posted on or before the lock date. An owner or admin can still edit a
posted invoice, credit note, bill, expense or manual journal dated in a closed period, and void a posted document,
after confirming in a box that says the period is closed and giving a reason each time; a void is booked on the first
open day. Payments and journals are corrected with a reversal dated after the lock date.
See [What can still change in a closed period](guide:accounting/close-the-books#what-can-still-change-in-a-closed-period).

1. In **Closed periods**, enter the last day to lock in **Close the books up to**, for example 30 Nov 2026.
2. Click **Save lock date**.

The card then says **Books are closed up to** that date. Move the date forward each month once the month's work is
checked; [Close the books](guide:accounting/close-the-books) walks through the checklist.

To reopen, an owner or admin enters an earlier date, or ticks **Reopen every period**, types the **Reason (needed to
reopen)** and clicks **Save lock date**. The reason is kept in the audit log.

## Currencies

The **Currencies** card lists the foreign currencies you invoice, pay or hold money in, with the bank or cash accounts
held in each and its latest rate.

To add a currency (owners and admins):

1. Choose it under **Add a currency**.
2. Click **Add**.

To enter the rate of a day (accountants, owners and admins):

1. Under **Enter a rate**, choose the **Currency** and the **Date**.
2. In the third field, enter how much of your currency buys one unit, for example 1 USD = ETB 155.50.
3. Click **Save rate**. Saving a second rate for the same day corrects the first.

A document in a foreign currency takes the rate of its own date and keeps it. When a currency's latest rate is older
than 7 days and no official rate is offered for it, the card warns that new documents in it need a rate of the day.

Under **Official rates** (or **Reference rates**), the card names the source of the rates Evenbooks collects each day:
the National Bank of Ethiopia for an Ethiopian company. Forms fill in that rate, with its source and date, on a day
your company entered none; a rate you entered for the day always comes first, and you can overwrite the rate on any
document. To change this (owners and admins), choose **Offer the official rate** or **We type our own rates** in
**On forms**, choose the **Figure** (**Weighted average**, **Buying rate** or **Selling rate**) for an Ethiopian
company, and click **Save**. See
[Official rates](guide:accounting/currencies-and-revaluation#official-rates).

**Turn USD off** (or any currency) stops it being offered on new documents; its rates and documents are kept. See
[Currencies and revaluation](guide:accounting/currencies-and-revaluation).

## Mileage and daily allowance

The **Mileage and daily allowance** card sets what an expense claim pays for each kilometre driven on company business
and for each day away, in your company's currency. Owners and admins change it.

1. Enter the **Rate per km**, for example 12.50, and choose the **Expense account** it goes to, for example
   6400 Vehicle and fuel.
2. Enter the **Rate per day**, for example 1,500.00, and choose its **Expense account**, for example 6500 Travel.
3. Click **Save the claim rates**.

A rate needs an expense account. Leave a rate empty to stop offering it on claims. A new rate applies to claims made
after it: a claim keeps the rate it was made at. Each change is kept in the audit log. See
[Expense claims](guide:purchases/expense-claims#claim-mileage-and-daily-allowance).

## Related

- [Close the books](guide:accounting/close-the-books)
- [VAT](guide:tax/vat)
- [Opening balances](guide:moving-your-books/opening-balances)
- [Forms and numbering](guide:settings/forms-and-numbering)
