---
title: Transfers and cash counts
summary: Move money between your own accounts, keep petty cash topped up and count the cash box. Banking what you received is a bank deposit.
---

Money often moves between your own accounts: from the bank to the telebirr wallet, from the bank to the petty cash
tin, the day's takings to the bank. None of these is income or an expense; they move money from one place to another.
This page also covers counting a cash box, so the books hold exactly what is in it.

## Before you start

- You need at least two active money accounts to make a transfer. See
  [Bank, cash and mobile money accounts](guide:banking/bank-and-cash-accounts).

## Move money between accounts

1. Go to **Banking › Bank and cash** and click the **Transfer** tab, or choose **New › Transfer**.
2. Choose **From**: the account the money leaves.
3. Choose **To**: the account it goes into.
4. Type the **Amount sent**, in the currency of the **From** account.
5. Type any **Fee** the bank or wallet charged, in the same currency.
6. Set the **Date** and add a **Memo**, for example "Float for the Hawassa shop".
7. Click **Save and close**. Evenbooks posts the transfer, opens its page and says "Transferred and posted." **Save
   and new** posts it and opens an empty transfer for the next one.

Every transfer gets its own number, such as TRF-12, which the bank registers, the journal and the reports show.

![The Transfer tab, to move money between two accounts](shot:banking-transfer)

| Field | What to enter |
| --- | --- |
| **From**, **To** | Two of your money accounts. An account in another currency shows it, for example (USD). Under each, its balance and what it will be after the transfer; red when **From** would go below zero. |
| **Amount sent** | What left the **From** account. Required. |
| **Amount received** | Shown when the two accounts are in different currencies: what arrived. |
| **Rate** | Shown for a foreign currency: birr per unit. Leave empty for the day's rate. |
| **Fee** | What the bank charged for the transfer. Optional. |
| **Date** | When the money moved. |
| **Memo** | What the transfer was for. |

### Save a draft

If the transfer is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are listed under the form on the **Transfer** tab, under **Transfer drafts**; the tab shows how many there are. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may transfer money.

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

### Transfers between currencies

When you move dollars from a USD account into birr, type the **Amount sent** in dollars and the **Amount received** in
birr. Both sides are valued at the day's rate; what the bank kept in its rate is booked as an exchange gain or loss.
For dollars to euros, both currencies get their own **Rate**.

