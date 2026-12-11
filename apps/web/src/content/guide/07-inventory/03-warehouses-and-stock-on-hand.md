---
title: Warehouses and stock on hand
summary: Add the places you keep stock, see what is in each and what it is worth, move stock between them and reorder what runs low.
---

A warehouse is any place you keep stock: a store room, a shop, a van. Evenbooks keeps the quantity and value of every
stock product in every warehouse, and **Inventory › Stock on hand** shows them all, with their total value. That total
is always the balance of your Inventory account.

Every company starts with one, **Main warehouse**, so there is always somewhere for stock to go. Rename it, or add
your own. The demo company keeps its stock in two warehouses, **Bole roastery** and **Hawassa shop**.

## Before you start

- Add your [stock products](guide:inventory/products-and-services) first.
- Adding, renaming and archiving warehouses needs a role that may change items (owner, admin, accountant, bookkeeper
  or purchasing). Moving
  stock between warehouses needs owner, admin, accountant, bookkeeper or purchasing. Issuing materials to a project
  needs a role that may adjust stock: owner, admin or accountant.

## Add a warehouse

1. Go to **Inventory › Stock on hand** and open the **Warehouses** tab.
2. In **New warehouse, shop or van**, type its name, such as *Merkato store*.
3. Click **Add**.

Each warehouse's name is unique in the company. The new warehouse is then offered on bills, invoices, orders, counts
and adjustments.

## The main warehouse

One warehouse is marked **Main**. It is the one chosen first in **Goods leave from** and **Goods arrive in** on quotes,
orders, invoices and bills, and the one a document with stock products takes when you choose none. So a quote or an
order with stock products always names a warehouse, and its delivery note or goods received note always has somewhere
to take the goods from or put them.

To make another warehouse the main one, click **Change** under it, then **Make main**. The main warehouse cannot be
archived: make another the main one first.

![The Warehouses tab with Bole roastery and Hawassa shop](shot:inventory-warehouses)

## See what is on hand while you sell

When you choose a stock product on a quote, order, invoice or cash sale, the line shows how many are **on hand in** the
warehouse chosen, how many are in your other warehouses, and how many are already **reserved on sales orders**. Type more
than there are and it says **Not enough**. A quote or an order is still saved, as goods are often sold before they arrive;
an invoice, cash sale or delivery note is refused until the stock is there.

## Rename or archive a warehouse

1. Go to **Inventory › Stock on hand** and open the **Warehouses** tab.
2. Under the warehouse, click **Change**.
3. To rename it, type the new name and click **Rename**. Its history and bin cards follow it.
4. To stop using it, click **Archive**.

An archived warehouse shows *archived* beside its name. It is no longer offered on new documents, counts, adjustments
or moves into it. To use it again, click **Change** and **Restore**.

The main warehouse, and the only warehouse still in use, cannot be archived.

A warehouse that still holds stock cannot be archived: move its stock to another warehouse first (see
[Move stock between warehouses](#move-stock-between-warehouses)), or sell or adjust it to zero. Evenbooks says how many
products are left and what they are worth. Restoring is always possible. If a warehouse archived earlier still holds
stock, **Move stock** offers it under **From**, marked *(archived)*, so you can empty it.

> [!NOTE]
> Warehouses are never deleted, so their bin cards and history stay complete.

## Read stock on hand

Go to **Inventory › Stock on hand**. The **Stock on hand** tab lists one row per product and warehouse that holds it:

| Column | What it means |
| --- | --- |
| **Product** | Click it to open the product. |
| **Warehouse** | Where the stock is. |
| **On hand** | The quantity, in the product's unit. |
| **Average cost** | The value divided by the quantity. |
| **Value** | What the stock cost, in your company's currency. |
| **Bin card** | Every move in and out of this product in this warehouse. See [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports). |

The **Total** at the bottom is the value of all stock. Click **Valuation** at the top for the Inventory valuation
report at any date, set beside the Inventory account.

![The Stock on hand page with each product's quantity and value in each warehouse](shot:inventory-stock-on-hand)

> [!IMPORTANT]
> Stock cannot go below zero. If you try to sell, move or issue more than a warehouse holds, Evenbooks refuses and says
> how much is on hand. Receive the goods first (on a bill or goods received note), or record the stock you found with
> an [adjustment](guide:inventory/stock-adjustments-and-counts).

## Reorder what is running low

When a product has a reorder level, Evenbooks watches it. A **Running low** card appears above the stock list for every
product whose position has fallen to its reorder level. The position is what is on hand, plus what is on order from
suppliers, less what open sales orders hold.

The card shows, for each product, **On hand**, **On order**, **Held**, **Reorder at** (with the maximum level after
the arrow), its **Supplier**, and a suggested **Order** quantity that brings it back up to the maximum.

1. Tick the products to order. A product without a preferred supplier cannot be ticked: click **Set a supplier** to
   give it one.
2. Change the **Order** quantity if you want more or less.
3. In **Arriving in**, choose the warehouse the goods will come to.
4. Click **Make the purchase orders**.

Evenbooks makes one draft purchase order for each supplier, at each product's purchase price, and opens it (or the
list, when there are several). Check them and issue them as usual. See
[Requisitions and purchase orders](guide:purchases/requisitions-and-purchase-orders).

## Move stock between warehouses

The **Move stock** tab appears once you have two warehouses and some stock.

1. Go to **Inventory › Stock on hand** and open **Move stock**.
2. Choose the **Product**.
3. Choose where it comes **From** and where it goes **To**. They must be different.
4. Type the **Quantity** in the product's unit.
5. Check the **Date**. It cannot be in the future.
6. For a product tracked by batch, type the **Batch** to move, or leave it empty to move the batches that expire
   first. For a product tracked by serial number, type the **Serial numbers** of the units, separated by commas, or
   leave it empty to move the oldest.
7. Add a **Reference** if you like, such as a delivery note number. Left empty, the bin cards say *Transfer to* and
   *Transfer from* the other warehouse.
8. Click **Move stock**.

Evenbooks says the cost of what moved. The move appears on both warehouses' bin cards as *Transfer out* and
*Transfer in*. A batch keeps its number and expiry in the warehouse it moves to.

![The Move stock tab with a product, the two warehouses and a quantity](shot:inventory-move-stock)

## Issue materials to a project

If you use [projects](guide:projects/projects), the **Issue to a project** tab sends stock from a warehouse to a job:
coffee for a catering event, materials for a building site.

1. Open **Issue to a project**.
2. Choose the **Product**, the warehouse it comes **From**, and the **Project**.
3. In **Cost account**, choose the expense account to charge, such as cost of goods sold or a materials account.
4. Type the **Quantity** and check the **Date**.
5. Click **Issue to project**.

The tab appears only when you have stock, an active warehouse and an active project.

## What happens in your books

- **Adding, renaming or archiving a warehouse** posts nothing.
- **Moving stock** posts nothing. It leaves the first warehouse at its cost and arrives in the second at exactly that
  value, and Inventory is one account for every warehouse.
- **Issuing to a project** debits the cost account you chose, tagged with the project, and credits **Inventory**, at
  the warehouse's cost. The project's profit counts it.
- **Making purchase orders** posts nothing. Stock and value come in when the goods are received or the bill is posted.

## Related

- [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts)
- [Bins, batches and expiry](guide:inventory/bins-batches-and-expiry)
- [Goods received](guide:purchases/goods-received)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
