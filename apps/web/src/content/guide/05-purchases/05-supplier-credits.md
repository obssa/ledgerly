---
title: Supplier credits
summary: Record a credit note from a supplier for goods returned or a price reduced, apply it to their bills or take a refund.
---

A **supplier credit** records a credit note a supplier gives you: you sent back 200 misprinted bags, or the telephone
company took a day's charge off for an outage. It reduces what you owe that supplier. Evenbooks always records a
supplier credit against the bill it corrects, so the two stay linked.

Use a supplier credit when the bill is posted and is right as it was at the time. To correct a typing mistake on a
bill, see [Fix a mistake](guide:purchases/bills#fix-a-mistake).

## Before you start

- The bill being credited must be posted (it may already be paid, in part or in full).
- Have the supplier's credit note to hand: its number, date and lines.

## Record a supplier credit

1. Open the bill from **Purchases › Bills**.
2. In **Fix a mistake**, under **Issue a supplier credit**, click **Record a supplier credit**.
3. Type the **Supplier's credit note number**.
4. Set the **Date**. It cannot be before the bill's date.
5. In **Reason**, say why, for example "200 bags returned, misprinted". It is required.
6. Under **Lines credited**, the bill's lines are copied in. Change the **Qty** and **Unit price** to what the credit
   note gives back, and remove (**×**) the lines it does not cover.
7. If the credit is for goods you sent back, tick **The goods went back to the supplier** (shown when a line is a
   product). Leave it off for a price correction on goods you keep.
8. Check the **Credit** total, then click **Save supplier credit**.

The credit opens on its own page as a draft. Approve it as you would a bill: click **Approve and post**, or **Send for
approval** if your role does not approve bills.

> [!IMPORTANT]
> A supplier credit cannot be edited once it is saved, and a posted credit cannot be voided. Check the lines and
> amounts against the supplier's credit note before you save and before you approve.

A credit can never take back more than the bill still has to credit: Evenbooks refuses a credit larger than that.

## The supplier credits list

Go to **Purchases › Supplier credits** to see every credit: **Date**, **No.** (ours), **Supplier**, **Supplier credit
no.** (theirs), **Original bill**, **Amount**, **Open balance** and **Status**.

![The supplier credits list](shot:purchases-supplier-credits-list)

| Status | What it means |
| --- | --- |
| **Draft**, **Awaiting approval** | Not in the books yet. |
| **Unapplied** | Posted; none of it is used yet. |
| **Partially applied** | Posted; part is used against bills or refunded. |
| **Applied** | All used. |

## What happens in your books

Approving a supplier credit posts the opposite of a bill:

| Account | Debit | Credit |
| --- | --- | --- |
| Accounts payable | Credit total | |
| The line's expense account, or Inventory | | Amount before VAT |
| VAT receivable (input VAT) | | VAT on the credit |

As with bills, VAT goes back through **VAT receivable** only when your company is registered for VAT on the date;
otherwise it is part of the cost.

At the same moment, the credit is applied to its original bill for as much as that bill still owes. If the bill is
already paid, or owes less than the credit, the rest stays on the credit to use later.

When **The goods went back to the supplier** is ticked, the products leave the warehouse they came into at today's
average cost. The entry credits Inventory with the line amounts, and any difference from the stock's value goes to
**Inventory adjustments**, so the inventory account always equals the stock on hand.

## Use what is left of a credit

Open the credit. If any of it is left, the right side shows what you can do with it.

![A supplier credit with the credit left to apply](shot:purchases-supplier-credit-detail)

### Apply it to another bill

1. In **Apply credit**, under **Credit left**, choose the **Bill**. Only the same supplier's open bills in the same
   currency are offered.
2. Type the **Amount** to apply.
3. Click **Apply credit**.

If the supplier has no other open bill, the panel says so and the credit waits for their next bill.

### Take a refund

When the supplier pays you the money back instead:

1. In **Record the supplier's refund**, type the **Amount** (at most what is left).
2. Choose where it went in **Received into**: a bank, cash or mobile money account.
3. Choose the **Method** and **Date**. For a cheque, type the **Cheque number (cheques only)**.
4. Add a **Reference** and click **Record refund received**.

The refund posts **Dr** the money account and **Cr Accounts payable**, using up that part of the credit.

## Who can do this

| Action | Who |
| --- | --- |
| Record a supplier credit | Owner, Admin, Accountant, Bookkeeper, Purchasing. |
| Approve it | Owner, Admin, Accountant, Approver. |
| Apply credit to a bill | Owner, Admin, Accountant (whoever can pay suppliers). |
| Record a refund received | Owner, Admin, Accountant, Bookkeeper, Sales (whoever can receive payments). |

## Related

- [Bills](guide:purchases/bills)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Supplier statements](guide:purchases/supplier-statements)
- [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts)
