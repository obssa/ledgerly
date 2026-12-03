---
title: Bins, batches and expiry
summary: Say where in a warehouse each product is kept, count one bin at a time, and track batches, expiry dates and serial numbers.
---

Bins tell your team where to look inside a warehouse. Batches and serial numbers tell you exactly which goods you hold:
which delivery of coffee, which phone. Neither changes how much is on hand or what it is worth. They add detail to it.

## Before you start

- Bins need at least one warehouse. See [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand#add-a-warehouse).
- Batch and serial tracking is chosen on the product **before its first stock move** and cannot change after. See
  [Products and services](guide:inventory/products-and-services#choose-a-costing-method).
- Adding and changing bins needs a role that may change items: owner, admin, accountant, bookkeeper or purchasing.

## Bins

A bin is a place inside a warehouse: a shelf, a rack, the cold room. Each stock product can be kept in one bin per
warehouse. You can then count stock one bin at a time, walking the shelves in order.

### Add a bin

1. Go to **Inventory › Bins**.
2. In the form at the top, choose the **Warehouse**.
3. Type a short **Code**, such as *A-01*. Codes are unique within a warehouse.
4. Add a **Description** if it helps, such as *Top shelf, first aisle*.
5. Click **Add bin**.

The bin appears under its warehouse, with *Nothing kept here.* until you give it products.

![The Bins page with the new bin form and each warehouse's bins](shot:inventory-bins)

### Say which products are kept in a bin

1. On **Inventory › Bins**, find the bin and click **Change**.
2. Under **Kept in …**, tick the products kept there.
3. Click **Save products**.

A product ticked here leaves any other bin it had in the same warehouse. To rename a bin, change its code or
description under **Change** and click **Save**.

### Archive a bin

Under **Change**, click **Archive**. A bin can be archived only when nothing is kept in it: untick its products first.
**Bring back** makes it usable again.

### Count by bin

Click **Count by bin** next to a warehouse's name, or go to **Inventory › Stock count** and choose a bin at the top.
The sheet then lists only what is kept in that bin. Counting the **Whole warehouse** shows each product's bin, sorted by
bin. See [Count stock](guide:inventory/stock-adjustments-and-counts#count-stock).

> [!NOTE]
> A product's **Stock** tab also has **Bin locations**: a short free-text note of where it is kept in each warehouse
> (such as *Aisle 3 / B2*), shown beside its quantity. Choose the **Warehouse**, type the **Bin** and click **Set**;
> leave it empty to clear it. This note is separate from the bins on the Bins page, which are the ones a count uses.

## Batches and expiry

Track a product by batch when you need to know which delivery you hold and when it expires: food, medicine,
chemicals. On the product, set **Batches or serial numbers (stock products)** to **By batch, with expiry**.

### Stock coming in

Every move in names its batch:

- On a **bill**, a product tracked by batch shows **Batch** and **Expires on** under its line. See
  [Bills](guide:purchases/bills).
- On a **goods received note**, each line has a batch and an expiry. See [Goods received](guide:purchases/goods-received).
- On an **adjustment** or opening stock, fill in **Batch** and **Expires on (coming in)**. See
  [Adjust stock](guide:inventory/stock-adjustments-and-counts#adjust-stock).

A batch number seen for the first time creates the batch. The same number again adds to it, and its expiry must agree
with the one already recorded. Batch numbers are matched whatever their capitals.

### Stock going out

Invoices, cash sales, deliveries and transfers take the batch that **expires first**, then the next, as many as
needed. Batches without an expiry go last. On an adjustment you can name the batch to take out instead; leave
**Batch** empty to take the first to expire.

### See what expires soon

1. Go to **Inventory › Batches and expiry**.
2. Choose **All on hand**, or **Expiring within 30 days**, **90 days** or **365 days**.

Each row shows the **Product**, **Batch**, **Expires**, **Warehouse** and **On hand**, the first to expire first.
Batches already past their date are marked **Expired**; they stay in stock until you sell, return or write them off.

![The Batches and expiry page with its expiry filters](shot:inventory-batches)

> [!TIP]
> Write off expired stock with an [adjustment](guide:inventory/stock-adjustments-and-counts#adjust-stock): a negative
> quantity, the batch number, and a reason such as *Expired*.

## Serial numbers

Track by serial number for goods you sell one by one and may need to trace: phones, machines, anything with a
warranty. Set **Batches or serial numbers (stock products)** to **By serial number**.

- A serialised product moves in **whole units**.
- **Coming in**, give one serial number per unit, separated by commas. A number already in stock is refused.
- **Going out**, list the serial numbers that leave, or leave them empty to take the oldest in stock.
- The product's **Stock** tab lists the **Serial numbers in stock**. They also appear on **Batches and expiry**.

## What happens in your books

Nothing posts for bins, batches or serial numbers themselves. The stock moves that name them post as usual: a bill
debits **Inventory**, a sale credits it at cost, an adjustment posts against **Inventory adjustments**.

## Related

- [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts)
- [Goods received](guide:purchases/goods-received)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
