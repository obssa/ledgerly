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

- To find a bill, type the supplier's number, ours or the supplier's name in **Bill no., our no. or supplier** and
  click **Find** (see [Find by number](guide:getting-started/find-your-way-around#find-by-number)).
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
2. Choose the **Supplier**. Their address fills **Mailing address**. When you have posted bills from them before, a
   box **From your books** under their name may offer their usual account and tax, or **Fill like last time** (see
   [Suggestions from your books](guide:help/the-assistant#suggestions-from-your-books)).
3. Type the **Bill no.** exactly as printed on the supplier's invoice. If the supplier sent a PDF, **Fill from a PDF
   bill** at the top fills the supplier, the number, the date and the lines from it, and attaches it (see
   [Fill a bill from its PDF](guide:help/the-assistant#fill-a-bill-from-its-pdf)).
4. Set the **Bill date**: the date on their invoice. **Terms** and **Due date** follow from the supplier's terms; change
   them if this invoice says otherwise.
5. Check the **Currency**. For a foreign-currency bill, check the **Exchange rate**.
6. Choose whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of tax**.
7. Add the lines (see below), each with its **Tax**, for example VAT 15%. With **Inclusive of tax**, the VAT taken out
   of each amount shows under it, with the net amount (**Includes VAT 15%: 150.00 · Net 1,000.00**), on category lines
   and item lines alike.
8. Add **Notes**, tick any **Tags**, and attach a photo or PDF of the invoice under **Attachments**. If you keep back
   withholding tax as soon as the bill is recorded, click **+ Add withholding** beside **+ Add line**: see
   [Add withholding to a bill](guide:tax/withholding#add-withholding-to-a-bill).
9. Click **Save draft**, or **Save and close** to post it now and open it. **Save and new** posts it and opens an
   empty bill for the next one. If your role cannot post bills, the bar says "Saving sends it for approval.": the
   bill is saved and waits for someone who approves bills. A box **Things
   to check** above the buttons may point out a bill entered twice, an amount far from the supplier's usual, or VAT
   from a supplier with no TIN (see [Things to check before saving](guide:help/the-assistant#things-to-check-before-saving)).

![A new bill with a category line and an item line](shot:purchases-bill-new)

### The lines

A bill has two tables. Use whichever fits each line, or both.

| Table | Use it for | Columns |
| --- | --- | --- |
| **Category details** | Costs and services: internet, rent, repairs, transport. | **Category** (the account), **Description**, **Amount**, **Tax** |
| **Item details** | Products and services from your list, including stock you keep. | **Product/service**, **Description**, **Qty**, **Rate**, **Tax**, **Amount** |

If your company tracks classes, projects or locations, they are columns of each line, after **Tax**. A stock product line
needs a warehouse in **Goods arrive in**. Click **Clear all lines** to start a table again.

To get a table out of the way, click its title, **Category details** or **Item details**. It is minimised to one line
that says how many lines it holds and what they come to, for example "3 lines · ETB 12,500.00". Click the title again
to show the lines. Nothing typed is lost, and the bill saves every line either way. The form remembers which tables you
keep minimised, in this browser, and a table with a line that has to be put right opens by itself.

A line can be below zero, for example a deposit the supplier already had, or a discount they gave on one line: type a
minus before the **Amount**, the **Qty** or the **Rate**. The totals and the **Posting preview** count it as you type,
and the line says what it takes off, as on an invoice: see [A line below zero](guide:sales/invoices#a-line-below-zero).
A total below zero is refused (**Record a supplier credit instead.**), and so is a stock product at a quantity below
zero (**Goods going back go on a supplier credit, so stock and cost stay right.**): see
[Supplier credits](guide:purchases/supplier-credits).

### Which accounts a line can use

The **Category** list is grouped under **Expenses**, **Assets**, **Liabilities**, **Equity** and **Income**, expenses
first. Each account shows its kind and, if your role may see balances, its balance, for example
**Accrual · ETB 25,000.00 owed**. Type a code or part of a name to find one.

| A line on | What it does | Tax |
| --- | --- | --- |
| An expense account | A cost of the period, as usual. | Any tax code |
| A fixed asset or prepayment account | Something bought to keep, or paid ahead. | Any tax code |
| An accrual, such as 2100 Accrued expenses | Clears a cost you already accrued by journal: see [Clear an accrual with a bill](#clear-an-accrual-with-a-bill). | Any tax code: the VAT is claimed on the bill's date |
| A loan or another liability | A loan repaid through the supplier, deferred income and the like. | No tax: it is not a purchase |
| An equity account, such as drawings | The owner's own costs paid through the business. | No tax |
| An income account | A rare case, such as a rebate netted on the bill. | No tax |
| Withholding tax payable or receivable | Tax withheld paid to the authority (payable), or tax paid in advance, at customs say (receivable): see [Pay the authority on a bill or an expense](guide:tax/withholding#pay-the-authority-on-a-bill-or-an-expense). Below zero on the payable account, it is the tax you withhold from this supplier. | No tax |

Some accounts are never offered, because their own documents keep them: Accounts receivable and Accounts payable (and
their sub-accounts), Inventory (a stock product's line goes there by itself), goods received not invoiced, undeposited
funds, customer deposits, retained earnings and opening balance equity. Bank, wallet and cash accounts are not offered
either: record a [payment](guide:purchases/pay-suppliers), or an [expense](guide:purchases/expenses) paid from the
account. Nor are the VAT and turnover tax accounts: put the tax code on the line instead. A supplier credit and a
supplier's usual account never use the withholding accounts. An account kept in another currency is not offered.

To type the tax you withhold as a line of the bill, choose **Withholding tax payable** in **Category** and type the
amount with a minus, for example **-300.00**. The bill credits that account and the supplier is owed that much less,
as with **+ Add withholding**. See [Type it as a line](guide:tax/withholding#type-it-as-a-line).

On a line that carries no tax, the **Tax** box is greyed and says **Not a purchase: no tax**. Such a line is also left out
of the purchases on the VAT return, out of the withholding base when you pay the bill, and out of the purchases
reports; the supplier's statement still shows the whole bill.

To add an account from the list, choose **+ Add new**. Besides expense, cost of sales, fixed asset and prepayment
accounts, a bill or an expense can add an **Accrued expense**, a **Loan** or a **Drawings** account.

### The fields

| Field | What to enter |
| --- | --- |
| **Supplier** | Who sent the invoice. Required. |
| **Bill no.** | The supplier's invoice number. Required, and used only once per supplier. |
| **Our no.** | Your own number for the bill, for your records: the next in the sequence for the **Bill date**, for example `BILL-0031`. Keep it, or type your own when your company allows custom numbers. Each is used once, and one already used is said as you type. |
| **Bill date** | The date on the invoice. It decides the VAT period and the exchange rate. |
| **Terms**, **Due date** | When it must be paid. They come from the supplier; the due date can be changed. |
| **Currency**, **Exchange rate** | The invoice's currency, and its rate to your company's currency. |
| **Goods arrive in** | The warehouse stock products come into. |
| **Amounts are** | Whether the prices you type include VAT. |
| **Attachments** | PDF, PNG, JPEG or WebP, up to 10 MB each: choose or drop several. Sent once the bill is saved. |

> [!TIP]
> If you type a **Bill no.** the supplier already has on another bill, Evenbooks says so as you type and offers a free
> number, for example **Use 1234-2**. That stops the same invoice being entered, and paid, twice. A void bill frees its
> number.

Open **What this posts to the books** at the side of the form to see, before you save, what the bill will post:
**Dr Each line's account**, **Dr VAT receivable** and **Cr Accounts payable**, with the amounts by account. Nothing posts
until it is approved.

## Approve a bill

A draft bill is not in the books. To post it:

1. Open the bill from **Purchases › Bills**.
2. Check it against the supplier's invoice.
3. Click **Post**.

If your role enters bills but does not approve them, click **Send for approval** instead. The bill shows **Awaiting
approval** until someone who approves bills opens it and clicks **Approve and post**.

If the bill cannot be posted when you save it (the period is closed, for example), the draft is still
saved, and a message at the top of its page says why.

To send it back instead, the approver clicks **Reject**, types the **Reason** (at least three characters) and clicks
**Reject** again. The bill returns to **Draft**, unposted, and the reason is kept under **Activity**. Whoever entered it
can then change it and send it for approval again.

> [!IMPORTANT]
> Your company can set an approval limit in **Settings › Accounting**, under **Approval**, **Bills above**. A bill above
> that amount cannot be posted by the person who made it: **Post**, and **Save and close** or **Save and new** on the
> form, send it for approval instead and say so. See [Accounting settings](guide:settings/accounting-settings).

When you open a bill, Evenbooks also warns **Possible duplicate:** if the same supplier has another bill with the same
total on the same date. That is only a warning: it does happen. Click **Open it** to compare.

## What happens in your books

Approving a bill posts one entry, in your company's currency at the bill's exchange rate:

| Account | Debit | Credit |
| --- | --- | --- |
| Each line's account (expense, asset, accrual or other), or Inventory for stock products | Amount before VAT | |
| VAT receivable (input VAT) | VAT on the bill | |
| Accounts payable | | Bill total |

For example, Ethio Telecom's bill ET-8869902 for internet and phone lines posts ETB 3,200.00 to 6300 Telephone and
internet, ETB 480.00 to VAT receivable, and ETB 3,680.00 to Accounts payable.

VAT goes to **VAT receivable** only when your company is registered for VAT on the bill's date (from the registration
date set in your accounting settings). Otherwise, and for any tax that is not VAT, the tax is added to the cost of the
line. Stock products come into the warehouse at their cost, including any VAT you cannot reclaim.

A bill made from a purchase order whose goods arrived on a goods received note clears **Goods received not invoiced**
for those goods instead of adding them to stock again. See [Goods received](guide:purchases/goods-received).

## Clear an accrual with a bill

At a month end or year end you accrue a cost whose bill has not come yet, so the period carries it. When the bill
comes, you can enter it on the accrual account itself, and the accrual goes back to zero.

For example, Ethio Telecom's December service, ETB 25,000.00 before VAT, is billed only in January.

1. On 31 December, post a [journal entry](guide:accounting/journal-entries): debit 6300 Telephone and internet
   ETB 25,000.00, credit 2100 Accrued expenses ETB 25,000.00. December now carries the cost.
2. On 10 January the bill arrives. Enter it as usual, with one line: **Category** 2100 Accrued expenses, **Amount**
   25,000.00, **Tax** VAT 15%.
3. Before you save, **Things to check** says what the line does: **This reduces 2100 Accrued expenses, now
   ETB 25,000.00 owed. It is not counted as a cost again.** If the line is more than is owed on the account, it says by
   how much, so you can put the difference on a cost account.
4. Approve the bill. It posts:

| Account | Debit | Credit |
| --- | --- | --- |
| 2100 Accrued expenses | 25,000.00 | |
| VAT receivable (input VAT) | 3,750.00 | |
| Accounts payable (Ethio Telecom) | | 28,750.00 |

2100 Accrued expenses is back at zero, the cost was counted once (in December), the supplier is owed ETB 28,750.00,
and the VAT is claimed once, in January, on the bill's date.

The other way is an accrual that reverses itself: fill in **Reverse on** on the December journal (see
[Accruals that reverse themselves](guide:accounting/journal-entries#accruals-that-reverse-themselves)), then enter the
January bill on 6300 as usual. Both give the same accrual-basis books. Use the reversing journal if you read the
profit and loss on the cash basis: there, a cost accrued by journal and cleared with a bill on the accrual does not
appear when the bill is paid.

On a draft bill or supplier credit, **What will this do to my books?** shows the entry that approving it would post
today, in plain words ("You owe suppliers 3,680.00 more") and as debits and credits, without saving anything. See
[See what a draft will post](guide:help/the-assistant#see-what-a-draft-will-post).

## A bill's page

Open any bill to see the supplier, the lines and the totals. Everything you can do with the bill is in the bar at the
top of its page, which stays in sight while you scroll:

- **The main button** is the next step: **Post** on a draft, **Approve and post** on one awaiting approval, **Pay this
  bill** on a bill that is owed. See
  [Pay suppliers](guide:purchases/pay-suppliers). When a payment is already scheduled, the button reads **Pay now
  instead**.
- **Edit** opens the bill to change it (**Edit draft** on a draft).
- **More** has the rest, and lists only what can be done with the bill as it is:
  - **Withholding receipt**: on a posted bill with tax withheld on it, the certificate to print for the supplier. See
    [Print the withholding certificate](guide:tax/withholding#print-the-withholding-certificate).
  - **Schedule payment**: see [Pay suppliers](guide:purchases/pay-suppliers).
  - **Enter receipt number**: on a posted bill with tax withheld on it, the number of the withholding receipt you
    give the supplier, on a paid bill too. See
    [Enter a certificate number later](guide:tax/withholding#enter-a-certificate-number-later).
  - **Change number**: correct the supplier's **Bill no.** with a reason. The amounts and the books stay as they are.
    To change **Our no.** on a posted bill, click **Edit** and type another: the one it had stays in its history.
  - **Fix a mistake**: the ways to put the bill right for the state it is in (below).
  - **Record a supplier credit**: see [Supplier credits](guide:purchases/supplier-credits).
  - **Landed cost**: on a posted bill for freight, duty or clearing, add its cost to the goods another bill brought in.
    Choose **The goods of**, **Spread by** **Value** or **Quantity**, the **Amount** and **Date**, and click **Add to
    the cost of the goods**. Goods still on hand take it onto their value; goods already sold take it into cost of
    goods sold.
  - **Void**, last and in red.

Most of these open a pop-up over the page. Fill it in and click its button. To leave everything as it was, click
**Cancel** or the cross at its corner, or press <kbd>Esc</kbd>. After a save the pop-up closes and a green message at
the top of the page says what was done.

Beside the bill, a panel shows what is owed and what belongs to the bill:

- **The summary**, at the top: the **Balance due** in large figures with the due date, the **Total** and what is
  **Paid**, a payment that is scheduled, and **Pay to**: the supplier's bank or wallet, from their supplier record.
- **Activity**: who made, changed and posted it, with every earlier version.
- **Files**: the supplier's invoice as a scan or a photo, and any other file. Drop files on the dashed frame or click
  **Choose files**. See [Attach files](guide:sales/invoices#attach-files).
- **Tags**: the bill's tags.
- **Applied**: the payments and credits that settle the bill. **Un-apply** beside one takes that settlement back.

The journal entry the bill posted is shown under it. On a phone, the buttons are in a bar at the foot of the screen
(the main button and an **Actions** menu), and the panel comes under the bill.

![A posted bill: the bar with its buttons, the bill, and the panel beside it](shot:purchases-bill-detail)

## Fix a mistake

Click **More**, then **Fix a mistake**. The pop-up shows the ways to put the bill right for the state it is in, each
with its button.

| The bill is | What to do |
| --- | --- |
| **Draft** or **Awaiting approval** | Click **Edit draft** and change anything. Nothing is in the books yet. |
| Posted, nothing paid | Click **Edit**, change the lines, dates or amounts, type the **Reason for the change** and click **Save and close**. The bill and its entry keep their numbers and show the new figures. An edit is not a reversal: the ledger, the supplier's statement and the reports show the bill once, as it stands. The version before stays under **Activity**. |
| Posted and paid, or goods received against it | It cannot be edited as it is; the pop-up says why. Record a [supplier credit](guide:purchases/supplier-credits) for the difference. |
| Should never have existed, nothing paid | Click **More**, then **Void**. Type the **Reason** and click **Void bill**. The entry is reversed and the number kept. A draft can be voided too (nothing is reversed); one awaiting approval is rejected back to draft first. |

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
