---
title: Requisitions and purchase orders
summary: Ask for something to be bought, get it approved, order it from a supplier and follow what is still to come.
---

A **requisition** is a request from someone on your team: "we need takeaway cups for the Hawassa shop". Someone who
approves bills decides on it, and an approved request becomes a **purchase order**: the order you send to the
supplier, with quantities and prices. Neither of them posts anything to your books. The books change only when the
goods arrive on a [goods received note](guide:purchases/goods-received) or when the supplier's
[bill](guide:purchases/bills) is approved.

You do not have to use requisitions. Many businesses start straight from a purchase order, or straight from a bill.

## Ask for something to be bought

Anyone who works in the company can make a request, whatever their role (viewers cannot).

1. Go to **Purchases › Requisitions** and click **+ New request**.
2. In **What it is for**, say why it is needed, for example "Takeaway cups for the Hawassa shop".
3. In **Needed by**, pick the date you need it, if there is one.
4. On each line, fill in **What**, **How many** and, if you know it, **About, each (optional)**: the price you expect.
   Click **+ Another line** for more lines (up to 30). Lines with no description are left out.
5. Click **Submit request**. The request opens with the status **Waiting for a decision**.

![The list of purchase requisitions](shot:purchases-requisitions-list)

On the list you see your own requests. Someone who approves or orders sees everyone's. Each request shows its **Date**,
**Requested by**, **Description**, **Needed by** and **Status**.

| Status | What it means |
| --- | --- |
| **Waiting for a decision** | Sent; nobody has approved or rejected it yet. |
| **Approved, to order** | Approved; someone who enters bills can now turn it into a purchase order. |
| **Ordered** | A purchase order was made from it. The request links to the order. |
| **Rejected** | Turned down, with the reason given. |
| **Withdrawn** | The person who asked took it back. |

While a request is waiting, the person who made it can click **Withdraw the request**.

## Approve or reject a request

1. Open the request from **Purchases › Requisitions**.
2. In the **Decide** panel, type a **Note (needed to reject)** if you have something to say. A note is required to
   reject.
3. Click **Approve** or **Reject**.

> [!NOTE]
> You never decide on your own request: it waits for someone else who approves bills. If you made it, the page says
> "Waiting for someone who approves bills."

## Turn an approved request into a purchase order

1. Open the approved request.
2. In the **Order it** panel, choose the **Supplier**.
3. In **Bought as**, choose the account the purchase goes to, for example 6800 Office supplies.
4. Check **Price each** for every line. Empty, it takes the estimate from the request.
5. Click **Make the purchase order**. A draft purchase order opens, for you to check and send. Nothing posts.

![A purchase requisition with what was asked for and what can be done with it next](shot:purchases-requisition-detail)

## Create a purchase order

![The purchase order list with each order's supplier, amount and status](shot:purchases-purchase-orders-list)

1. Go to **Purchases › Purchase orders** and click **+ New purchase order**.
2. Choose the **Supplier**.
3. Set the **Order date** and, if you know it, **Expected by**: when the goods should arrive.
4. Choose the **Currency**. For stock products, choose the warehouse in **Goods arrive in**.
5. Choose whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of tax**.
6. Add lines. Under **Category details**, choose an account and type an amount, for services and costs. Under
   **Item details**, choose a product, the **Qty** and the **Rate**, for goods you keep in stock.
7. Pick the **Tax** on each line, for example VAT 15%.
8. Add **Notes for the supplier (optional)**.
9. Click **Save draft** to keep working on it, or **Save and issue** to number it and mark it as sent to the supplier.

An order is numbered when it is issued. It can become as many bills as it takes: the supplier may deliver and invoice
in several parts.

## The purchase order's life

| Status | What it means | What you can do |
| --- | --- | --- |
| **Draft** | Saved, not sent. | **Edit draft**, **Issue to the supplier**, **Cancel the order**. |
| **Issued** | Sent to the supplier; goods and bills are expected. | Record goods arrived, make bills, **Revise**, close or cancel. |
| **Billed** | Everything ordered is billed, or the order was closed. | Look only. |
| **Cancelled** | Will not be bought. | Look only. |

Open an issued order to see, line by line, the **Qty** ordered, what was **Received**, what was **Billed** and what is
**To come**. The panels on the right change with what is possible now:

- **Goods arrived?** Record a goods received note. See [Goods received](guide:purchases/goods-received).
- **The supplier's invoice came in?** Type the quantity each line of their invoice covers (0 for a line it does not
  cover) and click **Make the bill**. A draft bill opens, dated today with the order's prices, to check against their
  invoice and approve as usual. What is not billed stays on order.
- **Nothing more coming?** Click **Close the order**, with a reason if you like. What is left is no longer on order.
  This is possible once something is billed and nothing received is left unbilled.
- **Cancel the order**: only while nothing has been billed or received on it.

![A purchase order and what can be done with it next](shot:purchases-purchase-order-detail)

> [!TIP]
> To change an issued order (a new price, one more line), click **Revise**. The supplier already has the order, so
> saving keeps the earlier version with what changed, and the number stays. You can revise until goods are received or
> a bill is made from it.

## See what is still to come

On **Purchases › Purchase orders**, click **Still to come**. Every issued order's open lines are listed, the earliest
expected first, with what was ordered, billed and is still to come, and how many of each product you have **On hand**.
Use it to chase late deliveries.

## What happens in your books

Nothing posts when you make, approve or order a requisition, or when you save, issue, revise, close or cancel a
purchase order. The order's goods post when they arrive on a goods received note, and its costs post when the bills
made from it are approved.

## Who can do this

| Action | Who |
| --- | --- |
| Make a requisition | Every role except Viewer. |
| Approve or reject a requisition | Owner, Admin, Accountant, Approver (never their own). |
| Turn a requisition into an order; create, issue, bill, close or cancel an order | Owner, Admin, Accountant, Bookkeeper, Purchasing. |
| Record goods received | Owner, Admin, Accountant, Bookkeeper, Purchasing. |

## Related

- [Goods received](guide:purchases/goods-received)
- [Bills](guide:purchases/bills)
- [Products and services](guide:inventory/products-and-services)
- [Suppliers](guide:purchases/suppliers)
