---
title: Post-dated cheques
summary: Hold cheques dated in the future out of the books until their date, then present them as payments; and follow every cheque on the cheque register.
---

A **post-dated cheque** is a cheque dated later than the day it changes hands: a hotel gives you a cheque today dated
the end of the month, or you give a supplier a cheque they may cash only in two weeks. The money does not move until
the date on the cheque, so it should not be in your books yet. Evenbooks keeps such cheques in a register, out of the
books, and turns each one into an ordinary payment when its date comes.

A cheque dated today or earlier is not post-dated: record it straight away as a
[payment received](guide:sales/payments-received) or a [payment made](guide:purchases/pay-suppliers), with the method
**Cheque**.

## Before you start

- The customer or supplier must exist.
- You need a bank account: a cheque is banked into, or drawn on, a bank account.

## The post-dated cheques list

Go to **Banking › Post-dated cheques**. Above the list, Evenbooks sums up what is held, for example "Held: 2 received,
ETB 85,000.00", and reminds you they are not in the books until presented.

Each cheque shows the date it is **Dated** (with **Due** once that date has come), the **Cheque** number with when it
was received or written and the customer's bank, who it is **From or to**, the bank **Account**, the **Amount** and its
**Status**.

| Status | What it means |
| --- | --- |
| **Held** | Recorded, waiting for its date. Not in the books. |
| **Presented** | Its date came and it became a payment. A link opens the payment. |
| **Cancelled** | Returned or torn up. It never became a payment. |

Before the first cheque is recorded, the list says "No post-dated cheques yet." and what the register is for.

If your role records payments received but not banking (Sales, for example), you see only the cheques received. If it
pays suppliers but not banking, you see only the cheques written.

![Post-dated cheques held, with the form to record one](shot:banking-post-dated)

## Record a post-dated cheque

1. Go to **Banking › Post-dated cheques**.
2. Under **Record a post-dated cheque**, choose **The cheque**: **Received from a customer** or **Written to a
   supplier**.
3. Choose the **Customer** or **Supplier**.
4. Choose the bank account: **To be banked in** for a cheque received, **Drawn on** for one you wrote.
5. Type the **Cheque number**. For a cheque received, type **Their bank** too.
6. Set **Received on** (or **Written on**): the day it changed hands, today or earlier.
7. Set **Dated**: the date written on the cheque. It must be after the day it changed hands.
8. Choose the **Currency** and type the **Amount**.
9. Add a **Note** if you like, then click **Record the cheque**.

Evenbooks says "Held until its date. It is not in the books yet."

## Present a cheque on its date

On or after the cheque's date, it shows **Due** and a **Present** button.

1. Go to **Banking › Post-dated cheques**.
2. On the due cheque, look at **Apply it to**. It lists the customer's open invoices (for a cheque received) or the
   supplier's open bills (for a cheque written) in the cheque's currency, the oldest due first. The cheque's amount is
   already spread over them in that order.
3. Change the amounts if the cheque pays other invoices or bills. Clear an amount to leave that one out.
4. For a cheque in another currency on an account kept in ETB, check the **Rate** and the amount in ETB against the
   bank's advice. Type the rate, or the ETB amount the bank gave, and the other follows. Without either, the cheque is
   not presented and the form asks for one.
5. Click **Present**.

The cheque becomes a cheque payment dated today: a payment received from the customer into the bank account, or a
payment made to the supplier from it, with the reference "Post-dated cheque" and its number. It is applied to the
invoices or bills you chose, so they owe that much less. The status changes to **Presented**, with a link to the
payment.

What you do not apply stays on the payment as money not allocated. If the customer or supplier has nothing open, the
cheque says so and the whole payment stays unapplied. Open the payment from the link later and apply it under **Not
allocated**.

Evenbooks refuses an amount larger than what an invoice or bill still owes, or more in total than the cheque.

A cheque cannot be presented before its date.

## Cancel a cheque

If the customer takes the cheque back, or you never hand yours over:

1. On the held cheque, open **Cancel**.
2. Type why, for example "Returned to the customer".
3. Click **Cancel the cheque**.

Nothing was in the books, so nothing is undone.

## What happens in your books

| Step | What posts |
| --- | --- |
| Record a post-dated cheque | Nothing. It is held in the register. |
| Present a cheque received | A payment received: **Dr** the bank account, **Cr** Accounts receivable, applied to the invoices you chose. |
| Present a cheque written | A payment made: **Dr** Accounts payable, **Cr** the bank account, applied to the bills you chose. |
| Cancel a cheque | Nothing. |

Held cheques still count in your planning: the [cash forecast](guide:reports/cash-forecast-and-health) shows each one
on its date, as money coming in or going out.

## The cheque register

Every bank account has a register of the cheques written from it and received into it, whether they were post-dated or
not.

1. Go to **Banking › Bank and cash** and open the bank account.
2. Click the **Cheques** tab.
3. Choose **Written** or **Received**.

Each cheque shows its **Number**, **Date**, who it was **Paid to** or **From**, its **Status** and **Amount**. Click
the number to open the payment. On **Written**, Evenbooks also shows the **Next cheque number**.

![The cheque register of the bank account](shot:banking-cheques)

| Status | What it means |
| --- | --- |
| **Issued** | A cheque you wrote that the bank has not shown yet. |
| **Cleared** | The bank shows it: matched to a statement line, or ticked in a reconciliation. |
| **Cancelled** | A cheque you wrote whose payment was reversed. The number is kept. |
| **Received** | A cheque you received that the bank has not shown yet. |
| **Bounced** | A cheque you received that bounced, with the date. |
| **Reversed** | A cheque you received whose payment was reversed. |

> [!TIP]
> To write a cheque to a supplier, pay their bill with the method **Cheque** and the number from the cheque book. Each
> number can be used once per account. The payment's page has **Print** beside the cheque number to lay out the cheque.
> See [Pay suppliers](guide:purchases/pay-suppliers#a-payment-s-page).

## Who can do this

| Action | Who |
| --- | --- |
| Record, see, present and cancel cheques received | Owner, Admin, Accountant, Bookkeeper, Sales (whoever can receive payments). |
| Record, see, present and cancel cheques written | Owner, Admin, Accountant (whoever can pay suppliers). |
| See every post-dated cheque | Owner, Admin, Accountant, Bookkeeper, Viewer (whoever sees banking). |
| See the cheque register of a bank account | Owner, Admin, Accountant, Bookkeeper, Viewer. |

## Related

- [Payments received](guide:sales/payments-received)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Reconcile](guide:banking/reconcile)
- [Cash forecast and health](guide:reports/cash-forecast-and-health)
