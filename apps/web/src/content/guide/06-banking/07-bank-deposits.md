---
title: Bank deposits
summary: Bank the payments waiting in undeposited funds and other money on one deposit slip, add a bank account as you go, edit a deposit with its history kept, or void it.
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
2. In **Account**, choose where the money is banked. Its balance shows under it. If the account is missing, choose
   **+ Add new**: give its name and kind, tick **Is a sub-account** to put it under another account of the same kind
   (a savings account under its current account), and save. It is added and chosen.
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

Deposits are in your company's currency, into its bank, wallet and cash accounts. An account kept in another currency is
filled with a [transfer](guide:banking/transfers-and-cash-counts).

> [!NOTE]
> Deposits made before December 2026 were typed amounts, not linked to payments. Those payments may still show as
> waiting. To clear them, put the matching amount on a line from **Undeposited funds** instead of ticking them, or ask
> your accountant.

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
2. Change what was wrong: tick or untick payments, change a line, the account, the date or the cash back.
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
