---
title: Goods received
summary: Record what arrived against a purchase order, so stock goes up the day it comes in, before the supplier's bill.
---

A **goods received note** records what a supplier delivered against an issued purchase order: which products, how
many, on which day. The goods go into stock at once, at the order's price, even if the supplier's invoice comes weeks
later. When the bill does come, it is matched against what arrived.

Use goods received notes for **stock products** you buy on a purchase order. Services and costs (transport, repairs)
are simply billed.

## Before you start

- The products must be stock products. See [Products and services](guide:inventory/products-and-services).
- The purchase order must be **Issued**. Its **Goods arrive in** names the warehouse: the one you chose, or your main
  warehouse when you chose none. You can choose another in **Goods arrived in** when you record the note. See
  [Requisitions and purchase orders](guide:purchases/requisitions-and-purchase-orders).

## Record goods that arrived

1. Go to **Purchases › Purchase orders** and open the order.
2. Click **Receive goods** (in the bar at the top, or under **More**). In the pop-up, set **Arrived on**. It can be any day from the order's date to today.
3. In **Their delivery note**, type the number on the supplier's delivery note, for example APP-DN-3310.
4. For each line, check the quantity. It starts with everything still to come. Type what actually arrived, or **0**
   for a line that did not come.
5. For a product tracked by batch, type the **Batch** and its expiry date beside the quantity.
6. Add a **Note** if something was damaged or short.
7. Click **Record the goods received**. The goods received note opens with its number.

The purchase order now shows the quantity under **Received**, and the note is listed in its **Linked** tab.
Record as many notes as there are deliveries.

> [!TIP]
> Count what came off the truck before you record it. The note should say what you actually received, not what the
> delivery note claims, so that stock on hand is right.

## The goods received list

Go to **Purchases › Goods received** to see every note, newest first: its **Date**, **No.**, **Supplier**,
**Purchase order**, **Supplier delivery note no.**, **Warehouse**, **Status** (**Received** or **Void**) and **Amount**
at the order's cost.

![The goods received list](shot:purchases-goods-received-list)

Click a note's number to open it. It shows the supplier, the order it belongs to, their delivery note, when the goods
**Arrived** and which warehouse they went **Into**, and each line with its **Value at the order's cost**. Click
**See its journal entry** to see exactly what it posted. Its history is in the **Activity** tab beside it, and
**More** has **Print** and **Void**.

![A goods received note with its lines at the order's cost](shot:purchases-goods-received-detail)

## Received, not billed

On **Purchases › Goods received**, click **Received, not billed**. Every order line that arrived but is not yet billed
is listed: the **Purchase order**, **Supplier**, **Line**, when it **Last arrived**, how much was **Received**,
**Billed** and is **Waiting for a bill**, and its **Value**.

The total at the foot, **Goods received not invoiced**, is the balance of that account in your books. Use this list
at month end to chase suppliers for invoices you have not received.

![Goods received and still waiting for the supplier's bill](shot:purchases-received-not-billed)

## Bill the goods

When the supplier's invoice arrives, open the purchase order and click **Make the bill**. A line that
was received shows how much is "received, not billed"; type the quantity on their invoice and click **Make the bill**.
Check the draft against the invoice and approve it. See [Bills](guide:purchases/bills).

The bill shows a **Against purchase order** section: what was ordered, what arrived on goods received notes, what was
billed before and what this bill charges, at the order's price and the bill's price. A difference is a warning, not a
block. Billing more than was received or ordered is refused.

## What happens in your books

Recording a goods received note posts one entry, at the order's cost in your company's currency (at the order's
exchange rate for a foreign-currency order):

| Account | Debit | Credit |
| --- | --- | --- |
| Inventory | Value received | |
| Goods received not invoiced | | Value received |

When the bill for those goods is approved, it takes the received value off **Goods received not invoiced** instead of
adding the goods to stock again. If the bill's price differs from the order's, the difference goes onto the goods still
on hand, and the part for goods already sold goes to **Cost of goods sold**.

The order's cost does not include VAT your company can reclaim. If your company is not registered for VAT on the
order's date, the VAT is part of the cost.

## Void a note recorded by mistake

1. Open the goods received note.
2. Click **More**, then **Void**.
3. In the pop-up, type a **Reason** if you like, and click **Void the note**.

Voiding takes the goods out of stock again and reverses the entry. If the stock's value has changed since, the
difference is booked as an inventory adjustment. The note is kept, marked **Void**.

> [!WARNING]
> A note whose goods are already billed cannot be voided. Void the bill first, then the note.

A note dated in a closed period can be voided by an owner or admin. A pop-up asks you to confirm first, and the
reversal is dated the first open day, so the closed period's figures stay as reported.

## Who can do this

Owners, admins, accountants, bookkeepers and purchasing staff record and void goods received notes. Anyone who can
see bills can see the list.

## Related

- [Requisitions and purchase orders](guide:purchases/requisitions-and-purchase-orders)
- [Bills](guide:purchases/bills)
- [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand)
- [Bins, batches and expiry](guide:inventory/bins-batches-and-expiry)
