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
2. Click **More**, then **Record a supplier credit**.
3. Type the **Supplier's credit note number**. If another credit from the same supplier already has it, a note says
   so as you type; you can still save. **Our no.** is your own number for the credit: keep the next in the sequence,
   or type your own.
4. Set the **Date**. It cannot be before the bill's date.
5. In **Reason**, say why, for example "200 bags returned, misprinted". It is required.
6. Under **Lines credited**, the bill's lines are copied in. Change the **Qty** and **Unit price** to what the credit
   note gives back, and remove (**×**) the lines it does not cover.
7. If the credit is for goods you sent back, tick **The goods went back to the supplier** (shown when a line is a
   product). Leave it off for a price correction on goods you keep.
8. Check the **Credit** total, then click **Save and close**. The credit is saved and posted in one step, and opens on
   its own page. If your role does not approve bills, the bar says "Saving sends it for approval.", and it waits for
   someone who does.

To keep it unposted for now, click **Save draft** instead, and post it later with **Post** at the top of its page. If
it cannot be posted (the period is closed, for example), it is kept as a draft and its page says why.

A credit can never take back more than the bill still has to credit: Evenbooks refuses a credit larger than that. Its
lines are above zero, as the credit itself takes the amount away: a minus in **Qty** or **Unit price** is refused as you
type.

## Fix a mistake

Open the credit from **Purchases › Supplier credits** and click **More**, then **Fix a mistake**. The pop-up shows what
you can do for the state it is in.

| The supplier credit is | What to do |
| --- | --- |
| **Draft** or **Awaiting approval** | Click **Edit draft**. Change the **Supplier's credit note number**, **Date**, **Reason**, lines or **The goods went back to the supplier**, then click **Save draft** to keep it unposted, or **Save and close** to post it. |
| A draft that should never have been recorded | Click **More**, then **Void**. Type the **Reason** and click **Void supplier credit**. Nothing was in the books; the number is kept. |
| Posted, and wrong | A posted credit is not edited. Void it (below), then record the supplier credit again from its bill with the right lines. |
| Posted, and the supplier refunded part of it | It cannot be voided as it is; the pop-up says why. Reverse the refund first (open it from **Sales › Refunds**), then void the credit. |

### Void a posted supplier credit

1. Open the credit and click **More**, then **Void**.
2. In **Reason**, say why, for example "Entered twice".
3. Click **Void supplier credit**.

The credit comes off every bill it was applied to, so those bills are owed again for that amount. Its entry is reversed,
goods it sent back come into stock again, and its number is kept. The credit's history and each bill's history show
**Credit taken off (supplier credit voided)**.

> [!WARNING]
> Voiding cannot be undone. If you void a credit by mistake, record it again from the bill.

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
| **Void** | Voided: it no longer counts, and the bills it was applied to are owed again. |

## What happens in your books

Approving a supplier credit posts the opposite of a bill:

| Account | Debit | Credit |
| --- | --- | --- |
| Accounts payable | Credit total | |
| Each line's account, as on the bill, or Inventory | | Amount before VAT |
| VAT receivable (input VAT) | | VAT on the credit |

As with bills, VAT goes back through **VAT receivable** only when your company is registered for VAT on the date;
otherwise it is part of the cost.

Applying it to a bill posts nothing, except in another currency when the bill is at another rate: then Accounts
payable moves from the credit's rate to the bill's, and the difference goes to exchange gains and losses.

At the same moment, the credit is applied to its original bill for as much as that bill still owes. If the bill is
already paid, or owes less than the credit, the rest stays on the credit to use later.

When **The goods went back to the supplier** is ticked, the products leave the warehouse they came into at today's
average cost. The entry credits Inventory with the line amounts, and any difference from the stock's value goes to
**Inventory adjustments**, so the inventory account always equals the stock on hand.

## Use what is left of a credit

Open the credit. While any of it is left, its main button is **Apply credit**, and **More** has **Record a refund**.
The summary beside it shows the **Remaining credit**.

![A supplier credit with the credit left to apply](shot:purchases-supplier-credit-detail)

### Apply it to another bill

1. Click **Apply credit**, at the top of the page. The pop-up shows the **Credit left**.
2. Choose the **Bill**. Only the same supplier's open bills in the same currency are offered.
3. Type the **Amount** to apply. More than the credit left, or than the bill owes, shows in red with the reason, and
   the button stays off.
4. Click **Apply credit**.

If the supplier has no other open bill, the pop-up says so and the credit waits for their next bill.

In another currency, the supplier credit keeps the rate of the bill it corrects, and the bill you apply it to may have
been entered at another rate. Applying it then books the difference to exchange gains and losses, so Accounts payable
in the trial balance and the supplier's open bills keep agreeing. For example, USD 40.00 of a credit at 130
(ETB 5,200.00) settling USD 40.00 of a bill at 135 (ETB 5,400.00) books an exchange gain of ETB 200.00. Un-applying
it, or voiding the credit, reverses that entry.

### Use a credit

A supplier credit with credit left is also listed under **Credits available** when you choose its supplier in
**Purchases › Payments made › + Pay bills**. Click **Apply** beside it to spread it over several bills at once, the
oldest first, or over an amount you owe the supplier by journal. See
[Use a credit](guide:purchases/pay-suppliers#use-a-credit).

### Undo an application

A supplier credit taken off a bill can be put back without voiding the credit, while both stay posted.

1. Open the supplier credit or the bill and click the **Applied** tab in the panel beside it. It lists each
   settlement: what it is with, the date and the amount.
2. Click **Un-apply** beside the one to undo, check **Date un-applied**, and click **Un-apply**.

The bill owes that amount again and the credit has it as **Remaining credit** again. Neither document changes
otherwise, and the credit can be applied again, to the same bill or another. This works for the application made when
the credit was approved too. See [Undo an application](guide:purchases/pay-suppliers#undo-an-application) for the rules
on dates and closed books.

### Take a refund

When the supplier pays you the money back instead:

1. Open the credit and click **More**, then **Record a refund**.
2. Type the **Amount** (at most what is left: more shows in red, and the button stays off).
3. Choose where it went in **Received into**: a bank, cash or mobile money account.
4. Choose the **Payment method** and **Date**. For a cheque, type the **Cheque number (cheques only)**.
5. Add a **Reference** and click **Save and close**.

The refund posts **Dr** the money account and **Cr Accounts payable**, using up that part of the credit.

Not ready to record it yet? Click **Save draft** instead. It waits on the **Drafts** tab of **Sales › Refunds**: see
[Save a refund as a draft](guide:sales/credit-notes-and-refunds#save-a-refund-as-a-draft).

## Who can do this

| Action | Who |
| --- | --- |
| Record a supplier credit, edit its draft | Owner, Admin, Accountant, Bookkeeper, Purchasing. |
| Approve it | Owner, Admin, Accountant, Approver. |
| Apply credit to a bill, un-apply it | Owner, Admin, Accountant (whoever can pay suppliers). |
| Record a refund received | Owner, Admin, Accountant, Bookkeeper, Sales (whoever can receive payments). |
| Void a supplier credit, draft or posted | Owner, Admin, Accountant, Bookkeeper, or a custom role with "Edit posted invoices and bills". |

## Related

- [Bills](guide:purchases/bills)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Supplier statements](guide:purchases/supplier-statements)
- [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts)
