---
title: Leases
summary: Record the premises, vehicles and equipment you lease, see what you still owe, and post each lease payment.
---

When your business rents premises or leases a vehicle or machine for a fixed term, set the lease up in Evenbooks. It
then shows the payments still to come, posts each payment correctly, and, for a finance lease, keeps the asset and the
amount you owe on your balance sheet as IFRS for SMEs (section 20) asks.

## Operating or finance?

| Kind | When to use it | How it is recorded |
| --- | --- | --- |
| **Operating (an expense as paid)** | You use the asset for part of its life and give it back: most shop and office rents | Each payment is an expense when it is made |
| **Finance (the asset passes to you)** | The lease covers most of the asset's life, or you will own it at the end | The asset and the lease liability go on the books at the present value of the payments; each payment is split into interest and repayment |

If you are not sure which a lease is, ask your accountant before you set it up: the kind cannot be changed later.

## Before you start

- Setting up and ending a lease needs an accountant, owner or admin. Posting a payment needs someone who may pay
  suppliers (an accountant, owner or admin). The bookkeeper, approver and viewer roles can see leases.
- If the lessor is one of your suppliers, add them first so you can choose them. See
  [Suppliers](guide:purchases/suppliers).

## See your leases

Go to **Accounting › Leases**. Three totals at the top show the payments still due on active leases: **Due within a
year**, **In one to five years** and **Later**.

| Column | What it shows |
| --- | --- |
| **Lease** | Its code and what is leased. Click to open it. **Ended** marks one that takes no more payments |
| **Kind** | Finance or Operating |
| **Lessor** | Who you lease from |
| **Monthly** | The monthly payment |
| **Paid** | Payments made, of the total, such as 3 of 24 |
| **Owed (finance)** | For a finance lease, the liability still owed |
| **To pay** | All payments still to come |

![The Leases page with the payments still due and the Hawassa shop lease](shot:accounting-leases)

The demo company leases its Hawassa shop: **L-HWS Hawassa shop premises**, an operating lease of 24 months at
ETB 18,000.00 a month.

## Set up a lease

1. Click **Set up a lease**.
2. Enter a **Code**, such as `L-2027-01`. It must not be used by another lease or fixed asset.
3. In **What is leased**, describe it, such as "Bole Road shop".
4. Choose the **Lessor**, if they are in your contacts.
5. Choose the **Kind**.
6. Enter **Starts on**, the number of **Months**, and the **Monthly payment**.
7. Tick **Paid in advance (at the start of each month)** if you pay at the start of each month. Leave it clear if you
   pay at the end (in arrears).
8. For an operating lease, choose the **Rent or lease expense** account, such as 6100 Rent expense.
9. For a finance lease, fill in:
   - **Interest rate (% a year)**: the rate in the lease, or your borrowing rate.
   - **Lease liability**: a liability account.
   - **Interest expense**: an expense account, such as 7000 Interest expense.
   - **Asset account**: a fixed asset account.
   - **Accumulated depreciation**: an accumulated depreciation account.
   - **Depreciation expense**: an expense account.
   - **Depreciate over (months)**: empty for the lease term.
10. Click **Set up the lease**.

**What it posts:** an operating lease posts nothing when it is set up. A finance lease posts, on its first day, a debit
to the asset account and a credit to the lease liability, at the present value of the payments. The asset is put on the
[fixed asset register](guide:accounting/fixed-assets) at that cost and depreciated straight line with your other assets
in the monthly run.

## Pay a lease

Payments are posted one at a time, in order.

1. Open the lease.
2. The card **Payment** and its number **of** the total shows the next payment due: for a finance lease, how much is
   interest and how much comes off the liability, and its due date.
3. Enter **Paid on** (today or earlier) and choose the account it was **Paid from**.
4. Click **Post the payment**.

![A lease's page with its next payment and the schedule of payments](shot:accounting-lease-detail)

**What it posts:**

- **Operating lease:** a debit to the rent or lease expense and a credit to the bank, wallet or cash account.
- **Finance lease:** a debit to interest expense for the interest part, a debit to the lease liability for the rest,
  and a credit to the bank, wallet or cash account for the whole payment.

## The schedule

The lease's page lists every payment: its number (**#**), **Due** date, **Payment** and, for a finance lease, the
**Interest**, the **Repayment** and what is **Owed after**. **Paid** shows the date it was paid, linked to its journal
entry; payments still to come are greyed.

For a finance lease, the page also shows the **Rate**, the amount it was **Recognised at** (linked to the entry that
recognised it) and a link to **The asset** on the register.

## End a lease

When a lease ends early, or is paid in full, click **End the lease** at the foot of its page. It takes no more payments
and leaves the totals of payments still due.

> [!NOTE]
> Ending a lease posts nothing. If a finance lease ends early, settle what is still owed with your accountant, and
> dispose of the asset on the fixed asset register if you give it back.

## Related

- [Fixed assets](guide:accounting/fixed-assets)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Financial statements](guide:reports/financial-statements)
