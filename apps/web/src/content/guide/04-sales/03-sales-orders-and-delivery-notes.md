---
title: Sales orders and delivery notes
summary: Record what a customer ordered, take a deposit on it, print a delivery note for the goods, deliver in parts if you need to, and invoice what went out.
---

A sales order records what a customer has agreed to buy before you deliver it. It posts nothing. When the goods go out,
most businesses print a **delivery note** from the invoice or cash sale: the goods without prices, to go with them and
come back signed. If the goods of one order leave in several loads before you invoice them, you can also switch on
delivery notes that take the goods out of stock as they leave; you then invoice what was delivered, and whatever is
left stays on the order as a back-order.

## Before you start

- [Add the customer](guide:sales/customers).
- Goods taken out of stock must be stock products: see
  [Products and services](guide:inventory/products-and-services) and
  [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand).

## Two kinds of delivery note

| | A printed delivery note | A delivery note that takes goods out of stock |
| --- | --- | --- |
| **What it is** | A posted invoice or cash sale on paper without prices, to go with the goods and come back signed. | A record that goods of a confirmed sales order left your warehouse, before you invoice them. |
| **Where** | **Print**, then **Delivery note**, on the invoice or the cash sale. | **Record a delivery** on the sales order, and **Sales › Delivery notes**. |
| **What it changes** | Nothing. The invoice or cash sale already took the goods out of stock. | The goods leave stock at their cost and the cost of goods sold is recorded that day. |
| **Needs** | Nothing: every company has it. | **Deliver sales orders in parts with delivery notes**, switched on in **Settings › Sales**. |

If you invoice goods when they leave, the printed delivery note is all you need. Switch on the second kind only when
goods leave in parts before you invoice them, and you want stock to show what really left.

## Print a delivery note

1. Open a posted invoice (**Sales › Invoices**) or cash sale (**Sales › Cash sales**).
2. Click **Print**, then **Delivery note**. The delivery note opens as a PDF in a new tab.
3. Print it, or save it to send.

The delivery note carries your logo and company details as your invoices do, the title **Delivery note**, the invoice or
cash sale number and date (and the sales order it was made from), **Deliver to** (the customer, the shipping address or
else the billing address on the invoice, and the customer's phone), and how it ships (**Ship via**, **Shipping date**,
**Tracking no.**) when the invoice has them. It lists each product with its **Item code** (when the product has a
SKU), **Description**, **Qty** and **Unit**, then **Total quantity**, the invoice's notes, and at the foot two boxes to sign: **Delivered by** and **Received by** (with "Received in
good condition"), each with **Name**, **Signature** and **Date**.

It shows no price, amount, tax or total. Stock and non-stock products are listed, and so are lines without a product;
service products are left out, because nothing is handed over. An invoice with only services still prints one, listing
them and saying so.

Printing posts nothing and moves no stock. A draft or void invoice or cash sale prints none, and a credit note has none.

## Switch on delivery notes for orders delivered in parts

1. Go to **Settings › Sales**.
2. Under **Delivery notes**, tick **Deliver sales orders in parts with delivery notes**.
3. Click **Save sales settings**.

Only an owner or admin can change it, and the change is kept in the [audit log](guide:settings/audit-log). It is off for
a new company. A company that had already recorded a delivery note when this choice arrived has it on, so nothing it
used went away; the demo company has it on too.

While it is off:

