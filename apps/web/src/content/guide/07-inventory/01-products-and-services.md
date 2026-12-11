---
title: Products and services
summary: Add what you sell and buy, choose how stock is counted and costed, and read on hand, reserved and on order at a glance.
---

Every product and service you sell or buy lives in **Inventory › Products and services**. Choosing one on an invoice,
bill or order fills in its description, price and account for you, and a stock product also keeps its quantity and
value up to date as documents post.

## Before you start

- To count stock you need at least one warehouse: see [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand#add-a-warehouse).
- To suggest purchase orders to a supplier, [add the supplier](guide:purchases/suppliers) first.
- Adding and changing products needs a role that may change items: owner, admin, accountant, bookkeeper or purchasing.
  Every role that works with goods can see them.

## The four types

| Type | Use it for | Counted? |
| --- | --- | --- |
| **Stock product** | Goods you keep and count: roasted coffee, green coffee, printed bags. | Yes. It has a quantity and value in each warehouse, and a bin card. |
| **Non-stock product** | Goods you buy or sell but do not count: office supplies, items ordered in for one customer. | No. |
| **Service** | Work you sell or buy: catering, consulting, delivery. | No. |
| **Bundle** | Several products and services sold as one, such as a gift box. | Its stock parts are counted, not the bundle itself. See [Units and assemblies](guide:inventory/units-and-assemblies#bundles). |

In the demo company, **Roasted coffee, Yirgacheffe 1 kg**, **Green coffee, Sidama grade 2** and **Coffee bags, 1 kg,
printed** are stock products, and **Coffee ceremony catering (per event)** is a service.

## The products list

Go to **Inventory › Products and services**. Each row shows:

| Column | What it means |
| --- | --- |
| **Name** and **SKU** | The product and its code. Archived products show *archived* next to the name. |
| **Type** | Stock, Non-stock, Service or Bundle. |
| **Sale price** | The price suggested on invoices. |
| **On hand** | The quantity in all warehouses together. It is highlighted when it has fallen to the reorder level. |
| **Reserved** | What open sales orders are holding for customers. |
| **Available** | On hand less reserved. Shown in red when orders hold more than you have. |
| **On order** | What is on purchase orders and not yet received. |
| **Value** | What the stock on hand cost, in your company's currency. |

To find a product, type part of its name, or its exact SKU or barcode, in **Search by name or SKU** and click
**Search**. Tick **Include archived** to see products you no longer use.

![The Products and services list with the demo company's coffee, bags and catering service](shot:inventory-products-list)

> [!TIP]
> **Back-orders**, at the top of the list, opens what customers have ordered and you have not yet delivered. See
> [Sales orders and delivery notes](guide:sales/sales-orders-and-delivery-notes).

## Add a product or service

1. Go to **Inventory › Products and services** and click **+ New product or service**.
2. Type the **Name** as it should appear on documents.
3. Fill in the other fields (see the table below). Only **Name** and **Type** are required.
4. For a stock product you already have some of, fill in **On hand now**: the **Quantity on hand**, the **Cost of
   one**, the **Warehouse** it is in and the date it is **As of**. Leave the quantity empty if you have none yet.
5. Click **Add product or service**.

The product's page opens. What you typed under **On hand now** is already in stock, and its value is in the ledger as
opening stock (**Inventory** up, against **Opening balance equity**). If you left it empty the product starts at zero:
its stock goes up when you record a bill or a goods received note, or on the **Stock** tab (see
[Record opening stock](guide:inventory/stock-adjustments-and-counts#record-opening-stock)).

> [!NOTE]
> **On hand now** shows only for a role that may adjust stock: owner, admin or accountant. If the **Cost of one** is
> empty, the **Purchase price** is used.

You can also add a stock product from a quote, order, invoice or cash sale, with **+ Add new** in the product list. It
asks for the same quantity and cost, so the goods can be sold and delivered straight away.

![The New product or service form](shot:inventory-product-new)

| Field | What to enter |
| --- | --- |
| **Name** | What you call it, such as *Roasted coffee, Yirgacheffe 1 kg*. |
| **SKU or code** | Your own short code, such as *RC-YRG-1K*. It must be unique in the company. |
| **Barcode** | The barcode printed on it (4 to 64 characters). A barcode belongs to one product or unit only. |
| **Type** | Stock product, Non-stock product, Service or Bundle. |
| **Unit** | What you count it in: *each*, *kg*, *bag*, *carton*. Stock is always counted in this unit. |
| **Sale price** | The price suggested when you sell it. You can still type another price on each document. |
| **Income account** | Where its sales go on invoices and cash sales. Leave **None** to choose on each document. |
| **Purchase price** | What you usually pay. Used for suggested purchase orders and to value a count surplus when none is on hand. |
| **Expense account** | Where its cost goes on bills and expenses. Leave **None** to choose on each document. |
| **Reorder when on hand falls to** | The reorder level. At or below it, the product appears under **Running low**. |
| **Order back up to** | The maximum level. A suggested order brings the stock back up to this. It cannot be below the reorder level. |
| **Preferred supplier** | Who a suggested purchase order goes to. |
| **Costing (stock products)** | **Weighted average** (the default) or **FIFO (first in, first out)**. |
| **Batches or serial numbers (stock products)** | **Not tracked**, **By batch, with expiry**, or **By serial number**. |

## Choose a costing method

Evenbooks values stock perpetually: every move in and out has a value, and the total always equals the Inventory
account.

- **Weighted average**: each sale or issue leaves at the average cost of what is on hand in that warehouse. Simple and
  steady; right for most businesses.
- **FIFO**: each move out takes the oldest stock first, at its own cost, so what is left is valued at the most recent
  prices. Useful when prices change a lot or goods must leave in the order they arrived.

> [!IMPORTANT]
> Costing, tracking and type are fixed once a product has its first stock move. To change them later, add a new
> product, use it from then on, and [archive](#archive-a-product) the old one.

## Change a product

1. Open the product from the list.
2. On the **Details** tab, change what you need.
3. Click **Save**.

Prices and accounts you change apply to new documents; documents already saved keep what they had. Every change is
kept in the [audit log](guide:settings/audit-log).

## Archive a product

When you stop selling or buying a product, archive it.

1. Open the product.
2. Click **Archive** at the top of its page.

An archived product shows **Archived** beside its name. It leaves the products list and is no longer offered on new
invoices, bills, orders, adjustments or moves. Documents that already use it keep it, and its history stays complete.
To see it again, tick **Include archived** on the products list. To bring it back, open it and click **Restore**.

> [!NOTE]
> Products are never deleted, so the history of every document stays complete. A product that still has stock on
> hand, in any warehouse or batch, cannot be archived: sell, move or adjust it to zero first. Evenbooks says how much
> is left and what it is worth. Restoring is always possible.

## The tabs on a product's page

A product's page shows only the tabs that apply to it:

- **Details**: the form above.
- **Stock** (stock products): what is on hand in each warehouse, the bins it is kept in, its location notes,
  **Adjust stock**, and its batches or serial numbers. See
  [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts) and
  [Bins, batches and expiry](guide:inventory/bins-batches-and-expiry).
- **Parts** (bundles) and **Assembly** (stock products not tracked by batch): see
  [Units and assemblies](guide:inventory/units-and-assemblies).
- **Variants**: sizes, colours or other options, each a product of its own. See
  [Units and assemblies](guide:inventory/units-and-assemblies#variants).
- **Units** (everything except services): cartons, sacks and other units you buy or sell it in.

![A stock product's Details tab](shot:inventory-product-detail)

## What happens in your books

Adding a product posts nothing. The documents that use it do:

- A **bill** or **goods received note** for a stock product debits **Inventory** and brings the stock in at its cost.
- An **invoice** or **cash sale** credits the product's income account and, for a stock product, also debits **Cost of
  goods sold** and credits **Inventory** with the cost of what left.
- Non-stock products and services post only to the income or expense account on the line.

## Related

- [Price lists](guide:inventory/price-lists)
- [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand)
- [Create and send an invoice](guide:sales/invoices)
- [Bills](guide:purchases/bills)