To pay an ETB bill with dollars, transfer them to an ETB account first, then pay from it: see
[Pay from an account in another currency](guide:purchases/pay-suppliers#pay-from-an-account-in-another-currency).

### What a transfer posts

| Account | Debit | Credit |
| --- | --- | --- |
| The **To** account | Amount sent | |
| Bank charges and payment fees | Fee | |
| The **From** account | | Amount sent + fee |

Across currencies, the **To** account is debited with the amount received at the day's rate, and any difference goes to
**Foreign exchange gains and losses**.

> [!TIP]
> Record a transfer once, from either side. When both bank statements are imported, match each statement line to the
> same transfer: the money out on one account, the money in on the other.

## Find a transfer

Go to **Banking › Transfers**. Every transfer is listed, newest first, with its number, date, the two accounts, the
amount and the memo. Narrow the list by date, by account (either side), by status, or by searching for a number or
a memo. Click a number to open the transfer.

A transfer's page shows both accounts, what was sent and what arrived, the rate and the fee, and the **Transaction
journal** (what it put in the books). The bar at the top has **Edit** and a **More** menu with **Print**, **Fix a
mistake** and **Void**. Beside the transfer, a panel shows the amount (and the fee), with its **Activity**. Anywhere else a transfer shows, such as a bank register or
the journal, its number opens the same page.

## Edit a transfer

When a transfer has the wrong date, account, amount, rate, fee or memo, edit it. It keeps its number.

1. Open the transfer and click **Edit** (in the bar, or in **More › Fix a mistake**).
2. Change what is wrong.
3. Type the **Reason for the change**.
4. Click **Save and close**.

The transfer shows the new figures, and the registers and reports show it once, as it stands. The version before
stays in its **Activity**, with who changed it, when and why.

| What | Can it change? |
| --- | --- |
| Date, **From**, **To**, amounts, rate, fee, memo | Yes. |
| The transfer's number | No. It is kept. |
| A transfer between two different foreign currencies | It stays between two foreign currencies. A transfer of any other kind cannot become one. Void it and make a new transfer instead. |

> [!NOTE]
> A transfer the bank already agrees with (one of its sides matched to a bank statement line or in a completed
> reconciliation), or dated in closed books, is edited or voided after Evenbooks asks first: **Edit** and **Void
> transfer** open a box that says what the change touches. Click **Cancel** to leave it, or the **Yes** button to go on.

If the books are closed for the transfer's date, only an owner or admin can edit or void it.

## Void a transfer

When the money never moved, void the transfer.

1. Open the transfer.
2. Click **More**, then **Void**.
3. In the pop-up, type the **Reason** and click **Void transfer**.

Its entry is reversed, so both accounts are back as they were. The transfer stays in the list, marked **Voided**, and
its number is not used again.

## Bank the cash and cheques you received

When you receive cash or a cheque from a customer and record it into **Undeposited funds** (shown as **Not yet
banked**), it waits there until you take it to the bank. Bank it with a deposit: tick the payments on the slip, add
any other money banked with them, and save. See [Bank deposits](guide:banking/bank-deposits).

## Petty cash

A petty cash tin is a cash account. Many businesses keep it at a fixed amount, the **float**, and top it back up when
it runs low. Spending from it is recorded as an [expense](guide:purchases/expenses) paid from the petty cash account,
with the voucher or receipt number.

### Set the float

1. Go to **Banking › Bank and cash** and open the petty cash account, for example 1010 Petty cash.
2. Click the **Petty cash** tab.
3. Type the **Float**, for example 5,000.00, and click **Save float**.

The tab then says how much the tin is kept at and how much it takes to top it up, or that it is full.

### Top it up

1. On the **Petty cash** tab, under **Top up**, choose **From**: the bank or wallet the money comes from.
2. **Amount** starts with what it takes to bring the tin back to its float. Change it if you need to.
3. Set the **Date** and click **Top up**.

A top-up is an ordinary transfer, with the memo "Top-up of" and the account's name.

![The Petty cash tab, with the float and the top-up form](shot:banking-petty-cash)

## Count the cash box

Count each cash box regularly, and always before you hand it to someone else. Whatever the count finds different from
the books is posted, so afterwards the books hold what was counted.

1. Open the cash account and click the **Cash counts** tab.
2. Set **Counted on** and type who **Counted by**, in full.
3. Under **Notes and coins (how many of each)**, type how many of each note and coin you counted: 200, 100, 50, 10, 5
   and 1 birr, and 50, 25, 10 and 5 cents. Evenbooks adds them up. Or type the **Or the total counted** directly.
4. Add a **Note**, for example "Handed over to Meron".
5. Click **Record count**.

Evenbooks says what was counted and, if it differs from the books, by how much. Every count is listed with **Counted
on**, **By**, **Counted**, **Books**, the **Difference** (with the journal entry it made) and the **Note**.

![Cash counts for the cash box, with the counts made and any differences](shot:banking-cash-counts)

### What a count posts

| The count is | Account | Debit | Credit |
| --- | --- | --- | --- |
| More than the books (over) | The cash account | Difference | |
| | Cash over and short | | Difference |
| Less than the books (short) | Cash over and short | Difference | |
| | The cash account | | Difference |

The entry is dated on the day of the count. A count that agrees with the books posts nothing.

> [!WARNING]
> A count is kept as it was made and cannot be changed or deleted. If you made a mistake, count again: the new count
> posts the difference from the books as they now stand.

## Who can do this

| Action | Who |
| --- | --- |
| Transfer between accounts, top up petty cash | Owner, Admin, Accountant, Bookkeeper. |
| See the list of transfers and open one | Anyone who can see Banking. |
| Edit or void a posted transfer | Owner, Admin, Accountant, Bookkeeper. |
| Bank deposits | Owner, Admin, Accountant, Bookkeeper. |
| Set the float | Owner, Admin, Accountant, Bookkeeper. |
| Count a cash box | Owner, Admin, Accountant, Bookkeeper. |

A custom role can be given these one by one: "Banking: transfer between accounts", "Banking: deposit cash and cheques"
and "Banking: count cash boxes". Editing or voiding a posted transfer needs "Edit posted invoices and bills".

## Related

- [Bank, cash and mobile money accounts](guide:banking/bank-and-cash-accounts)
- [Expenses](guide:purchases/expenses)
- [Payments received](guide:sales/payments-received)
- [Reconcile](guide:banking/reconcile)
