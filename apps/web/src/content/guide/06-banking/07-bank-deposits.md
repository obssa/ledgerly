---
title: Bank deposits
summary: Bank the payments waiting in undeposited funds and other money on one deposit slip, into an account in any currency, with VAT or turnover tax on other money, add a bank account as you go, edit a deposit with its history kept, or void it.
---

When you receive cash or a cheque and record it into **Undeposited funds** (shown as **Not yet banked**), it waits
there until you take it to the bank. A bank deposit takes the payments you bank together, plus any other money on the
same slip, into the bank in one line, so your books match the bank's deposit slip and its statement.

## Before you start

- Record each customer payment into **Undeposited funds**. See [Payments received](guide:sales/payments-received).
- You need to be an owner, admin, accountant or bookkeeper. A viewer can see deposits but not make them.

## Make a deposit

1. Go to **Banking › Bank deposits** and click **Make a deposit** (or click **Make a deposit** on **Banking › Bank and
   cash**). You can also click **New** at the top of any page, or press <kbd>N</kbd>, and choose
   **Bank deposit**.
2. In **Account**, choose where the money is banked. Each account shows its kind and its currency, and its balance
   shows under it. If the account is missing, choose **+ Add new**: give its name, kind and currency, tick **Is a
   sub-account** to put it under another account of the same kind (a savings account under its current account), and
   save. It is added and chosen. For an account in another currency, see
   [A deposit in another currency](#a-deposit-in-another-currency).
3. Check the **Date** and type the **Deposit slip no.** from the bank's slip.
4. Under **Select the payments included in this deposit**, tick each payment you are banking. The box at the top ticks
   every payment shown. If you bank cheques and cash separately, choose a **Payment method** to show only those.
5. Under **Add funds to this deposit**, add any other money banked on the same slip, a line each: who it is
   **Received from**, the **Account** it comes from (a loan, the owner's capital, a supplier's refund), a
   **Description**, the **Method**, the **Ref no.** and the **Amount**. If the person is not in the list yet, choose
   **+ Add new customer** or **+ Add new supplier** at the top of **Received from**: a small form saves them and puts
   them on the line. (The two choices show for roles that may add customers and suppliers.) Typing on the last line opens another;
   **Add lines** adds two more and **Clear all lines** starts again. A negative amount takes money out, such as a fee
   the bank kept. Money with VAT or turnover tax in it, such as takings with no invoice behind them, takes a **Tax**
   code: see [Tax on a deposit line](#tax-on-a-deposit-line). A customer or supplier chosen in **Received from** shows
   what they have open under the line: see
   [A customer or supplier with something open](#a-customer-or-supplier-with-something-open). If your company uses
   classes, locations or projects, each line has a column for them. **Customize this form**, in the title row, takes
   off one you do not use: see [Forms and numbering](guide:settings/forms-and-numbering#columns-on-the-bank-deposit-and-journal-entry).
6. If you kept some cash back, choose where it goes in **Cash back goes to** (petty cash, for example), and type the
   **Cash back amount** and a **Cash back memo**.
7. Type a **Memo** if the deposit needs one. It can run to several lines.
8. Check the **Total banked**: the payments, plus the other funds and their tax, less the cash back. It is what
   reaches the account.
9. Click **Save and close** to open the deposit, or **Save and new** to start the next one.

![A deposit of two waiting payments, with other money on a line](shot:banking-deposit)

The form checks itself as you go: a line without an account or an amount, a cash back without an account, or a total
of nothing is pointed out before anything is saved.

Money the owner put in goes on a line from the owner's capital account, so the capital is recorded. A line from
another of your bank or wallet accounts records money moving from that account into this one, and the form says so
under the line: for money between your banks, use a [transfer](guide:banking/transfers-and-cash-counts) instead. Cash
from a cash account (the cash box) is an ordinary deposit, and saved deposits show such lines as **From** that account.

A deposit posts one entry: **Dr** the account (the total), **Dr** the cash back account, **Cr** Undeposited funds once for
each payment (named, so its register shows who each one was from) and **Cr** each other line's account, a line with a
tax code followed by its tax. A payment is on one deposit only: once banked, it is no longer offered.

> [!NOTE]
> Deposits made before December 2026 were typed amounts, not linked to payments. Those payments may still show as
> waiting. To clear them, put the matching amount on a line from **Undeposited funds** instead of ticking them, or ask
> your accountant.

## A customer or supplier with something open

When you choose a customer or a supplier in **Received from** on a line, Evenbooks looks up what they have open in the
deposit's currency and says so under the line. Nothing is stopped: the line stays other money unless you change it.

- **A customer with open invoices.** The note says how many and what they owe. Money a customer brings for an invoice
  is a payment, not other money, so click **Receive against them**. A small **Receive a payment** opens with the line's
  amount, and the customer's invoices are listed oldest first and filled oldest first up to it. Change any of them if
  you need to (**Fill oldest first** puts them back), choose the **Payment method**, and type a **Reference** and any
  **Tax withheld by the customer**. The same checks as on [Payments received](guide:sales/payments-received) apply:
  **Record payment** stays off while more is allocated than received. When less is allocated, an amber note says what
  is left over, and you tick **Keep … as a credit** before you can record it.
- **The payment takes the line's place.** It is recorded into **Undeposited funds** on the deposit's date, the line goes,
  and the payment shows ticked under **Select the payments included in this deposit**. If the payment is less than the
  line, the line keeps the rest as other money. If you do not save the deposit, the payment still waits in Undeposited
  funds for the next one.
- **A supplier with open bills.** The note says what you owe them. Money coming in does not pay a bill: the **Pay bills**
  link opens Pay bills for that supplier in a new tab.
- **A supplier holding a credit or an advance of ours.** The note says so. When the supplier pays it back, click
  **Record a refund against it**. In **Refund of**, choose the supplier credit or advance. The amount starts as the
  line's, never more than is left of it. Choose the method, type the reference and click **Record refund**. The refund
  goes into Undeposited funds and is ticked on the deposit in the line's place, as a payment is.
- **Open in another currency.** What they have open in other currencies is listed under the note ("Also open in USD: 1
  invoice, USD 300.00"). The deposit's currency is its account's, so those are received on
  [Payments received](guide:sales/payments-received) or on a deposit into an account in that currency.
- **Keep as other money** hides the note for that line. If you choose another name on the line, that name's note shows.

A bookkeeper may receive payments but not pay suppliers, so for a supplier they see the open bills only, without the
credits and advances or the refund. An owner, admin or accountant records the refund.

### Example

Abebe Trading owes two invoices: INV-0002 for ETB 4,400.00, due 31/10/2026, and INV-0003 for ETB 8,000.00, due
30/11/2026. On a deposit into your birr account, a line reads **Received from** Abebe Trading, **Amount** 12,400.00, and
under it: *Abebe Trading has 2 open invoices, ETB 12,400.00.* Click **Receive against them**. The dialog opens with
12,400.00: INV-0002 takes 4,400.00 and INV-0003 takes 8,000.00. Click **Record payment**. The line is gone, the payment
of 12,400.00 is ticked under the payments, and the deposit says *Payment from Abebe Trading, ETB 12,400.00, is recorded
into undeposited funds and ticked on this deposit.* The **Total banked** is still 12,400.00, and both invoices are paid.

If the line had been 15,000.00, with 2,600.00 of it for something else, change the dialog's amount to 12,400.00 before
recording. The line then keeps the other 2,600.00 as other money.

On the same deposit, a line from Selam Supplies says *You owe Selam Supplies 3 open bills, ETB 40,000.00.* with the link
to Pay bills. If they also hold a supplier credit of ours and the money on the line is them paying it back, the note
says *Selam Supplies holds 1 supplier credit of ours, ETB 5,000.00.* Click **Record a refund against it**, check the
amount and click **Record refund**. The refund is ticked on the deposit in the line's place.

## A deposit in another currency

A deposit is in the currency of the account it goes into. Bank dollars into a dollar account and the deposit is in
dollars; bank them into a birr account and it is in birr.

### Into an account in another currency

Choose the dollar account in **Account**. The form then:

- shows the **Exchange rate** (1 USD = … ETB), filled in with your company's rate for the date, or the official rate
  when you entered none. Type another to use the bank's;
- lists the payments waiting in dollars. Each goes in at what it was booked at when it was received, so taking it to
  the bank makes no exchange gain or loss;
- takes other money and cash back in dollars, at the deposit's rate. Their accounts are in dollars or in your company's
  currency. An account in a third currency is greyed, with why under it;
- shows the totals in dollars, with what they come to in birr under them;
- says under the payments what is waiting in other currencies, for example "Also waiting in other currencies: ETB
  1,500.00 (3 payments)". Those go on a deposit into an account in their own currency.

For example, a USD 98.00 payment (USD 100.00 less a USD 2.00 fee) was booked at ETB 15,190.00 when it was received.
You bank it with USD 50.00 the owner put in, and keep USD 20.00 back for the cash box, at 156:

| Account | Debit (ETB) | Credit (ETB) | USD |
| --- | --- | --- | --- |
| Dollar account | 19,870.00 | | 128.00 |
| Cash box | 3,120.00 | | 20.00 |
| Undeposited funds | | 15,190.00 | 98.00 |
| Owner's capital | | 7,800.00 | 50.00 |

The dollar account takes USD 128.00, worth ETB 19,870.00: the payment at its booked ETB 15,190.00, plus ETB 7,800.00 of
capital, less ETB 3,120.00 of cash back.

### A payment in another currency into a birr account

A deposit into an account in your company's currency also lists the payments waiting in other currencies. Tick one and
type what the bank gave for it in **Banked (ETB)**. It starts at what the payment was booked at, shown under it. The
difference is an exchange gain or loss, and the totals say which.

For example, the same USD 98.00 payment, booked at ETB 15,190.00, is banked into a birr account and the bank gives
ETB 15,800.00: **Dr** the bank 15,800.00, **Cr** Undeposited funds 15,190.00 and **Cr** Foreign exchange gains and losses
610.00. Had it given ETB 15,000.00, the 190.00 would be a loss, a debit.

Money already in one of your accounts moves to an account in another currency with a
[transfer](guide:banking/transfers-and-cash-counts).

## Tax on a deposit line

Other money on a deposit can carry VAT or turnover tax, as a journal's line can: takings banked with no invoice behind
them, a refund from a supplier with its VAT, or a bank charge with VAT on it. A ticked payment never takes a tax code,
because its tax was on the invoice it paid. Neither does the cash back.

1. In **Amounts are**, beside **Add funds to this deposit**, choose **Exclusive of tax** (the amounts you type are
   before tax, and the tax is added to them), **Inclusive of tax** (they include the tax, as a till receipt does) or
   **Out of scope of tax** (no tax on any line). A new deposit starts as your company's invoices do.
2. On each line with tax, choose its rate in **Tax**. The VAT and turnover tax rates in force on the deposit's date are
   offered. Withholding is recorded on payments, and a reverse charge from the bill of the service bought.
3. Under the line, the form shows its tax: **+ tax** when the amount is before tax, **of which tax** when it includes
   it, **less tax** on money taken out.
4. Check the totals: **Other funds before tax**, the **Subtotal**, the tax at each rate (for example **VAT 15% on
   1,000.00**), the cash back and the **Total banked**.

For example, takings of ETB 1,150.00 including VAT 15% are banked with no invoice behind them. With **Inclusive of
tax**, the line is ETB 1,000.00 before tax and ETB 150.00 of VAT, and the deposit posts:

| Account | Debit | Credit |
| --- | --- | --- |
| Bank | 1,150.00 | |
| Sales | | 1,000.00 |
| VAT payable | | 150.00 |

Typed as ETB 1,000.00 with **Exclusive of tax**, the same takings post the same entry. An amount that includes tax is
split once, as an invoice's line is: ETB 0.96 including VAT 15% is 0.83 and 0.13 of VAT.

The tax goes where a journal's goes:

- On money from sales (an income account, or money in from any account that is not an expense or an asset), to **VAT
  payable**, or **Turnover tax payable** for a turnover tax rate.
- On money taken out for a purchase (a negative amount on an expense, such as a bank charge with VAT), to **VAT
  receivable** when your company is registered for VAT on the deposit's date. Otherwise the VAT is part of the cost, on
  the line's own account.

So ETB 1,000.00 of takings plus VAT, less a bank charge of ETB 200.00 plus VAT taken out of them, banks ETB 920.00:
**Cr** Sales 1,000.00 and VAT payable 150.00, **Dr** Bank charges 200.00 and VAT receivable 30.00.

A deposit with tax is on the [VAT return](guide:tax/vat#check-the-vat-return-worksheet) as **Bank deposit DEP-2**, with
what its lines come to before tax and their tax at each rate. Click it to open the deposit.

Choose **Out of scope of tax** when nothing on the slip has to do with tax: a loan received, money the owner put in, a
deposit refunded to you. The **Tax** column goes, no line carries a tax code, what you type is what is banked, and the
deposit is never on the VAT return. Its page says **Out of scope of tax**. Takings that are zero-rated or exempt take
their tax rate instead, so the return still counts them. To start every new deposit this way, choose it in
[Accounting settings](guide:settings/accounting-settings), where new invoices and bills follow it too.

In another currency, the tax is worked out in the deposit's currency, and each line and its tax are valued at the
deposit's rate, as a journal in that currency is. USD 100.00 at VAT 15%, at 156, credits Sales ETB 15,600.00 and VAT
payable ETB 2,340.00, and the dollar account takes USD 115.00, worth ETB 17,940.00.

A draft keeps the tax codes and **Amounts are**, and the list of drafts shows its amount with the tax (none when it is
out of scope of tax). An edit posts the
tax again as it now is, and a void reverses it. Once the VAT return for the deposit's period is filed, an edit that
changes the tax in it is refused, while one that keeps it (the slip number, a description, the memo) goes through. A
void is refused too, as a journal's is: correct the tax in a later return instead.

## Save a draft

If the deposit is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Banking › Bank deposits**. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may make deposits.
A payment ticked in a draft is still waiting to be deposited and can go on another deposit; if it does, it is no
longer ticked when you open the draft.

An edit to a posted deposit cannot be saved as a draft.

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## The list of deposits

**Banking › Bank deposits** lists every deposit, newest first: its number, date, account, slip number, memo, how many
lines it has and its amount. Above it, Evenbooks says how many payments are waiting to be deposited and their total.
Filter by date, by status (**Posted** or **Voided**), or by number, slip or memo.

## Edit a deposit

1. Open the deposit and click **Edit**.
2. Change what was wrong: tick or untick payments, change a line or its tax code, **Amounts are**, the account, the
   date, the cash back, the rate, or what the bank gave for a payment in another currency.
3. In **What changed and why**, give the reason. It is required.
4. Click **Save and close**.

The deposit and its entry keep their numbers and show the new figures. An edit is not a reversal: the bank register,
the reconciliation, the ledger and the reports show the deposit once, as it stands. Nothing is deleted: the version
before stays in the deposit's **Activity** tab, in the panel beside it, which lists every version: who made it, when (to the second) and why.
Opening an earlier version shows **Replaced by an edit** and links to the deposit as it stands.

A deposit dated in closed books can be edited by an admin only. The books are reopened for the edit and closed again,
and both steps are recorded.

## Void a deposit

Open the deposit and click **More**, then **Void**. In the pop-up, give the reason and click **Void deposit**. Its entry is reversed on its own date and its payments are
waiting to be deposited again. A voided deposit stays in the list, marked **Voided**.

A deposit that is part of a completed bank reconciliation, or matched to a bank statement line, is edited or voided
after Evenbooks asks first: **Edit** and **Void deposit** open a box that says what the change touches. If the same
amount still goes into the same account by the statement date, the reconciliation keeps it; otherwise the
reconciliation is marked as changed.

## A payment on a deposit

A payment that is on a deposit cannot be reversed (a bounced cheque, for example) until the deposit lets it go: edit
the deposit to untick it, or void the deposit, then reverse the payment.

## Print a deposit

Open the deposit and click **Print**, then **Print**, for a deposit summary: the account, date, slip number, every line, the cash back
and the total. A deposit with tax also shows each line's tax code and tax, the subtotal before tax and the tax at each
rate.
