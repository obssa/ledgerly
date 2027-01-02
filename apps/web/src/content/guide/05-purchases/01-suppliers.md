---
title: Suppliers
summary: Add the businesses you buy from, with their TIN, payment terms and bank details, and see what you owe each one.
---

A supplier is anyone you buy from: the cooperative that sells you green coffee, the telephone company, the printer
who makes your bags. Every bill, expense, purchase order and payment made names a supplier, so add them first. The
supplier record also tells Evenbooks how to treat withholding tax and where the money goes when you pay.

## Before you start

- Have the supplier's **TIN** to hand if they have one. Without a TIN, withholding tax is suggested at the higher rate
  (30% in Ethiopia instead of 3%). See [Withholding](guide:tax/withholding).
- If you have many suppliers in another system, import them instead of typing them one by one:
  [Import your lists](guide:moving-your-books/import-your-lists).

## The supplier list

Go to **Purchases › Suppliers**. The list shows each supplier's **Name**, **TIN**, **Terms** and **We owe**: what is
still unpaid on their posted bills, less anything of yours with them that is not applied yet, in your company's
currency. A supplier with something open in another currency shows it under the total as well, in that currency,
with how many bills are open in it. **USD 950.00 · 2** means two bills are open in dollars, and USD 950.00 is what they
come to, less anything of yours with them in dollars that is not applied yet. An amount a journal entry put on their
account counts as a bill here.

Every page that shows what you owe a supplier reads the same three figures from their open items:

| Figure | What it is |
| --- | --- |
| **We owe** (small type) | What is still open on their posted bills, and on amounts a journal entry put on their account as owed |
| **Not applied** | What is waiting to be used: supplier credits, advances and payments not applied to a bill, and credits a journal entry put on their account |
| The main figure | **We owe** less **Not applied**. When more is waiting than you owe, it reads as your advance, for example **2,000.00 advance**, never as a minus |

