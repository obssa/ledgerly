---
title: Expenses
summary: Record something already paid for on the spot, from cash, the bank or a mobile money wallet, in one step, or save it as a draft to finish later.
---

An **expense** is a purchase paid for at the moment you buy it: diesel for the delivery van paid in cash, the
electricity bill paid by telebirr, stationery bought with the petty cash. There is no bill to approve and pay later:
you record what was bought and where the money came from, and it posts at once. If you are not ready to post it yet,
save it as a draft and post it later.

If the supplier gives you credit and you will pay later, enter a [bill](guide:purchases/bills) instead. If a member of
staff paid out of their own pocket, they make an [expense claim](guide:purchases/expense-claims).

## Before you start

- The payee must be a supplier. Add them first if needed, for example a fuel station:
  [Add a supplier](guide:purchases/suppliers#add-a-supplier).
- You need the bank, cash or mobile money account the money came from:
  [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

## The expenses list

Go to **Purchases › Expenses**. Every expense is listed, newest first: **Date**, **No.**, **Payee**, **Receipt no.**,
**Payment account** and **Amount**. A voided expense is marked **Void**, and one not posted yet **Draft**. Click
**Show drafts only** to see the drafts still to finish; **Show all expenses** brings the full list back.

![The expenses list with fuel and electricity paid on the spot](shot:purchases-expenses-list)

## Record an expense

1. Go to **Purchases › Expenses** and click **+ Record an expense** (or press <kbd>Ctrl</kbd> <kbd>K</kbd> and type
   "new expense").
2. In **Paid to**, choose the supplier.
3. Type the **Receipt number** as printed on the receipt.
4. In **Paid from**, choose the account the money left, for example 1000 Cash on hand.
5. In **Payment method**, choose how it was paid: **Cash**, **Card**, **Bank transfer**, **Mobile money**, **Cheque**,
   **Other**, or one of your company's own, such as **CBE Birr**. **+ Add new** adds another: see
   [Payment methods of your own](guide:purchases/pay-suppliers#payment-methods-of-your-own).
6. Set the **Payment date**. It cannot be in the future.
7. Check the **Currency** and whether **Amounts are** **Exclusive of tax**, **Inclusive of tax** or **Out of scope of
   tax**.
8. Under **Category details**, add a line for each cost: the **Category** (the account), a **Description**, the
   **Amount** and the **Tax**. Under **Item details**, add the products bought: the **Product/service**, the **Qty**, the
   **Unit**, the **Rate** and the **Tax**. A stock product also needs **Goods arrive in** (the warehouse), and a product
   tracked by batch its **Batch** and expiry date.
9. If you kept back withholding tax, click **+ Add withholding** beside **+ Add line** and enter it in the
   **Withholding** card, with the **Withholding receipt number**: see [Withhold tax on an expense](guide:tax/withholding#withhold-tax-on-an-expense).
10. Add **Notes**, tick any **Tags**, and attach a photo of the receipt under **Attachments**.
11. Click **Save and close**. The expense is posted and its page opens. **Save and new** posts it and opens an empty
    expense for the next one. Or click **Save draft** to keep it without posting: see
    [Save a draft and post it later](#save-a-draft-and-post-it-later).

![A new expense paid from cash](shot:purchases-expense-new)

| Field | What to enter |
| --- | --- |
| **Paid to** | The supplier you paid. Required. |
| **Receipt number** | The number on their receipt, so you can find it again. If another expense for the same supplier already has it, a note says so as you type, with a link to that expense, so a receipt is not entered twice. It is a warning: you can still save. |
| **Paid from** | The bank, cash or mobile money account the money came from. Required. Under the list you see its balance and what it will be after this payment, for example **Balance ETB 1,250,000.00 · after this payment ETB 950,000.00**; the line turns red when a bank, wallet or cash account would go below zero. Only roles that may see the books or the bank see balances. |
| **Payment method** | How you paid. |
| **Expense no.** | Your own number for the expense. It is filled with the next number in the sequence for the **Payment date**, so it follows the date you pick. Keep it, or type your own when your company allows custom numbers ([Forms and numbering](guide:settings/forms-and-numbering)); if you number from a book, type it. Each number is used once: one already used is said as you type, with the next free number to take instead. The number you see is the number the expense is saved with. |
| **Payment date** | When you paid. Today or earlier. |
| **Category** | The account the line goes to, for example 6400 Vehicle and fuel. An expense, fixed asset or prepayment account, or a balance sheet account such as an accrual, a loan or drawings, as on a bill: see [Which accounts a line can use](guide:purchases/bills#which-accounts-a-line-can-use). |
| **Tax** | The VAT on the line, if the receipt shows VAT. |
| **+ Add withholding** | Adds a line for withholding tax you kept back, in the **Withholding** card under the lines: the **Withholding tax**, what it is **On (before tax)**, the **Rate** and the **Tax withheld**. The amount is worked out from the rate; type the receipt's own amount if it differs. One line for each tax withheld. Together less than the total; none from an exempt supplier. |
| **Withholding receipt number** | In the **Withholding** card once tax is withheld: the number of the receipt you give the supplier. |
| **Attachments** | PDF, PNG, JPEG or WebP, up to 10 MB each. |

An expense has **Category details** and **Item details**, like a bill. A line can be below zero, as on a bill (a
discount on the receipt, a deposit returned), and the totals count it as you type; the total of an expense is above
zero, as it is money paid. See [A line below zero](guide:sales/invoices#a-line-below-zero). A line below zero on
**Withholding tax payable** is the tax you withhold from the supplier: see
[Type it as a line](guide:tax/withholding#type-it-as-a-line). A stock product bought on
an expense comes into the warehouse at the price paid, as on a bill. Editing the expense moves the stock to the new quantity, and voiding it
takes the goods out again. A bundle is sold, not bought: buy its parts instead.

> [!TIP]
> Petty cash works the same way: record each voucher as an expense paid from the petty cash account, with the voucher
> or receipt number. See [Transfers and cash counts](guide:banking/transfers-and-cash-counts) for topping the box up
> and counting it.

## Save a draft and post it later

Use a draft when something is still missing, for example the receipt has not come back from the driver yet, or someone
else checks the expense before it goes into the books.

1. Fill in the form as far as you can, then click **Save draft**. Everything the form checks on posting is checked now
   too, so a draft can be posted later without more changes.
2. The draft opens, marked **Draft**, with the number it will keep. Nothing is in the books yet: no cost is recorded and
   no money leaves the **Paid from** account.
3. To change it, click **Edit draft**, make the changes and click **Save draft** again, or **Save and close** to post
   it in the same step.
4. When it is ready, click **Post** in the bar at the top of its page. It is posted exactly as if you had clicked
   **Save and close** on the form, and keeps its number.

If the expense cannot be posted when you save it (the period is closed, for example), nothing is lost: it is kept as a
draft, and a message at the top of its page says why. Put it right with **Edit draft**, then post it.

An expense above your company's approval limit for purchases (**Bills above** in
[Accounting settings](guide:settings/accounting-settings)) cannot be posted by the person who recorded it. It stays a
draft until someone else who records expenses opens it and clicks **Post**.

A draft that should not be posted at all is voided: click **More**, then **Void**, type the **Reason** in the pop-up
and click **Void expense**. Nothing was posted, so nothing is reversed; the number is kept, marked **Void**.

> [!NOTE]
> If someone else changed the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## What happens in your books

A draft posts nothing. An expense posts when you click **Save and close** or **Save and new**, or **Post** on a draft:

| Account | Debit | Credit |
| --- | --- | --- |
| Each line's account | Amount before VAT | |
| Inventory, for a stock product's line | Amount before VAT | |
| VAT receivable (input VAT) | VAT | |
| Withholding tax payable, when tax was withheld | | Tax withheld |
| The **Paid from** account | | Total paid, less any tax withheld |

For example, diesel for the delivery van, ETB 4,200.00 from TotalEnergies Bole paid in cash, posts ETB 4,200.00 to
6400 Vehicle and fuel and takes ETB 4,200.00 out of 1000 Cash on hand.

VAT goes to **VAT receivable** only when your company is registered for VAT on the payment date. Otherwise the VAT is
part of the cost. Open **What this posts to the books** on the form to see the entry before you save: **Dr Expense or
asset**, **Dr VAT receivable**, **Cr Paid from**.

A foreign-currency expense must be paid from an account in that currency or in your company's currency.

On a saved draft, **What will this do to my books?** shows the entry that **Post** would make today, in plain
words and as debits and credits, without saving anything. See
[See what a draft will post](guide:help/the-assistant#see-what-a-draft-will-post).

## An expense's page

Click an expense's number in the list. It shows who was **Paid to**, the **Date**, **Receipt**, **Paid from**, **Paid
by**, the lines and the **Total paid**, with the journal entry it posted below. With tax withheld, it shows **Tax
withheld** with the receipt number and **Print it** for the withholding certificate; the totals show each withholding
line under the **Subtotal** and end with **Paid to the supplier**. The status is **Paid** (or **Draft** or
**Void**). The bar at the top has **Edit** (or, on a draft, **Post** and **Edit draft**) and a **More** menu
with **Print**, **Change number**, **Fix a mistake** and **Void**, and with tax withheld **Withholding receipt** and
**Enter receipt number** (see [Enter a certificate number later](guide:tax/withholding#enter-a-certificate-number-later)). Beside the expense, a panel shows the total paid, with the tabs
**Activity** (who recorded, edited or voided it, with every earlier version), **Files** and **Tags**. To add a photo of
the receipt, click **Files**, then **Choose files**.

![An expense with its lines and the entry it posted, and the panel beside it](shot:purchases-expense-detail)

## Fix a mistake

| The expense is | What to do |
| --- | --- |
| **Draft** | Click **Edit draft** and change anything. Nothing is in the books yet. |
| Posted, with something wrong on it | Click **Edit**. See [Edit a posted expense](#edit-a-posted-expense). |
| Posted, but it should never have been recorded | Void it. See [Void an expense](#void-an-expense). |

### Edit a posted expense

1. Open the expense and click **Edit**, in the bar at the top or in **More › Fix a mistake**.
2. Change what is wrong: **Paid to**, the **Receipt number**, the **Expense no.**, **Paid from**, **Payment method**, the
   **Payment date**, the **Currency**, the lines, the amounts, the tax or the **Notes**.
3. Type the **Reason for the change**, for example "The receipt says 2,500, not 2,000".
4. Click **Save and close**.

The expense and its entry keep their numbers and show the new figures. An edit is not a reversal: the expenses list,
the ledger, the account's register and the reports show the expense once, as it stands. The version before stays in
its **Activity**, with who changed it, when and why. A posted expense is never turned back into a draft.

### Change the number of a posted expense

A posted expense can take another number, for example the one on your payment voucher.

- To change only the number: click **More**, then **Change number**. Type the new number and why, and click **Save new
  number**. The amounts and the books stay as they are.
- To change it with other things: click **Edit** and type the new number in **Expense no.** with your other changes.

Each number is used once: one that another expense already has is refused while you type it. The number it had stays in
its **Activity**, with who changed it, when and why. A void expense keeps its number. Where your company keeps to the
sequence (Settings, Numbering, with custom numbers off), the number cannot be typed.

### When Evenbooks asks before an edit or a void

Some expenses are already agreed with the bank or sit in closed books. Evenbooks then asks first: when you click
**Edit** or **Void expense**, a box opens that says what the change touches and what happens if you go ahead. Click
**Cancel** to leave everything as it is, or **Yes, edit it** (**Yes, void it**) to go on.

| The expense is | What the box says | If you go ahead |
| --- | --- | --- |
| In a completed bank reconciliation, or its account is reconciled through its date | **This transaction is reconciled**, with the account and the date it is reconciled through | The reconciliation stays. It is marked as changed only if the edit changes the amount, the account or the date on the bank side; a void always marks it. See [Reconcile](guide:banking/reconcile). |
| Matched to a bank statement line | **This transaction is matched to a bank statement** | The line stays matched if the bank side is unchanged. Otherwise, and after a void, it goes back to **To review** on [Bank statements](guide:banking/bank-statements). |
| Dated in a closed period | **This period is closed**, with the date the books are closed through | Only an owner or admin can go ahead. Everyone else sees **Ask an owner or admin** and a **Close** button. See [Close the books](guide:accounting/close-the-books). |

If something changes between opening the expense and saving it (a colleague finishes a reconciliation, say), the same
box opens when you click **Save and close**. **Cancel** keeps everything you typed.

Two things still stop an edit. The **Fix a mistake** pop-up or the message says why:

| Why | What to do |
| --- | --- |
| The VAT return for its period is filed, and the edit changes the expense's VAT or moves it out of that month | The VAT stays as filed. Correct the difference in a later period. An edit that leaves the VAT exactly as it was (the receipt number, the description, the category, another day in the same month) is saved. |
| Its fiscal year is closed and the audit is signed off | Correct it in the next year. |

### Void an expense

For an expense that should never have been recorded, for example one entered twice:

1. Open the expense.
2. Click **More**, then **Void**.
3. In the pop-up, type the **Reason** and click **Void expense**.

> [!WARNING]
> Voiding reverses the expense's entry and cannot be undone. The number is kept, marked **Void**, so the gap in the
> sequence is explained.

## Who can do this

| Action | Who |
| --- | --- |
| Record an expense, or save, change and post a draft | Owner, Admin, Accountant, Bookkeeper. |
| Edit a posted expense, void an expense or a draft | Owner, Admin, Accountant, Bookkeeper, or a custom role with "Edit posted invoices and bills". |
| Edit or void a posted expense dated in a closed period | Owner or Admin, after confirming. |
| See expenses | Also Approver and Viewer. |

## Related

- [Expense claims](guide:purchases/expense-claims)
- [Bills](guide:purchases/bills)
- [Bank statements](guide:banking/bank-statements)
- [Chart of accounts](guide:accounting/chart-of-accounts)
