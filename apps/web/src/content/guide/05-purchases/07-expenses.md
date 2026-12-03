---
title: Expenses
summary: Record something already paid for on the spot, from cash, the bank or a mobile money wallet, in one step.
---

An **expense** is a purchase paid for at the moment you buy it: diesel for the delivery van paid in cash, the
electricity bill paid by telebirr, stationery bought with the petty cash. There is no bill to approve and pay later:
you record what was bought and where the money came from, and it posts at once.

If the supplier gives you credit and you will pay later, enter a [bill](guide:purchases/bills) instead. If a member of
staff paid out of their own pocket, they make an [expense claim](guide:purchases/expense-claims).

## Before you start

- The payee must be a supplier. Add them first if needed, for example a fuel station:
  [Add a supplier](guide:purchases/suppliers#add-a-supplier).
- You need the bank, cash or mobile money account the money came from:
  [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

## The expenses list

Go to **Purchases › Expenses**. Every expense is listed, newest first: **Date**, **No.**, **Payee**, **Receipt no.**,
**Payment account** and **Amount**. A voided expense is marked **Void**.

![The expenses list with fuel and electricity paid on the spot](shot:purchases-expenses-list)

## Record an expense

1. Go to **Purchases › Expenses** and click **+ Record an expense** (or press <kbd>Ctrl</kbd> <kbd>K</kbd> and type
   "new expense").
2. In **Paid to**, choose the supplier.
3. Type the **Receipt number** as printed on the receipt.
4. In **Paid from**, choose the account the money left, for example 1000 Cash on hand.
5. In **Paid by**, choose how it was paid: **Cash**, **Card**, **Bank transfer**, **Mobile money (telebirr, M-PESA …)**,
   **Cheque** or **Other**.
6. Set the **Payment date**. It cannot be in the future.
7. Check the **Currency** and whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of
   tax**.
8. Under **Category details**, add a line for each thing bought: the **Category** (the account), a **Description**,
   the **Amount** and the **Tax**.
9. Add **Notes (optional)**, tick any **Tags**, and attach a photo of the receipt under **Attachments**.
10. Click **Record expense**. The expense is posted and its page opens.

![A new expense paid from cash](shot:purchases-expense-new)

| Field | What to enter |
| --- | --- |
| **Paid to** | The supplier you paid. Required. |
| **Receipt number** | The number on their receipt, so you can find it again. |
| **Paid from** | The bank, cash or mobile money account the money came from. Required. |
| **Paid by** | How you paid. |
| **Expense no.** | Filled with the next number in the sequence. You type your own only if your company numbers expenses by hand ([Forms and numbering](guide:settings/forms-and-numbering)). |
| **Payment date** | When you paid. Today or earlier. |
| **Category** | The account the cost goes to, for example 6400 Vehicle and fuel. An expense account, or a fixed asset or prepayment account. |
| **Tax** | The VAT on the line, if the receipt shows VAT. |
| **Attachments** | PDF, PNG, JPEG or WebP, up to 10 MB each. |

An expense has **Category details** only. To buy stock products, use a bill or a purchase order, so the goods come
into a warehouse.

> [!TIP]
> Petty cash works the same way: record each voucher as an expense paid from the petty cash account, with the voucher
> or receipt number. See [Transfers and cash counts](guide:banking/transfers-and-cash-counts) for topping the box up
> and counting it.

## What happens in your books

An expense posts as soon as you record it:

| Account | Debit | Credit |
| --- | --- | --- |
| The line's expense or asset account | Amount before VAT | |
| VAT receivable (input VAT) | VAT | |
| The **Paid from** account | | Total paid |

For example, diesel for the delivery van, ETB 4,200.00 from TotalEnergies Bole paid in cash, posts ETB 4,200.00 to
6400 Vehicle and fuel and takes ETB 4,200.00 out of 1000 Cash on hand.

VAT goes to **VAT receivable** only when your company is registered for VAT on the payment date. Otherwise the VAT is
part of the cost. Open **What this posts to the books** on the form to see the entry before you save: **Dr Expense or
asset**, **Dr VAT receivable**, **Cr Paid from**.

A foreign-currency expense must be paid from an account in that currency or in your company's currency.

## An expense's page

Click an expense's number in the list. It shows who was **Paid to**, the **Date**, **Receipt**, **Paid from**, **Paid
by**, the lines and the **Total paid**, with the journal entry it posted below. Add **Attachments** and **Tags** from
the right side. The status is **Paid** (or **Void**).

![An expense with its lines and the entry it posted](shot:purchases-expense-detail)

## Void an expense entered by mistake

An expense cannot be edited after it is recorded. If it is wrong:

1. Open the expense.
2. In **Void this expense**, type the **Reason**.
3. Click **Void expense**.
4. Record it again correctly.

> [!WARNING]
> Voiding reverses the expense's entry and cannot be undone. The number is kept, marked **Void**, so the gap in the
> sequence is explained.

## Who can do this

| Action | Who |
| --- | --- |
| Record an expense | Owner, Admin, Accountant, Bookkeeper. |
| Void an expense | Owner, Admin, Accountant, Bookkeeper, or a custom role with "Edit posted invoices and bills". |
| See expenses | Also Approver and Viewer. |

## Related

- [Expense claims](guide:purchases/expense-claims)
- [Bills](guide:purchases/bills)
- [Bank statements](guide:banking/bank-statements)
- [Chart of accounts](guide:accounting/chart-of-accounts)