When nothing is waiting, only the main figure shows. When something is, the two parts show under it with **Use
credits**, which opens **Pay bills** for that supplier (see [Pay suppliers](guide:purchases/pay-suppliers#use-a-credit)).
A payment that was recorded by a journal entry shows here as **Not applied** until it is applied to the bill: see
[A payment recorded by journal entry](guide:accounting/journal-entries#a-payment-recorded-by-journal-entry).

- Type in **Search by name or TIN** and click **Search** to find one.
- Tick **Include archived** to see suppliers you have archived.

![The supplier list with Abyssinia Coffee's suppliers and what is owed to each](shot:purchases-suppliers-list)

## Add a supplier

1. Go to **Purchases › Suppliers** and click **+ New supplier**.
2. Under **Name and contact**, type the supplier's **Name**. It is the only box you must fill in; everything else can
   wait until you need it.
3. Under **Address**, enter where they are. **Country** starts as your company's country.
4. Under **Terms and currency**, choose how long you have to pay and what their bills are usually for.
5. Under **Tax**, enter their **Tax ID (TIN)**. If the supplier has a withholding exemption certificate, tick
   **Exempt from withholding tax** and type the certificate in **Exemption certificate**.
6. To pay this supplier from a bank payment file or by mobile money, click **Bank details for paying them** to open
   it, and enter their account or wallet. The section is marked **Optional**: leave it closed for a supplier you pay
   in cash or by card.
7. Click **Add supplier**. The supplier's page opens.

![The new supplier form](shot:purchases-supplier-new)

| Field | What to enter |
| --- | --- |
| **Name** | The supplier's name as it appears on their invoices. Required. |
| **Email**, **Phone**, **Website** | How to reach them. Type the phone as you dial it: the dialling code of the supplier's country is added when you leave the field. The grey code is only an example: left empty, the supplier has no phone. |
| **Address** | **Address**, **Address line 2**, **City**, **Region**, **Postal code** and **Country**. |
| **Terms** | How long you have to pay, for example Net 30. It sets the due date on their bills. |
| **Bill currency** | Leave as **The company's currency** unless they bill you in another currency, for example USD. |
| **Default account for their bills** | What their bills are for, for example 6300 Telephone and internet. New bill lines start with it. It lists the accounts a bill line can use (see [Which accounts a line can use](guide:purchases/bills#which-accounts-a-line-can-use)), and Inventory, but no income account. Choose **None: choose on each bill** if it varies. What you owe the supplier goes to Accounts payable on its own, so you never choose that here. |
| **Tax ID (TIN)** | Their tax number. It decides the withholding rate suggested when you pay them. |
| **Exempt from withholding tax** | Tick only when the supplier has given you an exemption certificate. |
| **Exemption certificate** | The certificate's number or description. Without one, withholding is suggested on the supplier's bills, expenses and payments. |
| **Notes** | Anything your team should know about this supplier. Notes stay inside Evenbooks; they are not printed on anything sent to the supplier. |
| **Bank**, **Account name**, **Account number** | Optional. The supplier's own bank account, used on the bank payment file and on cheques. |
| **Mobile money**, **Wallet number** | Optional. For example telebirr or M-PESA, and the wallet's phone number. |

> [!IMPORTANT]
> A change to **Bank details for paying them** is recorded in the audit log with the old and new details. When you make a bank
> payment file, suppliers whose details changed in the last 30 days are flagged, so you can call them on a number you
> already had before money goes to a new account.

## A supplier's page

Click a supplier's name in the list. Their page shows:

- **We owe on open bills**: the open balance, in your company's currency. When something is not applied, the label
  reads **We owe, less what is not applied**, and **We owe**, **Not applied** and **Use credits** show under the
  figure. **Overdue** shows what is past its due date. When something is open in another currency, **Open in each
  currency** lists every currency on its own row (see below).
- **Statement**: what you owed before a period, every bill and payment in it, and what you owe at the end. See
  [Supplier statements](guide:purchases/supplier-statements).
- **New bill**: starts a bill with this supplier already chosen (shown to a role that may enter bills, while the
  supplier is active).
- **Pay**: opens **Pay bills** with this supplier already chosen (shown to a role that may pay suppliers, while a bill
  of theirs is open, even when credits cover it).
- **Recent bills**: their latest posted bills, each with what is still due.
- **Open purchase orders**: the orders you have issued to them, until they are **Billed** or cancelled (see below).
- **Supplier details**: the same form as above. Change anything and click **Save supplier**.

![A supplier's page, with what is owed, recent bills and the supplier's details](shot:purchases-supplier-detail)

### Open in more than one currency

The main figure is all of it in your company's currency, each bill at its own rate. When you also owe the supplier
something in another currency, or have a credit or an advance with them in it, the **Balance** card adds **Open in
each currency**: one row for each currency, your company's own first, saying what is open in it and how many. For
example **USD · 2 bills, USD 1,000.00, less USD 50.00 not applied**: two dollar bills are open for USD 1,000.00, and
USD 50.00 of yours with them (a supplier credit or an advance) is waiting to be used. Each row has two buttons:

- **Pay in USD** opens **Pay bills** for the supplier with USD chosen, so the form lists their dollar bills. It shows
  only to a role that may pay suppliers.
- **See them** opens **Purchases › Bills** with only this supplier's open bills in USD. The list says so above it,
  for example **Open bills of Ethio Telecom in USD**. Click **Show all** to see every bill again.

When nothing is open in your company's currency but something is in another, the card says so first, for example
"Nothing open in ETB. Open in USD: 2 bills, USD 1,000.00." That way a supplier you owe only in dollars never looks
settled. An amount a journal entry put on their account in that currency counts as well, for example **1 bill and
1 amount owed by journal**; **See them** lists the bills.

### Open purchase orders

When you have issued purchase orders to the supplier, **Open purchase orders** shows under **Balance**, one row for
each currency, for example **1 purchase order, USD 400.00**. Click it to open **Purchases › Purchase orders** with only
this supplier's, in that currency. An order counts once it is **Issued**, at its whole amount, until it is **Billed**
or cancelled; drafts do not count. Orders are not part of what you owe: nothing is owed until their bills come in.

## Archive or restore a supplier

When you stop buying from a supplier, archive them so they leave the lists and the choices on new bills.

1. Open the supplier's page.
2. Click **Archive supplier** at the top right.

Their bills, payments and history are all kept. To bring them back, tick **Include archived** on the list, open the
supplier and click **Restore supplier**.

> [!NOTE]
> Nothing posts to your books when you add, change or archive a supplier. The books change only when you approve a
> bill, record an expense or pay.

## Staff who claim expenses

When a member of your team makes an [expense claim](guide:purchases/expense-claims) for the first time, Evenbooks
makes a supplier record in their name. That is how their claim is paid like any other bill. You will see these people
in the supplier list too.

## Who can do this

| Role | What they can do |
| --- | --- |
| Owner, Admin, Accountant, Bookkeeper | Add, change, archive and restore suppliers. |
| Sales, Purchasing | See suppliers and add new ones, but not change or archive them. |
| Approver, Viewer | No supplier list. They see the supplier's name on the bills and payments their role can open. |

If you cannot change a supplier, the form is read-only and the page says "Only an accountant, bookkeeper, owner or
admin can change a supplier."

## Related

- [Bills](guide:purchases/bills)
- [Pay suppliers](guide:purchases/pay-suppliers)
- [Withholding](guide:tax/withholding)
- [Supplier statements](guide:purchases/supplier-statements)
