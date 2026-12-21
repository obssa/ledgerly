---
title: Expense claims
summary: Claim back what you paid for the company out of your own pocket, have it approved, and get paid like any bill.
---

An **expense claim** is for money a member of the team spent for the company from their own pocket: the bus to the
washing stations, lunch with a cooperative, a taxi to the airport. The person who paid lists the receipts and sends
the claim for approval. Once someone else approves it, it becomes a bill payable to that person, and it is paid like
any other bill.

## Who claims and who approves

- **Anyone who works in the company** can claim, whatever their role (viewers cannot). You see your own claims.
- **Someone who approves bills** (owner, admin, accountant or approver) approves the claim. You never approve your own
  claim, even as the owner.
- **Someone who pays suppliers** pays it.

Owners, admins, accountants, bookkeepers, purchasing staff and approvers who can see bills see everyone's claims.

## The claims list

Go to **Purchases › Expense claims**. Each claim shows its **Date**, **Employee**, **Description**, **Status** and
**Amount**. The note above the list says whether you see your own claims or everyone's.

![The expense claims list](shot:purchases-expense-claims-list)

| Status | What it means |
| --- | --- |
| **Draft** | Saved by the claimant; not sent yet. |
| **Awaiting approval** | Sent; waiting for someone who approves bills. |
| **Approved, to be paid** | Approved and posted; the company owes the claimant. |
| **Part paid** | Some of it is paid. |
| **Paid** | Paid in full. |
| **Void** | Cancelled. |

## Make a claim

1. Go to **Purchases › Expense claims** and click **+ New claim**.
2. Set the **Date**. It cannot be in the future.
3. In **What it was for**, describe the trip or purpose, for example "Visit to the Sidama washing stations".
4. Add one row per receipt:
   - **What it was**: for example "Bus to Hawassa and back".
   - **Amount**: the amount on the receipt, tax included.
   - **Expense**: the account it belongs to, for example 6400 Vehicle and fuel.
   - **Tax**: the VAT on the receipt, if it shows VAT; otherwise leave **None**. The tax in the amount and the net
     amount show under it as you type.
5. Click **+ Another line** for more rows (up to 20). Rows left empty are ignored.
6. Click **Save claim**. The claim is saved as a draft and opens.

![A new expense claim with two receipts](shot:purchases-expense-claim-new)

## Claim mileage and daily allowance

Once an owner or admin sets the rates under **Settings › Accounting › Mileage and daily allowance**, each row of a claim
has a **Kind**: **Receipt**, **Mileage** or **Daily allowance**. The rates show above the rows.

1. Choose **Mileage** for driving your own vehicle on company business, or **Daily allowance** for each day away.
2. In **What it was**, describe it, for example "Addis Ababa to Adama and back" or "Two days in Hawassa".
3. Enter the **km** driven or the number of **days**. The amount shows under it: for example 120 km × 12.50 = 1,500.00.

You do not enter an amount, an expense account or a tax: the amount comes from the company's rate, it goes to the
account set with the rate, and no VAT is reclaimed on it. Mileage and allowance are claimed in your company's own
currency. On the claim's page the line reads, for example, "Mileage: 120 km × 12.50". A claim keeps the rate it was
made at, even if the rate changes later.

## Change a draft claim

Until you send it, you can change your own claim: on its page, open **Change** › **Change the claim**, correct the
rows and click **Save changes**. Each change is kept in the **Activity** tab. Once the claim is sent for approval it can
no longer be changed by you; whoever approves bills reviews it as a bill.

## Add the receipts and send the claim

1. On the claim's page, click the **Files** tab in the panel beside the claim, then **Choose files**, and add a photo or
   scan of each receipt.
2. Check the receipts and the **Claimed** total.
3. Click **Send for approval** in the bar at the top.

The claim shows **Awaiting approval**, with "Waiting for someone who approves bills." Its history is in the
**Activity** tab beside it.

![An expense claim with its receipts, and the panel beside it](shot:purchases-expense-claim-detail)

> [!TIP]
> Attach the receipts before you send the claim. The person approving it will want to see them, and they stay with the
> bill for your auditor.

## Approve a claim

1. Open the claim from **Purchases › Expense claims**.
2. Click **Review and approve it as a bill** in the bar at the top. The claim opens as a bill, with the claimant as the supplier.
3. Check the lines against the attached receipts.
4. Click **Approve and post**.

If the claim was made by you, Evenbooks refuses: "your own expense claim: someone else approves it."

## Pay the claimant

An approved claim is paid like any bill:

1. Go to **Purchases › Payments made** and click **+ Pay bills**.
2. Choose the claimant in **Supplier** and click **Show open bills**.
3. Pay the claim, from the bank, cash or the claimant's mobile money wallet. See
   [Pay suppliers](guide:purchases/pay-suppliers).

The panel beside the claim shows what is **Still to be paid** until it is **Paid**.

> [!NOTE]
> The first time someone claims, Evenbooks adds a supplier record in their name, so the claim can be paid. Add their
> bank or wallet details there under **Bank details for paying them**. Evenbooks treats that record like any supplier, so on a
> large claim it may suggest withholding tax. Paying back an employee is not buying from a supplier: check with your
> accountant before you keep any **Tax withheld**.

## What happens in your books

Saving and sending a claim posts nothing. Approving it posts it as a bill:

| Account | Debit | Credit |
| --- | --- | --- |
| Each receipt's expense account | Amount before VAT | |
| The account set for mileage or daily allowance | km or days × the rate | |
| VAT receivable (input VAT) | VAT, when your company is registered for VAT | |
| Accounts payable (the claimant) | | Total claimed |

Because the amounts are typed as paid, tax included, Evenbooks takes the VAT out of each amount. Paying the claim then
debits Accounts payable and credits the account you paid from.

For example, the demo claim for the visit to the Sidama washing stations has two receipts, ETB 900.00 and ETB 640.00,
for a claim of ETB 1,540.00.

## Related

- [Expenses](guide:purchases/expenses)
- [Bills](guide:purchases/bills)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Team and roles](guide:settings/team-and-roles)
- [Accounting settings](guide:settings/accounting-settings#mileage-and-daily-allowance)
