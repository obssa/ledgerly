---
title: Sales orders and delivery notes
summary: Record what a customer ordered, deliver it in one go or in parts with delivery notes, and invoice what went out.
---

A sales order records what a customer has agreed to buy before you deliver it. It posts nothing. A delivery note records
the goods that actually left your warehouse, and takes them out of stock at their cost. You then invoice what was
delivered, and whatever is left stays on the order as a back-order. Use orders when goods leave in several loads, or
when you need to know what you still owe customers.

## Before you start

- [Add the customer](guide:sales/customers).
- Delivery notes move stock, so the goods must be stock products: see
  [Products and services](guide:inventory/products-and-services) and
  [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand).

## The life of a sales order

| Status | What it means |
| --- | --- |
| **Draft** | Saved, not yet agreed. You can change anything. |
| **Confirmed** | Agreed with the customer. Its quantities are reserved in stock. You deliver and invoice against it. |
| **Invoiced** | Everything on it is invoiced, or it was closed after part of it was invoiced. |
| **Cancelled** | Withdrawn before anything was delivered or invoiced. |

## Create a sales order

1. Go to **Sales › Sales orders** and click **+ New sales order**. You can also make one from an accepted quote with
   **Make a sales order** (see [Quotes](guide:sales/quotes)).
2. In **Customer**, choose the customer.
3. Check the **Order no.** and **Order date**, and enter **Deliver by** if a date was agreed. The order takes its
   number when you first save it, even as a draft.
4. Add the lines: a **Product/service**, **Qty**, **Unit price** and **Tax** on each (for a customer exempt from VAT,
   new lines start on **VAT exempt**). When a line is a stock product, choose the warehouse in **Goods leave from**.
5. Click **Save draft**, or **Save and confirm** if the customer has agreed.

The form is the same as the invoice form; see [the invoice form fields](guide:sales/invoices#the-invoice-form). The card
**An order posts nothing** reminds you that nothing reaches the books yet.

![The sales order list with each order's delivery date, amount and status](shot:sales-orders-list)

## Confirm the order

Open a draft order and click **Confirm the order**. From now on its quantities count as reserved on the
**Back-orders** page, and you can deliver and invoice against it. You can email a confirmed order to the customer from
**Email to the customer**: type a **Message** if you like, then click **Send**.

A confirmed order can still be revised while nothing has been delivered or invoiced: click **Revise**. Saving keeps the
earlier version with what changed, and the number stays.

## Record a delivery note

When goods leave for the customer, record them on a delivery note from the order.

1. Open the confirmed order. The panel **Goods leaving?** lists each stock line with what is still to deliver.
2. Set **Delivered on** (today or earlier) and, if you have one, the **Waybill or their order** number.
3. Check **Goods leave from**. It starts on the order's warehouse; choose another if the goods leave from elsewhere.
4. For each line, type the quantity that leaves now. Type `0` for a line that does not go now. Under each line Evenbooks
   shows what is on hand in that warehouse, and warns when you type more.
5. Add a **Note** if needed.
6. Click **Record the delivery note**. The delivery note opens.

You can quote for, and confirm an order for, more than you have: the page says **Not enough in** the warehouse, with
each product's shortage, and the order waits for the goods. The goods themselves cannot leave until they are in stock.

An order always has a warehouse for its stock products: the one you chose in **Goods leave from**, or your main
warehouse when you chose none. See [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand).

![A confirmed sales order with what was delivered and what is left on each line, and the delivery and invoice panels](shot:sales-order-detail)

Only stock products go on a delivery note; services are simply invoiced. In the demo company, the latest order for
Ethio Retail Supermarkets is for 60 bags of roasted coffee; 20 left the Bole roastery on waybill WB-0412, so 40 are
left.

> [!WARNING]
> Recording a delivery note changes your books at once: the goods leave stock at their cost and the cost of goods sold
> is recorded that day. If you recorded it by mistake, void it (see below) rather than enter a second note.

### Look at a delivery note

Go to **Sales › Delivery notes** to see every note with its **Date**, **No.**, **Customer**, **Sales order**,
**Waybill no.**, **Warehouse** and **Status** (**Delivered** or **Void**). Click a number to open it. The note shows the
order lines and quantities that left, and the line **Out of stock at their cost, as cost of goods sold** with the
amount. Click **See its journal entry** to see what it posted.

![The delivery note list with each note's customer, sales order, waybill number and warehouse](shot:sales-delivery-notes-list)

![A delivery note with the products and quantities that left and their cost](shot:sales-delivery-note-detail)

### Void a delivery note

1. Open the delivery note.
2. Under **Recorded by mistake?**, type a **Reason**.
3. Click **Void the note**.

The goods come back into stock at the cost they left with, and the entry is reversed. A note whose goods are already
invoiced cannot be voided: void or credit the invoice first.

## Invoice the order

1. Open the confirmed order. The panel **Delivered?** lists each line with what is left to invoice. A line that left on
   a delivery note starts at what was delivered and not yet invoiced.
2. Lower a quantity to invoice part of it, or type `0` for a line that does not go out now.
3. Click **Make the invoice**. A draft invoice dated today opens, with the order's prices.
4. Check it and approve it as usual. See [Create and send invoices](guide:sales/invoices).

What you did not invoice stays on the order as its back-order. Make another invoice from the order when the rest goes
out. When nothing is left, the order becomes **Invoiced**. The invoice shows **Made from sales order** with a link back.

## Back-orders and goods not yet invoiced

- **Back-orders** (the button on the sales order list) shows every confirmed order line still to deliver: **Ordered**,
  **Delivered**, **Left**, and the product's **On hand** and **Available** stock. Available is on hand less what every
  open order reserves; below zero, the orders want more than you have.

![The back-orders page with the order lines still to deliver and the stock available for them](shot:sales-back-orders)

- **Delivered, not invoiced** (the button on the delivery note list) shows goods that left on delivery notes and are not
  invoiced yet. Their cost is already in your books, so invoice them before the month closes to keep the sale in the
  same month.

![Goods delivered on delivery notes and not yet invoiced, by order line](shot:sales-delivered-not-invoiced)

## Close or cancel an order

- **Close the order** (under **Nothing more to deliver?**) when part was invoiced and the customer no longer wants the
  rest. What is left is no longer owed to the customer, nor reserved in stock. It is offered once an invoice was made
  from the order and every delivered good is invoiced.
- **Cancel the order** (under **Cancel: reason**) when nothing was delivered or invoiced. An order with an
  invoice or a delivery note is closed instead.

## What happens in your books

| Step | What it posts |
| --- | --- |
| Save or confirm a sales order | Nothing. |
| Record a delivery note | Debit Cost of goods sold, credit Inventory, at the goods' cost. |
| Void a delivery note | The reverse: the goods come back into stock. |
| Approve the invoice | Debit Accounts receivable; credit Sales (or the line's income account) and VAT payable. Goods already delivered on a note are not taken out of stock again. |

## Who can do what

- Creating, confirming, invoicing, closing and cancelling orders: Owner, Admin, Accountant, Bookkeeper and Sales.
- Recording and voiding delivery notes: Owner, Admin, Accountant, Bookkeeper and Sales (the right to deliver goods).

## Related

- [Quotes](guide:sales/quotes)
- [Create and send invoices](guide:sales/invoices)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
