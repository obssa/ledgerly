---
title: Currencies and revaluation
summary: Add foreign currencies, enter exchange rates, and restate foreign balances at a month end.
---

Your books are kept in one currency, the currency of the books (ETB for most Ethiopian companies). You can still
invoice an exporter's customer in US dollars, pay a supplier in euros or hold a dollar bank account. Evenbooks converts
each transaction at the rate of its own date, and at a month end the **revaluation** restates what is still open at
that day's rate.

## Add a currency

Only an owner or admin can add currencies.

1. Go to **Settings › Accounting**.
2. In the **Currencies** card, choose the currency in **Add a currency**.
3. Click **Add**.

Each currency in the list shows the bank and cash accounts held in it ("Held in …", or "No bank or cash account in
it"), and its latest rate with the date. **Turn USD off** (for example) stops it being offered on new documents; what
was recorded in it stays. **Turn USD on** brings it back.

![The Currencies card in the accounting settings, with US dollars and its latest rate](shot:accounting-currencies)

The demo company has US dollars turned on, for its export customer Hamburg Kaffee Import GmbH.

## Enter an exchange rate

An accountant, owner or admin enters rates.

1. In the **Currencies** card, under **Enter a rate**, choose the **Currency**.
2. Enter the **Date**.
3. In the field named after your currency (for example **ETB for 1 unit**), enter how much of your currency one unit
   buys, such as `128.45` for one US dollar. Rates can have up to six decimals.
4. Click **Save rate**.

Entering a second rate for the same currency and date corrects the first.

> [!IMPORTANT]
> New documents need a recent rate. When a currency's latest rate is more than 7 days old, the card warns "Older than 7
> days: new USD documents need a rate of the day." Enter the day's rate before you raise the next document in it.

## How foreign transactions are recorded

- **A document takes the rate of its own date and keeps it.** A USD invoice dated 15 Nov 2026 is converted at the
  15 Nov rate, and its entry in your books keeps that rate. The journal entry shows the rate and the foreign amounts
  beside your own currency.
- **A payment takes the rate of its date.** If the rate moved between the invoice and the payment, the difference is a
  realised exchange gain or loss, posted to 4950 Foreign exchange gains and losses.
- **A foreign bank or wallet account** keeps its balance in its own currency as well as yours. The chart of accounts
  shows both, under **Currency** and **Foreign balance**.

## Revalue foreign balances at a month end

At a month end, the invoices and bills still open in a foreign currency, and your foreign bank and wallet balances, are
still carried at the rates of their own dates. Revaluing restates them at the month-end rate, so the balance sheet shows
what they are worth that day. This is what IFRS for SMEs asks for monetary items.

You need to be an accountant, owner or admin.

1. Go to **Accounting › Revaluation**.
2. In **At the end of**, enter the month end, such as `30 Nov 2026`. It must be before today.
3. Click **Preview**. A rate field appears for each currency, filled with the company's rate for that day. Change a
   rate if you need to and click **Preview** again.
4. Check the table. Each line shows **What** is restated, its **Kind**, the foreign **Amount**, its value **In the
   books**, its value **At the rate**, and the **Difference**. The foot shows the net **Unrealised gain** or
   **Unrealised loss**.
5. Click **Post the revaluation at** and the date.

![The Currency revaluation page with a preview of foreign balances restated at the month-end rate](shot:accounting-revaluation)

What is restated:

| Kind | What it is |
| --- | --- |
| Bank or wallet | A bank or wallet account kept in a foreign currency |
| Invoice, Credit note | A foreign customer document still open on the date |
| Bill, Supplier credit | A foreign supplier document still open on the date |
| Customer credit not yet applied | A foreign payment from a customer not yet set against an invoice |
| Advance to a supplier not yet applied | A foreign payment to a supplier not yet set against a bill |

If a rate for a currency is missing in the week before the date, the preview asks you to enter it. If every balance
is already at the day's rate, it says there is nothing to revalue.

## What happens in your books

Posting makes two entries:

1. **The revaluation**, dated the month end. Each difference adjusts the receivable, the payable or the bank account,
   and the net goes to 4950 Foreign exchange gains and losses as an unrealised gain or loss.
2. **Its reversal**, dated the next day, which undoes it exactly.

The reversal means documents keep their own rates, and each month starts again from them. Your month-end balance sheet
and profit and loss show the restated amounts; payments in the new month are matched against the original rates.

Each run is listed under **Revaluations** with its date (**At**), the **Rates** used, the **Journal no.** of its entry and of the
entry that **Reversed** it, who posted it (**By**) and the **Net** gain or loss. A month end can be revalued only once.

> [!TIP]
> Revalue after the last foreign transactions of the month are entered and before you close the period. See
> [Close the books](guide:accounting/close-the-books).

## Related

- [Accounting settings](guide:settings/accounting-settings)
- [Bank and cash accounts](guide:banking/bank-and-cash-accounts)
- [Financial statements](guide:reports/financial-statements)
- [Close the books](guide:accounting/close-the-books)
