---
title: Opening balances
summary: Enter your trial balance at the conversion date by hand, bring in single open invoices, bills, credits and advances from the old books, then finish and lock them.
---

The opening balances are where your books stood on the conversion date: the balance of each bank and cash account,
each loan, your capital, and so on. You can import them from a file (see
[Import balances and open items](guide:moving-your-books/import-balances-and-open-items#opening-balances)), or type
them on the **Opening balances** page, which is easier for a short trial balance and for checking an import. When
everything is in and checked, an owner or admin [finishes and locks them](#finish-and-lock): from then on they never
change.

## Before you start

- The **Conversion date** is set under **Settings › Accounting**. Until it is, the page asks you to set it first.
- The accounts you need are in the [chart of accounts](guide:accounting/chart-of-accounts).
- You have your old system's trial balance at the conversion date in front of you.
- You are an accountant, owner or admin. Other roles see the page but cannot change it: "Only an accountant, owner or
  admin can enter opening balances."

## Enter the opening trial balance

1. Go to **Accounting › Opening balances**. The badge at the top right says **Not entered yet**, or **Posted as journal**
   with its journal number once balances are in. Beside it, **Balanced** means the balances and the open items below
   agree; **Difference … to check** shows what neither explains.
2. In the **Opening trial balance** card, find each account. They are grouped under **Assets**, **Liabilities**,
   **Equity**, **Income (year to date)** and **Expenses (year to date)**, each with its code.
3. Type each balance in **Debit** or **Credit**, as on your old trial balance, in your company's currency. Leave
   accounts with no balance empty. Thousands separators are fine. For a bank or wallet account kept in another
   currency, see [Accounts in another currency](#accounts-in-another-currency) below.
4. Watch the **Total, in ETB** row (in your company's currency) and the line under it. It reads **Debits equal credits.** when they agree, or shows the
   difference. The open invoices, bills and stock already entered count in it too (see below).
5. Click **Post opening balances**. If balances were entered before, the button reads **Replace opening balances**.

![The Opening balances page with the opening trial balance grouped by type and the totals at the foot](shot:moving-your-books-opening-balances)

The demo company, Abyssinia Coffee, opened with ETB 420,000.00 in its bank account and ETB 15,000.00 cash on hand,
against ETB 435,000.00 of share capital.

> [!TIP]
> If your conversion date falls in the middle of a fiscal year, enter the income and expense balances for the year so
> far under **Income (year to date)** and **Expenses (year to date)**. Your profit and loss for the year then includes
> the months before Evenbooks. If the conversion date is the end of a fiscal year, these are empty: last year's profit
> is already in retained earnings.

### Accounts that come from the open items

Three accounts are not typed in, because their balance does not come from one figure:

- **Accounts receivable** comes from the open invoices and customer credits.
- **Accounts payable** comes from the open bills and supplier advances.
- **Inventory** comes from the stock on hand.

As soon as you enter or import them further down the page, the account shows in the table with its balance on the
conversion date, such as **2000 Accounts payable · from 2 open bills**, and counts in the totals. You cannot type over
it: change the open items instead. The figure is the one the trial balance shows for that date.

So if your old trial balance had ETB 14,641,401.27 of payables, the typed lines are that much short on the credit
side until the bills are in. Once the two bills for that amount are imported, Accounts payable shows ETB 14,641,401.27,
the totals agree, and the page reads **Debits equal credits, counting the open invoices, bills and stock below.**

### Accounts in another currency

A bank, cash or wallet account kept in another currency, such as a US dollar account, is listed with **Kept in USD**
beside its name. Its balance is entered in that currency, not in yours.

1. Check the **Rate, ETB for 1 USD** under the account's name. It starts with your company's rate for the conversion
   date (or the week before). If there is none, the page says "No USD rate for the conversion date yet: type it here."
   Type the rate of that day.
2. Type the balance on your bank statement, in dollars, in **Debit** (money in the account) or **Credit** (an
   overdraft).
3. Its value in your currency shows under the amount, such as **ETB 128,450.00** for USD 1,000.00 at 128.45, and is
   counted in the **Total** row.

The account then holds USD 1,000.00 from the conversion date, valued at ETB 128,450.00 in your books. Its later
payments and transfers in dollars add to it, and a [revaluation](guide:accounting/currencies-and-revaluation)
restates its value at each month end.

> [!TIP]
> Add the currency under **Settings › Accounting** and the account under **Banking › Bank and cash** first. Then the
> account appears here. See [Currencies and revaluation](guide:accounting/currencies-and-revaluation).

## What happens in your books

Posting creates one journal entry dated the conversion date, with a line for each account you filled in. A line of an
account kept in another currency is booked at its value in your currency and keeps the foreign amount and the rate.

- **If debits equal credits**, the entry posts exactly as typed. The message says "Opening balances posted. They
  balance."
- **If they differ**, the difference goes to **Opening balance equity** on a balancing line, so the books balance.

Opening balance equity also takes the other side of every open invoice, open bill and opening stock line, so those
cancel the balancing line as they come in. The page does this sum for you: the badge at the top reads **Balanced** when
nothing is left, or **Difference … to check** with what is still unexplained. Find that amount before closing the first
period. It usually means a figure was missed, entered twice, or differs from the old books, such as an open invoice
your old trial balance did not have.

> [!NOTE]
> Entering the balances again replaces them: the opening entry keeps its number and its date (the conversion date) and
> shows the new figures. No reversal is shown, and nothing is deleted: the version before stays in the entry's History
> and the audit log.

If the conversion date is in a closed period, or a bank account's opening balance is in a completed reconciliation, a
pop-up asks you to confirm before the balances are replaced. Click **Yes, edit it** to go ahead or **Cancel** to keep
what you typed without saving. Only an owner or admin can replace them in a closed period: the books are opened for
the change and closed again, and both steps are recorded.

## Bring in one open invoice or bill

The card **Open invoices and bills from the old books** takes them one at a time. For many at once, use the links in
the card to import invoices or bills from a spreadsheet.

1. Under **Bring in**, choose **An invoice a customer still owed** or **A bill still owed to a supplier**.
2. Choose the **Customer** or **Supplier**.
3. For a bill, type the **Supplier's invoice number**. If your bills are numbered by hand, type **Our number (if
   numbered by hand)** too.
4. For an invoice, type the **Invoice number (from the old books)**, such as `OLD-0042`. Do not use your own Evenbooks
   invoice prefix.
5. Enter **Issued on** (on or before the conversion date) and, if you know it, **Due on**.
6. Choose the **Currency**.
7. In **Still open on** (the conversion date), type the amount that was still unpaid on that day.
8. Click **Bring in the invoice** or **Bring in the bill**.

![The Open invoices and bills card, with the form to bring in one invoice or bill](shot:moving-your-books-open-documents)

Each one you bring in appears in the table above the form, with its **Open at conversion** amount and its **Open
balance** now, after any payments. Click its number to open it.

**What it posts:** an invoice debits Accounts receivable and credits Opening balance equity; a bill debits Opening
balance equity and credits Accounts payable, both on the conversion date. No sale, cost or tax is recorded again, and
the invoice is never sent to the tax authority. A mistake is voided from the invoice or bill and entered again.

## Bring in a customer's credit or a supplier's advance

On the conversion date a customer may have paid or been credited more than their invoices, or a supplier may have been
holding an advance of yours. Enter each one in the card **Opening credits**, which shows once the conversion date is
set.

1. Under **Bring in**, choose **A customer's credit** or **An advance paid to a supplier**.
2. Choose the **Customer** or **Supplier**.
3. Choose the **Currency**, if you use more than one.
4. In **Not applied on** (the conversion date), type the amount that was waiting on that day.
5. Click **Bring in the credit** or **Bring in the advance**.

Each one appears in the table above the form with its journal number, the amount **At conversion** and what of it is
**Not applied** now. It shows on the customer's or supplier's page as **Not applied**, and is used on an invoice in
**Receive a payment** or on a bill in **Pay bills**, like any other credit.

**What it posts:** one journal entry on the conversion date. A customer's credit debits Opening balance equity and
credits Accounts receivable; a supplier's advance debits Accounts payable and credits Opening balance equity. A mistake
is corrected on the journal entry: open it from the table and reverse or edit it.

## Finish and lock

Opening balances are set once. When everything from the old books is in, lock them, so the figures your books start
from stay as they are. Locking also closes the old books at the conversion date: nothing dated on or before it can be
posted, changed or voided afterwards, by anyone.

Each time you post the balances, the message reminds you: "When everything from the old books is in, finish and lock
them." Until they are locked, **Getting started** on the Overview reads "Your opening balances are in. Check them and
lock them to finish", and the checklist on [Close the books](guide:accounting/close-the-books) shows **Opening
balances finished and locked** as **To do**.

Only an owner or admin locks them. Anyone else sees "An owner or admin locks them once they are complete."

1. On **Accounting › Opening balances**, go to the **Finish and lock** card at the foot of the page and click
   **Finish and lock…**. A pop-up opens: **Lock the opening balances as at** the conversion date.
2. Check each part it lists against the old books: **Account balances**, **Open invoices**, **Open bills**,
   **Customer credits and supplier advances**, **Stock on hand** and **Fixed assets in use**. Click a part to go to
   where it is entered.
3. Click **Compare with your old trial balance**. Evenbooks' trial balance as at the conversion date should read as the
   old one did.
4. If **Opening balance equity** is not zero, choose what happens to it (see below).
5. Tick **I have entered everything from the old books as at** the conversion date **and checked it against the old
   trial balance.** The **Lock opening balances** button works only once this is ticked.
6. Click **Lock opening balances**.

> [!WARNING]
> Locking cannot be undone, by you, an admin or support. "Once locked they can never be changed, by anyone, and nothing
> can be posted, edited or voided on or before" the conversion date. Check first.

### Opening balance equity

Opening balance equity holds whatever the balances entered did not explain. Once everything is in, what is left is
usually what the owners have in the business. The pop-up shows the amount and offers:

- **Move it to** an equity account, **Retained earnings** first (recommended). One journal entry on the conversion
  date, **Opening balance equity moved**, brings Opening balance equity to zero against the account you choose. If the
  books are closed through the conversion date, they are opened for it and closed again, and both steps are recorded.
- **Leave it on Opening balance equity**, if you do not know yet where it belongs. A journal dated after the conversion
  date moves it later.

### A new business

A business with nothing to bring in can lock too. The pop-up says "Nothing was brought in from old books: the books
start on" the conversion date. If there is no conversion date at all, there is nothing to lock: mark the step as
**Not needed** in Getting started.

## After the lock

The page shows a **Locked** badge and the line "Locked on … by …, as at …". Every figure is read-only, and the forms to
bring in balances, invoices, bills and credits are gone. The opening imports (balances, open invoices, open bills and
stock on hand) are refused too.

Everything dated on or before the conversion date stands as it is:

- Journals dated then cannot be edited or reversed, and no new one can be dated then.
- An open invoice or bill brought in from the old books cannot be voided, edited or renumbered. Payments on it still
  post and settle it as before.
- The **Conversion date** in **Settings › Accounting** reads **Locked with the opening balances** and never changes.
- A new product's stock is no longer entered on the product form: "Stock comes in with a bill or a stock count once the
  opening balances are locked."

### How to correct a mistake now

Every correction is a new entry dated after the conversion date, with its own history:

- A balance that was wrong: a [journal](guide:accounting/journal-entries) dated after it, saying why.
- An invoice or bill missed: enter it as a new invoice or bill dated after it.
- An open invoice or bill brought in for the wrong amount: a credit note, or a supplier credit, against it.
- A customer credit or supplier advance missed: a journal on the customer or supplier, dated after it.
- Stock that was wrong: a [stock count](guide:inventory/stock-adjustments-and-counts) dated after it.

## Related

- [Import balances and open items](guide:moving-your-books/import-balances-and-open-items)
- [After you import](guide:moving-your-books/after-you-import)
- [Invoices](guide:sales/invoices)
- [Bills](guide:purchases/bills)
