---
title: Customers
summary: Add the people and businesses you sell to, set their terms and credit limit, and see what each one owes.
---

A customer is anyone you sell to: a hotel that buys every month, a café that pays on 15 days, an importer abroad who
pays in dollars. Every quote, order, invoice, cash sale and payment in **Sales** belongs to a customer, so add them
first. In the demo company you will see Sheger Grand Hotel, Tomoca Café Bole, Ethio Retail Supermarkets, Addis
Conference Centre and Hamburg Kaffee Import GmbH.

## Before you start

- If you are moving from another system, you can bring every customer in at once: see
  [Import your lists](guide:moving-your-books/import-your-lists).
- Set up the payment terms you use (for example Net 15, Net 30, Due on receipt) in
  [Sales settings](guide:settings/sales-settings), so you can choose them on each customer.

## The customer list

Go to **Sales › Customers**. The list shows each customer's **Name**, **TIN**, **Terms**, **Credit limit** and what they
**Owes**, in your company's currency: their open invoices, less anything of theirs that is not applied yet. A
customer who owes in another currency shows that amount in small type under the total.

- Type part of a name or a TIN in **Search by name or TIN** and click **Search**.
- Tick **Include archived** to see customers you have archived as well.

![The customer list with five customers, their terms, credit limits and what each one owes](shot:sales-customers-list)

### One balance: Owes, Not applied and the net figure

Every page that shows what a customer owes reads the same three figures from their open items:

| Figure | What it is |
| --- | --- |
| **Owes** | What is still open on their posted invoices, and on amounts a journal entry put on their account as owed |
| **Not applied** | What they have that is waiting to be used: credit notes, payments not applied to an invoice, and credits a journal entry put on their account |
| The main figure | **Owes** less **Not applied**. It is below zero when more is waiting than they owe |

When nothing is waiting, only the main figure shows. When something is, **Owes** and **Not applied** show in small type
under it, with **Use credits**: it opens **Receive a payment** for that customer, where the credit is applied to an
invoice (see [Payments received](guide:sales/payments-received#use-a-credit)). The customer list, the customer's page,
the credit limit, the statements and the AR ageing all agree, because they all read these figures.

## Add a customer

1. Go to **Sales › Customers** and click **+ New customer**.
2. Under **Name and contact**, type the customer's **Name**. It is the only box you must fill in; everything else can
   wait until you need it.
3. Under **Billing address**, enter the address as it should print on invoices.
4. Under **Delivery address**, leave **Same as billing address** ticked when their goods go to the same place. Untick
   it to enter another address, for example a warehouse.
5. Under **Terms and currency**, choose their payment terms and, if you want one, a credit limit.
6. Under **Tax**, enter their **Tax ID (TIN)**. If the customer does not pay VAT, tick **Exempt from VAT** and note the
   certificate in **Reason for the exemption**.
7. Click **Add customer**. The customer's page opens.

![The new customer form with the name and contact, address, terms and tax sections](shot:sales-customer-new)

| Field | What to enter |
| --- | --- |
| **Name** | The name to print on invoices, for example "Sheger Grand Hotel". Required. |
| **Email** | Where invoices, statements and reminders are sent. Without it, you can still print or share by WhatsApp. |
| **Phone** | The customer's number. The country code follows the country you choose below. WhatsApp messages go to this number. |
| **Website** | Optional, for example `example.com`. |
| **Terms** | The payment terms that set the due date on their invoices, for example Net 30. |
| **Credit limit** | The most they should owe you. Empty means no limit. Going over it warns; it does not block. |
| **Invoice currency** | Leave on **The company's currency** (ETB) unless the customer is billed in another currency, such as USD. |
| **Price list** | Shown when you have price lists. Choose one, and products on their invoices take that list's prices. **None** uses each product's own price. |
| **Billing address** | **Address**, **Address line 2**, **City**, **Region**, **Postal code** and **Country**. A new customer starts with your company's country. |
| **Delivery address** | Where their goods go. **Same as billing address** is ticked to begin with. Untick it and enter the other address. When shipping is turned on in **Customize**, **Ship to** on a new invoice, quote or sales order for them starts with it. Tick it again to go back to the billing address. |
| **Tax ID (TIN)** | The customer's taxpayer identification number. It prints on invoices and statements. |
| **Exempt from VAT** | Tick for a customer with a VAT exemption, and give the reason or certificate number. |
| **Notes** | Anything your team should know about this customer. Notes stay inside Evenbooks; they are not printed on anything sent to the customer. |

> [!NOTE]
> For a customer **Exempt from VAT**, new lines on their invoices, quotes, sales orders and cash sales start on
> **VAT exempt** instead of the standard rate, and the form shows the reason under **Customer**. You can still choose
> another rate on any line. This applies while your company is registered for VAT; see
> [Accounting settings](guide:settings/accounting-settings).

> [!TIP]
> You do not have to leave an invoice to add a new customer. In the **Customer** list of any sales form, choose
> **+ Add new**, fill in the short form and carry on.

## A customer's page

Click a customer's name in the list to open their page.

![A customer's page with the balance, recent invoices and the customer details](shot:sales-customer-detail)

- **Balance** shows what they owe on open invoices. When something of theirs is not applied, the label reads
  **Owes, less what is not applied**, and **Owes**, **Not applied** and **Use credits** show under the figure. If any of
  it is past its due date, **Overdue** shows how much. If they owe in another currency, the page shows that amount too.
  When the balance is over the credit limit, the limit is shown with **: over the limit**.
- **Recent invoices** lists their latest posted invoices with what is still due and a status such as **Paid**,
  **Due in 12 days** or **Overdue 5 days**.
- **Customer details** is the same form as above. Change what you need and click **Save customer**.

The buttons at the top start new work with this customer already chosen:

- **New invoice** opens a new invoice for them.
- **Receive payment** opens the payment form with their open invoices.
- **Statement** opens their statement. See [Statements and reminders](guide:sales/statements-and-reminders).

## Credit limits

A credit limit is a warning, never a block. When you save or approve an invoice that would take the customer over their
limit, the invoice still saves and posts, and its page shows a message with what the customer would owe and their
limit. For example, Sheger Grand Hotel has a limit of ETB 120,000.00: an invoice that takes what it owes to
ETB 130,000.00 shows the warning. What counts is the same figure as on the customer's page: everything they owe on
posted invoices, in ETB at each invoice's own rate, less what they have that is not applied, plus the invoice you are
looking at if it is not posted yet. A customer with more waiting than they owe counts as owing that much less, so an
advance of ETB 20,000.00 leaves room for ETB 20,000.00 more before the warning.

## Archive a customer

When you stop selling to a customer, archive them rather than leave them in every list.

1. Open the customer's page.
2. Click **Archive customer**.

An archived customer leaves the lists and the forms, and keeps every invoice, payment and record. To bring them back,
tick **Include archived** on the list, open the customer and click **Restore customer**. Customers are never deleted,
so their history stays complete.

## Who can do what

| Role | Customers |
| --- | --- |
| Owner, Admin, Accountant, Bookkeeper | See, add, change and archive customers. |
| Sales, Purchasing | See and add customers. They cannot change or archive one. |
| Approver, Viewer | Cannot open the customer list. |

If your role cannot change a customer, the details show read-only with the note "Only an accountant, bookkeeper, owner
or admin can change a customer." Roles are set in [Team and roles](guide:settings/team-and-roles).

## Related

- [Create and send invoices](guide:sales/invoices)
- [Payments received](guide:sales/payments-received)
- [Price lists](guide:inventory/price-lists)
- [Receivables and payables reports](guide:reports/receivables-and-payables)
