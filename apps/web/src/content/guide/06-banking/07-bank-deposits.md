---
title: Bank deposits
summary: Bank the payments waiting in undeposited funds and other money on one deposit slip, into an account in any currency, add a bank account as you go, edit a deposit with its history kept, or void it.
---

When you receive cash or a cheque and record it into **Undeposited funds** (shown as **Not yet banked**), it waits
there until you take it to the bank. A bank deposit takes the payments you bank together, plus any other money on the
same slip, into the bank in one line, so your books match the bank's deposit slip and its statement.

## Before you start

- Record each customer payment into **Undeposited funds**. See [Payments received](guide:sales/payments-received).
- You need to be an owner, admin, accountant or bookkeeper. A viewer can see deposits but not make them.

## Make a deposit

1. Go to **Banking › Bank deposits** and click **Make a deposit** (or click **Make a deposit** on **Banking › Bank and
   cash**).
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
   **Description**, the **Method**, the **Ref no.** and the **Amount**. Typing on the last line opens another;
   **Add lines** adds two more and **Clear all lines** starts again. A negative amount takes money out, such as a fee
   the bank kept.
6. If you kept some cash back, choose where it goes in **Cash back goes to** (petty cash, for example), and type the
   **Cash back amount** and a **Cash back memo**.
7. Type a **Memo** if the deposit needs one. It can run to several lines.
8. Check the **Total**: the payments, plus the other funds, less the cash back. It is what reaches the account.
9. Click **Save and close** to open the deposit, or **Save and new** to start the next one.

![A deposit of two waiting payments, with other money on a line](shot:banking-deposit)

The form checks itself as you go: a line without an account or an amount, a cash back without an account, or a total
of nothing is pointed out before anything is saved.

Money the owner put in goes on a line from the owner's capital account, so the capital is recorded. A line from
another of your bank or wallet accounts records money moving from that account into this one, and the form says so
under the line: for money between your banks, use a [transfer](guide:banking/transfers-and-cash-counts) instead. Cash
from a cash account (the cash box) is an ordinary deposit, and saved deposits show such lines as **From** that account.

A deposit posts one entry: **Dr** the account (the total), **Dr** the cash back account, **Cr** Undeposited funds once for
each payment (named, so its register shows who each one was from) and **Cr** each other line's account. A payment is
on one deposit only: once banked, it is no longer offered.

> [!NOTE]
> Deposits made before December 2026 were typed amounts, not linked to payments. Those payments may still show as
> waiting. To clear them, put the matching amount on a line from **Undeposited funds** instead of ticking them, or ask
> your accountant.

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
  currency. An account in a third currency is greyed: point at it to see why;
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
2. Change what was wrong: tick or untick payments, change a line, the account, the date, the cash back, the rate, or
   what the bank gave for a payment in another currency.
3. In **What changed and why**, give the reason. It is required.
4. Click **Save changes**.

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
and the total.
