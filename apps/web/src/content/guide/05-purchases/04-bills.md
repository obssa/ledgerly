---
title: Bills
summary: Enter a supplier's invoice, approve it so it posts, and follow it until it is paid.
---

A **bill** is a supplier's invoice that you will pay later: the monthly telephone bill, a delivery of green coffee on
30 days' credit. Entering it records what you owe, puts the cost in the right account and, if your company is
registered for VAT, claims the input VAT. When you pay, the bill is settled. For something you pay on the spot, use an
[expense](guide:purchases/expenses) instead.

## Before you start

- [Add the supplier](guide:purchases/suppliers#add-a-supplier). Their **Terms** and **Default account for their bills**
  fill in parts of the bill for you.
- For stock you buy, the products must exist: [Products and services](guide:inventory/products-and-services).
- If the bill comes from a purchase order, make it from the order instead (see
  [Requisitions and purchase orders](guide:purchases/requisitions-and-purchase-orders#the-purchase-order-s-life)), so
  it is matched against what was ordered and received.

## The bill list

Go to **Purchases › Bills**. The page is called **Bills and purchases** and lists every bill, newest first: **Date**,
**Bill no.** (the supplier's number), **Supplier**, **Our no.**, **Due date**, **Amount**, **Open balance** and
**Status**.

- To find a bill, type the supplier's number or ours in **Find by bill no. or ref** and click **Find**.
- Choose a period above the list to see only bills dated in it. Click **Show all** to clear a search.

![The bill list with each bill's supplier, open balance and status](shot:purchases-bills-list)

| Status | What it means |
| --- | --- |
| **Draft** | Saved, not in the books. You can change anything. |
| **Awaiting approval** | Sent for approval; not in the books yet. |
| **Due in 12 days**, **Due today** | Posted and unpaid, with how long until it falls due. |
| **Overdue 5 days** | Posted and past its due date. "· partially paid" is added when something is paid. |
| **Partially paid**, **Open** | Posted, part paid or unpaid, with no due date shown. |
| **Paid** | Settled in full by payments and credits. |
| **Void** | Cancelled. It no longer counts in the books; its number is kept. |

## Enter a bill

1. Go to **Purchases › Bills** and click **+ New bill** (or press <kbd>Ctrl</kbd> <kbd>K</kbd> and type "new bill").
2. Choose the **Supplier**. Their address fills **Mailing address**.
3. Type the **Bill no.** exactly as printed on the supplier's invoice.
4. Set the **Bill date**: the date on their invoice. **Terms** and **Due date** follow from the supplier's terms; change
   them if this invoice says otherwise.
5. Check the **Currency**. For a foreign-currency bill, check the **Exchange rate**.
6. Choose whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of tax**.
7. Add the lines (see below), each with its **Tax**, for example VAT 15%. With **Inclusive of tax**, the VAT taken out
   of each amount shows under it, with the net amount (**Includes VAT 15%: 150.00 · Net 1,000.00**), on category lines
   and item lines alike.
8. Add **Notes**, tick any **Tags**, and attach a photo or PDF of the invoice under **Attachments**.
9. Click **Save draft**, or **Save and approve** to post it now. If your role cannot approve bills, the button is
   **Save and send for approval** instead: the bill is saved and waits for someone who approves bills.

![A new bill with a category line and an item line](shot:purchases-bill-new)

### The lines

A bill has two tables. Use whichever fits each line, or both.

| Table | Use it for | Columns |
| --- | --- | --- |
| **Category details** | Costs and services: internet, rent, repairs, transport. | **Category** (the account), **Description**, **Amount**, **Tax** |
| **Item details** | Products and services from your list, including stock you keep. | **Product/service**, **Description**, **Qty**, **Rate**, **Tax**, **Amount** |

If your company tracks classes, projects or locations, a column for each appears on the line. A stock product line
needs a warehouse in **Goods arrive in**. Click **Clear all lines** to start a table again.

### The fields

| Field | What to enter |
| --- | --- |
| **Supplier** | Who sent the invoice. Required. |
| **Bill no.** | The supplier's invoice number. Required, and used only once per supplier. |
| **Bill date** | The date on the invoice. It decides the VAT period and the exchange rate. |
| **Terms**, **Due date** | When it must be paid. They come from the supplier; the due date can be changed. |
| **Currency**, **Exchange rate** | The invoice's currency, and its rate to your company's currency. |
| **Goods arrive in** | The warehouse stock products come into. |
| **Amounts are** | Whether the prices you type include VAT. |
| **Attachments** | PDF, PNG, JPEG or WebP, up to 10 MB each. Sent once the bill is saved. |

> [!TIP]
> If you type a **Bill no.** the supplier already has on another bill, Evenbooks says so as you type and offers a free
> number, for example **Use 1234-2**. That stops the same invoice being entered, and paid, twice. A void bill frees its
> number.

Open **What this posts to the books** at the side of the form to see, before you save, what the bill will post:
**Dr Expense or asset**, **Dr VAT receivable** and **Cr Accounts payable**, with the cost by account. Nothing posts
until it is approved.

## Approve a bill

A draft bill is not in the books. To post it:

1. Open the bill from **Purchases › Bills**.
2. Check it against the supplier's invoice.
3. Click **Approve and post**.

If your role enters bills but does not approve them, click **Send for approval** instead. The bill shows **Awaiting
approval** until someone who approves bills posts it.

To send it back instead, the approver types why under **Reject: reason** (at least three characters) and clicks
**Reject**. The bill returns to **Draft**, unposted, and the reason is kept in its history. Whoever entered it can
then change it and send it for approval again.

> [!IMPORTANT]
> Your company can set an approval limit in **Settings › Accounting**, under **Approval**, **Bills above**. A bill above
> that amount cannot be approved by the person who made it. See
> [Accounting settings](guide:settings/accounting-settings).

When you open a bill, Evenbooks also warns **Possible duplicate:** if the same supplier has another bill with the same
total on the same date. That is only a warning: it does happen. Click **Open it** to compare.

## What happens in your books

Approving a bill posts one entry, in your company's currency at the bill's exchange rate:

| Account | Debit | Credit |
| --- | --- | --- |
| The line's expense or asset account, or Inventory for stock products | Amount before VAT | |
| VAT receivable (input VAT) | VAT on the bill | |
| Accounts payable | | Bill total |

For example, Ethio Telecom's bill ET-8869902 for internet and phone lines posts ETB 3,200.00 to 6300 Telephone and
internet, ETB 480.00 to VAT receivable, and ETB 3,680.00 to Accounts payable.

VAT goes to **VAT receivable** only when your company is registered for VAT on the bill's date (from the registration
date set in your accounting settings). Otherwise, and for any tax that is not VAT, the tax is added to the cost of the
line. Stock products come into the warehouse at their cost, including any VAT you cannot reclaim.

A bill made from a purchase order whose goods arrived on a goods received note clears **Goods received not invoiced**
for those goods instead of adding them to stock again. See [Goods received](guide:purchases/goods-received).

## A bill's page

Open any bill to see the supplier, the lines and totals, and the **Balance due**. On the right:

- **Pay this bill** and **Schedule payment**: see [Pay suppliers](guide:purchases/pay-suppliers). If a payment is
  scheduled, the panel shows when, with **Pay now instead**.
- **Fix a mistake**: the ways to put the bill right for the state it is in (below).
- **Change number**: correct the supplier's **Bill no.** with a reason. The amounts and the books stay as they are.
- **Landed cost**: on a posted bill for freight, duty or clearing, add its cost to the goods another bill brought in.
  Choose **The goods of**, **Spread by** **Value** or **Quantity**, the **Amount** and **Date**, and click **Add to the
  cost of the goods**. Goods still on hand take it onto their value; goods already sold take it into cost of goods sold.
- **History**: who made, changed and posted it, with every earlier version.
- **Attachments** and **Tags**.
- **Pay to**: the supplier's bank or wallet, from their supplier record.

The journal entry the bill posted is shown under it.

![A posted bill with its payment, correction and history panels](shot:purchases-bill-detail)

## Fix a mistake

| The bill is | What to do |
| --- | --- |
| **Draft** or **Awaiting approval** | Click **Edit draft** and change anything. Nothing is in the books yet. |
| Posted, nothing paid | Click **Edit**, change the lines, dates or amounts, type the **Reason for the change** and click **Save changes**. The bill and its entry keep their numbers and show the new figures. An edit is not a reversal: the ledger, the supplier's statement and the reports show the bill once, as it stands. The version before stays in its **History**. |
| Posted and paid, or goods received against it | It cannot be edited as it is; the panel says why. Record a [supplier credit](guide:purchases/supplier-credits) for the difference. |
| Should never have existed, nothing paid | Type a reason in **Void: reason** and click **Void bill**. The entry is reversed and the number kept. A draft can be voided too (nothing is reversed); one awaiting approval is rejected back to draft first. |

> [!WARNING]
> Voiding reverses the bill's entry in your books. It cannot be undone; enter the bill again if you void it by mistake.

A posted bill can be edited while its period is open. When it is dated in a closed period, or its entry is reconciled
or matched to a bank statement line, Evenbooks asks first: clicking **Edit** or **Void bill** opens a box that says what
the change touches and what happens if you go ahead. Click **Cancel** to leave everything as it is, or **Yes, edit it**
(**Yes, void it**) to go on. In a closed period only an owner or admin can go ahead; everyone else sees **Ask an owner
or admin**. See [Close the books](guide:accounting/close-the-books). Voiding a
[supplier credit](guide:purchases/supplier-credits) asks in the same way.

## Who can do this

| Action | Who |
| --- | --- |
| Enter bills as drafts, send for approval | Owner, Admin, Accountant, Bookkeeper, Purchasing. |
| Approve and post, or reject back to draft | Owner, Admin, Accountant, Approver. |
| Edit a posted bill, void a bill | Owner, Admin, Accountant, Bookkeeper, or a custom role with "Edit posted invoices and bills". |
| See bills | All of the above, and Viewer. |

## Related

- [Pay suppliers](guide:purchases/pay-suppliers)
- [Supplier credits](guide:purchases/supplier-credits)
- [VAT](guide:tax/vat)
- [Receivables and payables reports](guide:reports/receivables-and-payables)
