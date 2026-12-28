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
> New documents need a recent rate. When a currency's latest rate is more than 7 days old and no official rate is
> offered for it, the card warns "Older than 7 days: new USD documents need a rate of the day." Enter the day's rate
> before you raise the next document in it.

## Official rates

You do not have to type a rate every day. Evenbooks collects the rates published each day and offers them on your
forms.

| Your company | The rate offered |
| --- | --- |
| In Ethiopia, books in ETB | The National Bank of Ethiopia's daily rate. The **Weighted average** is offered unless you choose the **Buying rate** or the **Selling rate**. |
| In a country whose central bank's rates are collected (Kenya, for example) | That central bank's rate, named on the screen. |
| Anywhere else, or a currency the central bank does not publish | A reference rate blended from central bank rates. It is called a **Reference** rate wherever it shows, because it is no central bank's own figure. |

Rates other than the National Bank of Ethiopia's own come through Frankfurter, a public service that gathers central
bank rates. Only the date is asked for: nothing about your company or your customers is sent.

How a form picks the rate when you choose a foreign currency:

1. A rate your company entered for that day always comes first.
2. Otherwise the official rate of that day is filled in, or the latest one published before it (a weekend takes
   Friday's). Under the field you read whose it is, for example "Official rate of 09 Dec 2026 (National Bank of
   Ethiopia, weighted average). Type another to use your own."
3. With no official rate in the last 7 days, or when your company entered a rate for the same day as the newest
   official one or a later day, the latest rate your company entered in that time is used: a rate you typed for a day
   comes before the official rate of that day.

You can overwrite the rate on any document: type the rate you agreed. Official rates are never copied into your own
rates, and a document that is already posted keeps the rate it was posted at.

In the **Currencies** card, each currency shows the latest **Official** or **Reference** rate with its date, under
your own latest rate. The **Official rates** block (titled **Reference rates** when the blended rate is what your
company gets) names the source.

To change the figure or stop the offer (owners and admins):

1. Go to **Settings › Accounting** and find **Official rates** in the **Currencies** card.
2. In **On forms**, choose **Offer the official rate**, or **We type our own rates** to use only the rates your
   company enters.
3. For an Ethiopian company, choose the **Figure**: **Weighted average**, **Buying rate** or **Selling rate**.
4. Click **Save**. The change is recorded in the audit log, and applies to documents you raise from then on.

> [!NOTE]
> Which National Bank of Ethiopia figure to use for your tax returns is a question for your tax adviser. Evenbooks
> starts on the weighted average, and that default is still to be confirmed with ours. If your adviser asks for the
> buying or the selling rate, switch the **Figure**.

## How foreign transactions are recorded

- **A document takes the rate of its own date and keeps it.** A USD invoice dated 15 Nov 2026 is converted at the
  15 Nov rate, and its entry in your books keeps that rate. The journal entry shows the rate and the foreign amounts
  beside your own currency.
- **A payment takes the rate of its date.** If the rate moved between the invoice and the payment, the difference is a
  realised exchange gain or loss, posted to 4950 Foreign exchange gains and losses.
- **A foreign bank or wallet account** keeps its balance in its own currency as well as yours. See
  [Accounts kept in another currency](guide:accounting/currencies-and-revaluation#accounts-kept-in-another-currency).

## Accounts kept in another currency

Only money can be kept in another currency: a bank, wallet or cash account, a loan, a deposit, or a General asset or
liability (such as money lent to someone abroad). A fixed asset, a prepayment, stock and every income, expense and
equity account are kept in your company's currency: a machine bought for dollars is kept at what it cost in birr on the
day. Choosing another currency for any other kind of account is refused with the reason.

Such an account has two balances: what it holds in its own currency, and what that is worth in yours at the rates it
was booked at. Evenbooks shows them together, each with its currency, so one is never read as the other, for example
**USD 10,000.00 · ETB 1,284,500.00**:

| Where | What you see |
| --- | --- |
| The account's page | **Balance** with both figures |
| **Chart of accounts** | **In its own currency** beside **Balance (ETB)** |
| **Banking and cash** | Each balance with its currency, and **In ETB** beside it |
| The register | Every line's **Rate** and **Amount (ETB)**, and at the foot both balances at the end of the period |
| **General ledger** | **Debit (ETB)**, **Credit (ETB)** and **Balance (ETB)**, with the **Foreign amount** and **Foreign balance** in the account's currency |
| **Trial balance**, **Balance sheet** | Tick **Show foreign currency** for a **Foreign balance** column. It is shown the way people read it (a dollar loan of USD 5,000.00 reads 5,000.00), and a main account folded into one line, or its total, includes its sub-accounts |

Only amounts in the account's own currency change what it holds. A bill, an expense, a supplier credit, a purchase
requisition and the fixed asset register offer only accounts kept in your company's currency, so birr is never booked
as dollars. To move money in or out of a dollar account, use a transfer, a payment or a journal entry in dollars.

A petty cash box kept in another currency has its float and top-up in that currency.

> [!NOTE]
> An account in another currency that is not money, set up before this rule, is listed under **Needs attention** on
> the chart of accounts, with what to do. With no entries, open it and set its **Currency** to yours. With entries,
> open a new account like it in your currency, move the balance across with a journal in its currency, and archive the
> old one.

### Clear the birr left over

Dollars bought at one rate and spent at another leave a difference behind. When an account holds no more of its
currency but still has a value in yours, its page and its register say so: "It holds no USD, but ETB 1,000.00 is left
in its value." An account in that state cannot be archived.

You need to be an accountant, owner or admin.

1. Open the account (from **Chart of accounts**, or its register under **Banking and cash**).
2. Under the note, check the **Date**. The account must hold none of its currency on that day.
3. Click **Clear the ETB left over**.

It posts one entry, **Exchange difference cleared**, moving the amount to 4950 Foreign exchange gains and losses. The
account then shows nothing in either currency, and the step is recorded in the audit log.

## Revalue foreign balances at a month end

At a month end, the invoices and bills still open in a foreign currency, and your foreign bank and wallet balances, are
still carried at the rates of their own dates. Revaluing restates them at the month-end rate, so the balance sheet shows
what they are worth that day. This is what IFRS for SMEs asks for monetary items.

You need to be an accountant, owner or admin.

1. Go to **Accounting › Revaluation**.
2. In **At the end of**, enter the month end, such as `30 Nov 2026`. It must be before today.
3. Click **Preview**. A rate field appears for each currency, filled with the rate for that day: your company's own,
   or the official rate when you entered none. A line under the fields says where each came from. Change a rate if you
   need to and click **Preview** again.
4. Check the table. Each line shows **What** is restated, its **Kind**, the foreign **Amount**, its value **In the
   books**, its value **At the rate**, and the **Difference**. The foot shows the net **Unrealised gain** or
   **Unrealised loss**.
5. Click **Post the revaluation at** and the date.

![The Currency revaluation page with a preview of foreign balances restated at the month-end rate](shot:accounting-revaluation)

What is restated:

| Kind | What it is |
| --- | --- |
| Bank or wallet | A bank, wallet or cash account kept in a foreign currency |
| Account | A loan, a deposit or a General asset or liability kept in a foreign currency |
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
