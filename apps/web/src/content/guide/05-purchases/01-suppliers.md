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
currency. A supplier you owe in another currency shows that amount under it as well.

Every page that shows what you owe a supplier reads the same three figures from their open items:

| Figure | What it is |
| --- | --- |
| **We owe** (small type) | What is still open on their posted bills, and on amounts a journal entry put on their account as owed |
| **Not applied** | What is waiting to be used: supplier credits, advances and payments not applied to a bill, and credits a journal entry put on their account |
| The main figure | **We owe** less **Not applied**. It is below zero when more is waiting than you owe |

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
| **Email**, **Phone**, **Website** | How to reach them. The phone takes the dialling code of the supplier's country. |
| **Address** | **Address**, **Address line 2**, **City**, **Region**, **Postal code** and **Country**. |
| **Terms** | How long you have to pay, for example Net 30. It sets the due date on their bills. |
| **Bill currency** | Leave as **The company's currency** unless they bill you in another currency, for example USD. |
| **Default account for their bills** | What their bills are for, for example 6300 Telephone and internet. New bill lines start with it. It lists the accounts a bill line can use (see [Which accounts a line can use](guide:purchases/bills#which-accounts-a-line-can-use)), and Inventory, but no income account. Choose **None: choose on each bill** if it varies. What you owe the supplier goes to Accounts payable on its own, so you never choose that here. |
| **Tax ID (TIN)** | Their tax number. It decides the withholding rate suggested when you pay them. |
| **Exempt from withholding tax** | Tick only when the supplier has given you an exemption certificate. |
| **Exemption certificate** | The certificate's number or description. Without one, withholding is deducted when the bill is paid. |
| **Notes** | Anything your team should know about this supplier. Notes stay inside Evenbooks; they are not printed on anything sent to the supplier. |
| **Bank**, **Account name**, **Account number** | Optional. The supplier's own bank account, used on the bank payment file and on cheques. |
| **Mobile money**, **Wallet number** | Optional. For example telebirr or M-PESA, and the wallet's phone number. |

> [!IMPORTANT]
> A change to **Bank details for paying them** is recorded in the audit log with the old and new details. When you make a bank
> payment file, suppliers whose details changed in the last 30 days are flagged, so you can call them on a number you
> already had before money goes to a new account.

## A supplier's page

Click a supplier's name in the list. Their page shows:

- **We owe on open bills**: the open balance, with any foreign-currency amounts listed under it. When something is not
  applied, the label reads **We owe, less what is not applied**, and **We owe**, **Not applied** and **Use credits**
  show under the figure. **Overdue** shows what is past its due date.
- **Statement**: what you owed before a period, every bill and payment in it, and what you owe at the end. See
  [Supplier statements](guide:purchases/supplier-statements).
- **New bill**: starts a bill (shown while the supplier is active).
- **Pay**: opens **Pay bills** with this supplier already chosen (shown while a bill of theirs is open, even when
  credits cover it).
- **Recent bills**: their latest posted bills, each with what is still due.
- **Supplier details**: the same form as above. Change anything and click **Save supplier**.

![A supplier's page, with what is owed, recent bills and the supplier's details](shot:purchases-supplier-detail)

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
