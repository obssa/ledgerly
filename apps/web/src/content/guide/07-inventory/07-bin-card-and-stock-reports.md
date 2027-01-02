---
title: Bin card and stock reports
summary: Follow every move of a product in a warehouse on its bin card, and find the stock reports for value, movement and slow-moving stock.
---

The bin card is the full story of one stock product in one warehouse: every delivery, sale, return, transfer, count and
adjustment, with the quantity and value after each. When a figure on **Stock on hand** surprises you, the bin card
explains it.

## Before you start

- The bin card is for stock products. Every role that can see inventory can open it.
- A product has a bin card in each warehouse it has been in.

## Open a bin card

There are three ways in:

- From **Inventory › Stock on hand**, click **Bin card** at the end of the product's row.
- From a product's **Stock** tab, click the warehouse name under **On hand**.
- From **Inventory › Bin card**: choose the **Product** and the **Warehouse**, then click **Show bin card**.

The page is titled **Bin card · Bole roastery** (or the warehouse you chose), with the product's name above it as a
link back to the product.

![The bin card of a product in Bole roastery with its moves and running balance](shot:inventory-bin-card)

## Read a bin card

The first row, **Brought forward at …**, gives the quantity and value at the start of the period. Then each move
follows in date order:

| Column | What it shows |
| --- | --- |
| **Date** | The day of the move. |
| **What** | The kind of move (see below). |
| **Reference** | The document's reference, the adjustment's reason, or the transfer's warehouse. |
| **Customer or supplier** | Who the goods went to or came from. |
| **In** and **Out** | The quantity, in the product's unit. |
| **Unit cost** | The cost of one unit on this move. |
| **Balance** | The quantity on hand after the move. |
| **Value** | The value on hand after the move. |

The kinds of move in **What** are: *Opening*, *Received*, *Sold*, *Returned in*, *Returned out*, *Transfer in*,
*Transfer out*, *Adjustment*, *Production* (an assembly built), *Issued to a project* and *Landed cost* (freight or
duty added to stock already received).

An invoice or bill you edited after posting is one line, as it stands now. The bin card does not show the goods going
back and moving again; the version before is in the document's **History**. *Returned in* and *Returned out* appear
only for goods that really came back or went back (a credit note, a supplier credit) and for a document you voided.

Editing a bill can leave one extra line, **Cost changed by an edit**, with no quantity. It appears when the product's
average cost on the bill's date is not the cost on the bill, and shows the value the edit left on the stock. The same amount is
posted to **Inventory adjustments**, so the Inventory account still equals the stock on hand.

> [!TIP]
> The last **Value** in the period is what the product in that warehouse is worth. Add up the bin cards of every
> product and warehouse and you have the balance of the Inventory account.

## Choose the period

The bin card opens on this fiscal year to date. To see another period:

1. Click **Period** above the card and choose one in **Report period**, or type your own dates.
2. Click **Run report**.

The brought-forward row moves with the start of the period, so the balances stay right.

## Add or remove columns

1. Click **Columns** above the card.
2. Tick the columns to show. Besides those above, you can add **Document** (the invoice, bill or cash sale number, as a
   link to it), **Value moved** (the value of each move) and **Created by** (who recorded it).
3. Click **Apply**.

Your choice stays in the page's address, so you can bookmark it or send the link to a colleague.

## Stock reports

Three reports look across all your stock. Open them from **Reports**, under **Inventory and assets**, or click
**Valuation** on **Inventory › Stock on hand**:

| Report | What it answers |
| --- | --- |
| **Inventory valuation** | What stock was on hand at a date, per product and warehouse, and its value beside the Inventory account. |
| **Stock movement** | Per product, what was on hand at the start of a period, what came in, what went out, and what was left. |
| **Stock ageing** | What is on hand by days since it last sold, picking out slow-moving and dead stock. |

How to run, filter and print them is described in
[Sales, purchases and stock reports](guide:reports/sales-purchases-and-stock).

> [!NOTE]
> The bin card and the stock reports read the same stock moves that post to your ledger. The Inventory account is
> kept by those moves alone: a manual journal cannot post to it, and it is not typed in as an opening balance. To
> correct stock, use an [adjustment or a count](guide:inventory/stock-adjustments-and-counts).

## What happens in your books

Nothing. The bin card and the reports only read. Every move on them was posted when its document, count or adjustment
was recorded.

## Related

- [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand)
- [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts)
- [Sales, purchases and stock reports](guide:reports/sales-purchases-and-stock)
- [Running reports](guide:reports/running-reports)
