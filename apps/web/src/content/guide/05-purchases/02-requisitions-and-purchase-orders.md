---
title: Requisitions and purchase orders
summary: Ask for something to be bought, get it approved, order it from a supplier and follow what is still to come.
---

A **requisition** is a request from someone on your team: "we need takeaway cups for the Hawassa shop". It is written
like a purchase order, with its own number, lines, tax and totals. Someone who approves bills decides on it, and an
approved requisition becomes a **purchase order**: the order you send to the supplier, each line as it was asked for. Neither of them posts anything to your books. The books change only when the
goods arrive on a [goods received note](guide:purchases/goods-received) or when the supplier's
[bill](guide:purchases/bills) is approved.

You do not have to use requisitions. Many businesses start straight from a purchase order, or straight from a bill.

## Ask for something to be bought

Anyone who works in the company can make a requisition, whatever their role (viewers cannot).

1. Go to **Purchases › Requisitions** and click **+ New requisition**.
2. In **What it is for**, say why it is needed, for example "Takeaway cups for the Hawassa shop".
3. In **Needed by**, pick the date you need it, if there is one.
4. Choose the **Supplier** if you know one. Leave it empty otherwise: whoever orders it chooses.
5. The **Requisition no.** is the next in the sequence. If your company allows its own numbers, you can type another.
6. Choose the **Currency** and whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of tax**.
7. Add lines, as on a purchase order. Under **Category details**, choose what it is bought as (an expense, a fixed
   asset or a prepayment account) and type the amount you expect. Under **Item details**, choose a product or service,
   the **Qty** and the **Rate** you expect. Pick the **Tax** on each line, and a class, project or location if your
   company tracks them.