- **Delivery notes** is not in the **Sales** menu or the search, and a sales order does not offer **Record a delivery**.
- Invoice the order as usual (see [Invoice the order](guide:sales/sales-orders-and-delivery-notes#invoice-the-order)): the invoice takes the goods out of stock when
  it is approved.
- Delivery notes already recorded stay. Open them from their sales order, where they are listed; print and void them as
  before.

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
5. Click **Save draft**. If the customer has agreed, click **Save and close** instead, which saves the order and
   confirms it (the bar says "Saving confirms it.").

The form is the same as the invoice form; see [the invoice form fields](guide:sales/invoices#the-invoice-form). The card
**An order posts nothing** reminds you that nothing reaches the books yet.

![The sales order list with each order's delivery date, amount and status](shot:sales-orders-list)

## Confirm the order

Open a draft order and click **Confirm the order** in the bar at the top. From now on its quantities count as reserved
on the **Back-orders** page, and you can deliver and invoice against it. To email the order to the customer, click
**Send**, then **Email**: in the pop-up, check the address in **To**, type a **Message** if you like, then click
**Send**. **To** starts with the order's own **Customer email**, else the email saved on the customer; another address
typed there is used for this email only. The email carries the order as a PDF.

To print the order, click **Print**, then **Print**: it opens as a PDF in a new tab, with its **Customer's PO no.** and a
place to sign it as **Authorised by**. **Download PDF** saves the file. A draft prints with **DRAFT** across the page.

Beside the order, a panel shows its total and delivery date, with the tabs **Activity**, **Linked** (the quote it came
from, its invoices and delivery notes) and **Files**. To keep a file with the order (the customer's purchase order, a
signed copy), click **Files**, then **Choose files**.

A confirmed order can still be revised while nothing has been delivered or invoiced: click **Revise**. Saving keeps the
earlier version with what changed, and the number stays unless you type another.

## Take a deposit on the order

When the customer pays part of a confirmed order before it is delivered or invoiced, record the money on the order.

1. Open the confirmed order and click **More**, then **Take a deposit**.
2. The pop-up says what is **Still to be paid on this order**. Type the **Amount** received (no more than that), and
   the day it was **Received on**.
3. Choose where the money went in **Received into**: a bank, cash or mobile-money account. For a foreign-currency order
   paid into a birr account, also type what the account received.
4. Choose the **Payment method**, and type a **Reference** if you like (it starts as "Deposit on" and the order number).
5. Click **Record the deposit**.

The deposit is recorded as a payment received from the customer and held as the customer's credit. Under the order's
**Total** you now see **Deposit received** and **Still to pay**; the printed order shows them too. The **Linked** tab
lists each deposit with how much of it was used.

When you approve an invoice made from the order, it uses the deposit at once: the invoice shows only the rest as due.
A draft invoice made from the order says how much of the deposit it will use. If you invoice the order in parts, each
invoice uses what is left of the deposit, oldest deposit first, until it is used up. A deposit taken after an invoice
was approved is used by that invoice straight away.

- To correct a deposit, open it from **Linked** and reverse it, then take it again. A deposit is never edited in place.
- If the order is cancelled, the deposit stays as the customer's credit. Apply it to another invoice from the payment,
  or refund it.

## Record a delivery note

With delivery notes switched on (see above), record goods on a delivery note from the order when they leave.

1. Open the confirmed order and click **Record a delivery** (in the bar, or under **More**). The pop-up lists each stock
   line with what is still to deliver.
2. Set **Delivered on** (today or earlier) and, if you have one, the **Waybill or their order** number.
3. Check **Goods leave from**. It starts on the order's warehouse; choose another if the goods leave from elsewhere.
4. For each line, type the quantity that leaves now. Type `0` for a line that does not go now. Under each line Evenbooks
   shows what is on hand in that warehouse, and warns when you type more.
5. Check **Deliver to**. It starts with the order's shipping address (or its billing address); change it if these
   goods go somewhere else. The note keeps the address as it is now, even if the order's address changes later.
6. If you like, fill in **Packages**, **Gross weight (kg)**, **Driver** and **Vehicle plate**. They print on the note.
   Leave them empty to write them by hand.
7. Add a **Note** if needed.
8. Click **Record the delivery note**. The delivery note opens.

A delivery note does not change once it is recorded. If something on it is wrong, void it and record another.

You can quote for, and confirm an order for, more than you have: the page says **Not enough in** the warehouse, with
each product's shortage, and the order waits for the goods. The goods themselves cannot leave until they are in stock.

An order always has a warehouse for its stock products: the one you chose in **Goods leave from**, or your main
warehouse when you chose none. See [Warehouses and stock on hand](guide:inventory/warehouses-and-stock-on-hand).

![A confirmed sales order with what was delivered and what is left on each line, and the panel beside it](shot:sales-order-detail)

Only stock products go on a delivery note; services are simply invoiced. In the demo company, the latest order for
Ethio Retail Supermarkets is for 60 bags of roasted coffee; 20 left the Bole roastery on waybill WB-0412, so 40 are
left.

> [!WARNING]
> Recording a delivery note changes your books at once: the goods leave stock at their cost and the cost of goods sold
> is recorded that day. If you recorded it by mistake, void it (see below) rather than enter a second note.

### Look at a delivery note

Go to **Sales › Delivery notes** to see every note with its **Date**, **No.**, **Customer**, **Sales order**,
**Waybill no.**, **Warehouse**, **Received by** and **Status** (**Delivered**, **Awaiting proof** or **Void**). Click a number to open it. The note shows the
order lines and quantities that left, where they went and, when you filled them in, the packages, weight, driver and
vehicle, and the line **Out of stock at their cost, as cost of goods sold** with the amount. Click **See its journal entry** to see what it posted. Its history is in the **Activity** tab beside it.

To print it, click **Print**, then **Print** (the PDF opens beside the page) or **Download PDF**. It is laid out like
the printed delivery note above, with the note's number, **Delivered on**, the **Sales order**, the customer's PO
number, the **Waybill or their order** number and the warehouse it left **From**. Under **Shipment** it shows the
packages, gross weight, driver and vehicle you filled in. Each line shows its **Item code**, then **Ordered** (on the
sales order), **Delivered** (on this note) and **Outstanding** (still to deliver after this note and the ones before
it), and the foot shows the **Total quantity** delivered. It shows no price or cost. Every page is numbered.

To email it, click **Send**, then **Email to the customer**. **To** starts with the order's own **Customer email**,
else the email saved on the customer; an address typed there is used for this email only. Type a **Message** if you
like, then click **Send**. The note goes as a PDF file, and the email shows in the note's **Activity**. A void note is
not sent. A void note still prints, with **VOID**
across the page and the reason it was voided, so a copy kept on file is never taken for a live one.

![The delivery note list with each note's customer, sales order, waybill number and warehouse](shot:sales-delivery-notes-list)

![A delivery note with the products and quantities that left and their cost](shot:sales-delivery-note-detail)

### Record proof of delivery

When the signed delivery note comes back, record who received the goods. Until you do, the note shows **Awaiting
proof**; after, **Delivered**.

1. Open the delivery note and click **Record the receipt**.
2. Type the name in **Received by**, and the date and time in **Received on** (from the signed note; not before the
   goods left, and not later than now).
3. Add a **Note** if something was said on receipt, for example "Two bags torn".
4. Click **Record the receipt**.
5. To keep the signed copy, click **Files** beside the note, then **Choose files**, and choose a photo or scan of it
   (PDF, PNG, JPEG or WebP, 10 MB at most).

The note then shows **Received by** with the name, the date and time, and who recorded it. The printed note fills in
the name and date in its **Received by** box. To correct it, click **More**, then **Correct the receipt**: the
note's **Activity** keeps what it replaced. A void note takes no proof, and keeps the proof it had.

On **Sales › Delivery notes**, the **Received by** column shows who received each note's goods, and the status says
**Delivered** or **Awaiting proof**. On the sales order, **Linked** says the same beside each note.

### Void a delivery note

1. Open the delivery note.
2. Click **More**, then **Void**.
3. In the pop-up, type a **Reason** if you like, and click **Void the note**.

The goods come back into stock at the cost they left with, and the entry is reversed. A note whose goods are already
invoiced cannot be voided: void or credit the invoice first.

A note dated in a closed period can be voided by an owner or admin. A pop-up asks you to confirm first, and the
reversal is dated the first open day, so the closed period's figures stay as reported.

## Invoice the order

1. Open the confirmed order and click **Make the invoice** (in the bar, or under **More**). The pop-up lists each line
   with what is left to invoice. A line that left on a delivery note starts at what was delivered and not yet invoiced.
2. Lower a quantity to invoice part of it, or type `0` for a line that does not go out now.
3. Click **Make the invoice** in the pop-up. A draft invoice dated today opens, with the order's prices.
4. Check it and approve it as usual. See [Create and send invoices](guide:sales/invoices).

What you did not invoice stays on the order as its back-order. Make another invoice from the order when the rest goes
out. When nothing is left, the order becomes **Invoiced**. The invoice shows **Made from sales order** with a link back.

## Back-orders and goods not yet invoiced

- **Back-orders** (the button on the sales order list) shows every confirmed order line still to deliver: **Ordered**,
  **Delivered**, **Left**, and the product's **On hand** and **Available** stock. Available is on hand less what every
  open order reserves; below zero, the orders want more than you have.

![The back-orders page with the order lines still to deliver and the stock available for them](shot:sales-back-orders)

- **Delivered, not invoiced** (the button on the delivery note list) shows goods that left on delivery notes and are not
  invoiced yet.

> [!IMPORTANT]
> A delivery note records the cost of goods sold on its own date, and the sale is recorded only when you invoice. Invoice
> what was delivered before the month closes, so the sale and its cost land in the same month.

![Goods delivered on delivery notes and not yet invoiced, by order line](shot:sales-delivered-not-invoiced)

## Close or cancel an order

- **More › Close the order** when part was invoiced and the customer no longer wants the
  rest. What is left is no longer owed to the customer, nor reserved in stock. It is offered once an invoice was made
  from the order and every delivered good is invoiced.
- **More › Cancel the order** when nothing was delivered or invoiced. Type the reason in the pop-up. An order with an
  invoice or a delivery note is closed instead.

## What happens in your books

| Step | What it posts |
| --- | --- |
| Save or confirm a sales order | Nothing. |
| Take a deposit on the order | Debit the bank, cash or mobile-money account; credit Accounts receivable (the customer's credit). |
| Print a delivery note (from an invoice, a cash sale or a note) | Nothing. |
| Record a delivery note | Debit Cost of goods sold, credit Inventory, at the goods' cost. |
| Void a delivery note | The reverse: the goods come back into stock. |
| Approve the invoice | Debit Accounts receivable; credit Sales (or the line's income account) and VAT payable. Goods already delivered on a note are not taken out of stock again. The order's deposit then settles part of the invoice. |

## Who can do what

- Creating, confirming, invoicing, closing and cancelling orders: Owner, Admin, Accountant, Bookkeeper and Sales.
- Taking a deposit on an order: Owner, Admin, Accountant, Bookkeeper and Sales (the right to record money received).
- Recording and voiding delivery notes, recording who received the goods and attaching the signed copy: Owner, Admin,
  Accountant, Bookkeeper and Sales (the right to deliver goods). Anyone who can see invoices sees the proof and the files.
- Printing a delivery note: anyone who can see invoices.
- Switching delivery notes on or off: Owner and Admin.

## Related

- [Quotes](guide:sales/quotes)
- [Create and send invoices](guide:sales/invoices)
- [Cash sales](guide:sales/cash-sales)
- [Sales settings](guide:settings/sales-settings)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
