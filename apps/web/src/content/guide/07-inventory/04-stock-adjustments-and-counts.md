---
title: Stock adjustments and counts
summary: Record opening stock, correct stock for damage or loss, and count a warehouse so the books match the shelves.
---

Most stock moves come from documents: bills and goods received bring stock in, invoices, cash sales and delivery notes
take it out. For everything else there are adjustments and counts. Each one moves the stock and posts its value to
your books in the same step, so the Inventory account always agrees with what is on hand.

## Before you start

- The product must be a stock product, and you need at least one warehouse. See
  [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand#add-a-warehouse).
- Adjustments and counts post to the ledger, so only the **owner**, an **admin** or an **accountant** can record them.
  Other roles do not see the **Adjust stock** form, and are told their role cannot record a count.
- The date must not be in the future, and not in a period whose books are closed. See
  [Close the books](guide:accounting/close-the-books).

## Record opening stock

When you start using Evenbooks, record what you already hold, product by product and warehouse by warehouse.

For a product you have not added yet, type it under **On hand now** as you
[add the product](guide:inventory/products-and-services#add-a-product-or-service). For one that is already in the list:

1. Go to **Inventory › Products and services** and open the product.
2. Open the **Stock** tab.
3. Under **Adjust stock**, choose the **Warehouse**.
4. In **Quantity (minus to take out)**, type what is on hand, such as *180*.
5. In **Unit cost (stock coming in)**, type what one unit cost you, such as *640.00*.
6. Set the **Date** to your conversion date, the date your opening balances are as at.
7. In **Reason**, type something like *Opening count*.
8. Tick **Opening stock (against opening balance equity)**.
9. Click **Record**.

Evenbooks says *Recorded. Value …, posted to the ledger.* The demo company did exactly this: 180 bags of roasted coffee
at ETB 640.00 in Bole roastery, and 35 more in Hawassa shop.

![The Stock tab of a product with what is on hand and the Adjust stock form](shot:inventory-product-stock)

> [!TIP]
> Inventory is not typed as one figure on the opening balances page. It comes from the opening stock you record here,
> product by product, so the Inventory account always matches the stock behind it. Make the opening stock add up to
> the Inventory figure in your old trial balance. See [Opening balances](guide:moving-your-books/opening-balances).

## Adjust stock

Use an adjustment for damage, theft, samples, spoilage, or stock found that was never recorded.

1. Open the product and its **Stock** tab.
2. Under **Adjust stock**, choose the **Warehouse**.
3. In **Quantity (minus to take out)**, type the change: *-3* for three bags torn, *5* for five found.
4. For stock coming in, type the **Unit cost (stock coming in)**. For stock going out, leave it empty: it leaves at its
   cost (see below).
5. Check the **Date**.
6. In **Reason**, say why, such as *Bags torn in transit*. At least three characters are required.
7. Leave **Opening stock** unticked.
8. Click **Record**.

| Field | What to enter |
| --- | --- |
| **Warehouse** | Where the stock is. |
| **Quantity (minus to take out)** | A positive number brings stock in; a negative number takes it out. Never zero. |
| **Unit cost (stock coming in)** | Required for stock coming in. Ignored for stock going out; the hint under the field says how this product's stock leaves, by its costing. |
| **Batch** / **Serial numbers** | Shown only for products tracked by batch or serial number. See [Bins, batches and expiry](guide:inventory/bins-batches-and-expiry). |
| **Expires on (coming in)** | For a new batch coming in. |
| **Date** | The day it happened. Not in the future. |
| **Reason** | Why. It is shown on the bin card and the journal entry. |
| **Opening stock** | Tick only for the stock you held when you started. |

> [!NOTE]
> Stock going out is valued by the product's costing method: at the weighted average cost for most products, or from
> the oldest stock first for a product costed FIFO. You cannot take out more than the warehouse holds.

## Count stock

A count compares what is on the shelves with what the books say and adjusts every difference in one go.

1. Go to **Inventory › Stock count**.
2. If you have several warehouses, choose the one you counted at the top. If it has bins, you can also choose one bin,
   or **Whole warehouse**.
3. The count sheet lists every active stock product with **In the books**. In **Counted**, type what you found.
   Leave a line empty to leave that product as it is.
4. For a product tracked by batch or serial number, fill in **Batch or serial numbers** where the count differs from
   the books (see [Batches and serial numbers in a count](#batches-and-serial-numbers-in-a-count)).
5. Check **Counted on**.
6. Add a **Note**, such as *Month-end count*.
7. Click **Record the count**.

Evenbooks tells you either *everything agrees with the books*, or how many products it adjusted and the net value
posted.

![The Count stock sheet for Bole roastery with what the books say for each product](shot:inventory-stock-count)

> [!IMPORTANT]
> A count is of the stock as it stands. You can date it today, or an earlier day only if nothing moved in that
> warehouse since. If anything did, Evenbooks asks you to count it as it stands today.

### How differences are valued

- **Short** (counted less than the books): the missing stock leaves at its cost, as any stock going out.
- **Over** (counted more than the books): the extra comes in at the product's average cost in that warehouse, or at
  its purchase price when none is on hand.

> [!WARNING]
> A count posts to your books as soon as you record it, and stock moves are never deleted. If you typed a wrong
> figure, correct it with another count or an adjustment.

### Batches and serial numbers in a count

The **Batch or serial numbers** column appears when the sheet has a product tracked by batch or serial number.

- **Counted more than the books**: say where the extra is. For a batch product, type the **Batch**, and its expiry
  date beside it if the batch is new. For a serial-number product, type the serial number of each extra unit,
  separated by commas: three extra units need three numbers. Without them, Evenbooks refuses the count and asks for
  them.
- **Counted less than the books**: name the batch, or the serial numbers, that are missing. Leave it empty to take
  the batches that expire first, or the oldest serial numbers.

## What happens in your books

| What you record | Debit | Credit |
| --- | --- | --- |
| Opening stock | **Inventory** | **Opening balance equity** |
| Adjustment, stock in | **Inventory** | **Inventory adjustments** |
| Adjustment, stock out | **Inventory adjustments** | **Inventory** |
| Count, net surplus | **Inventory** | **Inventory adjustments** |
| Count, net shortage | **Inventory adjustments** | **Inventory** |

A count posts one entry for the net of all its differences. Each adjustment and count is in the audit log with who
recorded it, and each move appears on the product's bin card as *Opening* or *Adjustment*.

## Related

- [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand)
- [Bins, batches and expiry](guide:inventory/bins-batches-and-expiry)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
- [Opening balances](guide:moving-your-books/opening-balances)