8. Click **Save draft** to finish it later, or **Save and close** to submit it for approval (the bar says "Saving
   submits it for approval.").

A draft is yours alone: nobody else sees it, and you can open it and click **Edit draft** as often as you like. When it
is ready, click **Submit for approval** in the bar at the top of its page. Once submitted it stays as you asked for it.

![The list of purchase requisitions](shot:purchases-requisitions-list)

On the list you see your own requisitions. Someone who approves or orders sees everyone's once they are submitted. Each
shows its **Date**, **No.**, **Requested by**, **What it is for**, **Supplier**, **Needed by**, **Total** and **Status**.

To find one, type its number, what it is for, the supplier or the name of who asked in the search box above the list
and click **Find**; part of any of them is enough. From any other page, press <kbd>Ctrl</kbd> <kbd>K</kbd> and type the
requisition's number.

Click **Print**, then **Print**, on a requisition to print it, or keep it as a PDF from the print window.

| Status | What it means |
| --- | --- |
| **Draft** | Saved, not submitted. Only the person who wrote it sees it and can change it. |
| **Waiting for a decision** | Submitted; nobody has approved or rejected it yet. |
| **Approved, to order** | Approved; someone who enters bills can now turn it into a purchase order. |
| **Ordered** | A purchase order was made from it. The request links to the order. |
| **Rejected** | Turned down, with the reason given. |
| **Withdrawn** | The person who asked took it back. |

While a requisition is a draft or waiting for a decision, the person who made it can withdraw it: click **More**, then
**Withdraw the draft** (or **Withdraw the request**), and confirm in the pop-up.

## Approve or reject a request

1. Open the request from **Purchases › Requisitions**.
2. To approve it, click **Approve** in the bar at the top.
3. To reject it, click **More**, then **Reject**. In the pop-up, type the **Reason** (the person who asked sees it) and
   click **Reject**.

> [!NOTE]
> You never decide on your own request: it waits for someone else who approves bills. If you made it, the page says
> "Waiting for someone who approves bills."

## Turn an approved requisition into a purchase order

1. Open the approved requisition and click **Make the purchase order** in the bar.
2. In the pop-up, check the **Supplier**. It is the one on the requisition; choose another if you like.
3. Check **Price each** for every line. Empty, it takes the price on the requisition.
4. Click **Make the purchase order** in the pop-up. A draft purchase order opens, for you to check and send. Nothing posts.

The order keeps what the requisition asked for: each line's account, tax, project, class and location, the currency,
whether amounts include tax, and the **Needed by** date as its expected date.

> [!NOTE]
> A requisition made before requisitions had accounts on their lines asks for one more thing: in **Bought as**, choose
> the account its lines go to, for example 6800 Office supplies.

![A purchase requisition with what was asked for, and its estimated total beside it](shot:purchases-requisition-detail)

## Create a purchase order

![The purchase order list with each order's supplier, amount and status](shot:purchases-purchase-orders-list)

1. Go to **Purchases › Purchase orders** and click **+ New purchase order**.
2. Choose the **Supplier**.
3. Set the **Order date** and, if you know it, **Expected by**: when the goods should arrive. In **Supplier's
   reference** you can type their quotation or order confirmation number: the order is found by it, and it is not
   carried to the bill, whose **Bill no.** is the supplier's invoice number.
4. Choose the **Currency**. For stock products, choose the warehouse in **Goods arrive in**.
5. Choose whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of tax**.
6. Add lines. Under **Category details**, choose an account and type an amount, for services and costs. Under
   **Item details**, choose a product, the **Qty** and the **Rate**, for goods you keep in stock.
7. Pick the **Tax** on each line, for example VAT 15%.
8. Add **Notes for the supplier**.
9. Click **Save draft** to keep working on it, or **Save and close** to number it and issue it to the supplier (the
   bar says "Saving issues it to the supplier.").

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
**To come**. The bar at the top has the next step as its main button (**Issue to the supplier** on a draft, then
**Receive goods** or **Make the bill**), **Edit draft** or **Revise**, and the menus **Send**, **Print** and **More**.
Each step opens in a pop-up:

- **Send › Email to the supplier**: **To** starts with the email saved on the supplier; an address typed there is used
  for this email only. Type a **Message** if you like and click **Send**. The order goes as a PDF file, and replies come
  to your company's email. Sending a draft issues it first, so the supplier never gets an order without its number. A
  cancelled order is not sent.
- **Print › Print** opens the order as a PDF beside the page; **Print › Download PDF** saves it. The PDF has your
  letterhead, the **Supplier**, **Deliver to** (the warehouse the goods arrive in and your address), the order and
  expected dates, the lines with their item codes, tax for each rate, the total and the total in words, your terms for
  purchase orders, and a place to sign it as **Authorised by**. A draft prints with **DRAFT** across the page, a
  cancelled one with **VOID**. Set the terms in **Settings › Sales**, under **Documents on paper and as PDF files**.

- **Receive goods**: record a goods received note. See [Goods received](guide:purchases/goods-received).
- **Make the bill**: when the supplier's invoice came in. Type the quantity each line of their invoice covers (0 for a
  line it does not cover) and click **Make the bill**. A draft bill opens, dated today with the order's prices, to check
  against their invoice and approve as usual. What is not billed stays on order.
- **More › Close the order**: nothing more is coming. Type a reason if you like and click **Close the order**. What is
  left is no longer on order. This is possible once something is billed and nothing received is left unbilled.
- **More › Cancel the order**: only while nothing has been billed or received on it.

Beside the order, a panel shows its total and expected date, with the tabs **Activity**, **Linked** (the bills made from
it and its goods received notes) and **Files**. To keep the supplier's quotation or a signed copy with the order, click
**Files**, then **Choose files**.

![A purchase order with what was received and billed on each line, and the panel beside it](shot:purchases-purchase-order-detail)

> [!TIP]
> To change an issued order (a new price, one more line), click **Revise**. The supplier already has the order, so
> saving keeps the earlier version with what changed, and the number stays unless you type another. You can revise until goods are received or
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
