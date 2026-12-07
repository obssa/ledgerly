---
title: Import your lists
summary: Bring in your chart of accounts, bank and cash accounts, customers, suppliers and products from a spreadsheet.
---

Your lists are the names your books use: accounts, bank and cash accounts, customers, suppliers, and products and
services. Bring them in before any balances, because the balances name them. Importing a list posts nothing to the
books; it only adds the records, exactly as if you had typed each one into its form.

## Before you start

- Read [Before you import](guide:moving-your-books/before-you-import) for the order and who can import what.
- Have each list as an Excel or CSV file. See [Import templates and file formats](guide:moving-your-books/import-templates).

## Import a list

The steps are the same for every list.

1. Go to **Settings › Import**.
2. Under **What to import**, click the tab, for example **Chart of accounts**.
3. Under **Excel or CSV file**, choose your file. Or paste the lines, heading line first, into the box below it.
4. Click **Check**. Nothing is kept yet.
5. If the message says rows need a fix, read the table (**Row**, **Name**, **What to fix**), correct your file, choose
   it again and click **Check** again.
6. When the message says all rows are fine, click **Import**. The message then says how many were added.

![The Import page on the Chart of accounts tab, with the file box, the Check and Import buttons and the columns read](shot:moving-your-books-import-accounts)

> [!IMPORTANT]
> One refused row and nothing is added. This keeps your lists whole: fix the rows the check lists and import the
> whole file again.

## Chart of accounts

Import your own account list when your old system's codes matter to you, or when your company began with its own
chart. Evenbooks keeps the accounts it needs to post invoices, bills, tax and stock; your file adds the rest.

| Column | Required | What to enter |
| --- | --- | --- |
| **Code** | Required | The account's number, unique in the chart, such as `6550` |
| **Name** | Required | The account's name |
| **Type** | Required | `asset`, `liability`, `equity`, `income` or `expense` |
| **Kind** | Optional | For income: `sales` or `other_income`. For expenses: `operating`, `cogs`, `depreciation`, `finance_cost` or `income_tax` |
| **Parent** | Optional | The code of the account it sits under. The parent must be listed above it in the file, or already be in the chart. A sub-account takes its parent's kind: leave **Kind** empty, or give the parent's |

The words other systems use for types are understood: `Revenue` and `Sales` are income, `Capital` is equity, `Costs`
is expense. So are many of their account types and groups: `Other current assets` becomes an asset, `Fixed assets` an
asset of kind fixed asset, `Long term liabilities` a loan, `Cost of goods sold` and `Direct expenses` cost of sales,
`Duties & taxes` tax payable.

Some rows of another system's chart belong elsewhere in Evenbooks. They are not refused: they are set aside and listed
under **Left out of the chart**, with why and where each goes.

| Row in the old chart | Where it goes in Evenbooks |
| --- | --- |
| A bank account, bank overdraft or cash in hand | Open it under Banking, or import it on **Bank and cash accounts** |
| Accounts receivable, sundry debtors | Evenbooks keeps one receivable, from invoices. Debtors are imported as customers |
| Accounts payable, sundry creditors | Evenbooks keeps one payable, from bills. Creditors are imported as suppliers |
| Stock in hand | Stock comes from the products and their opening quantities |
| A suspense account | Clear it in the old books first |

A row that is imported as an ordinary asset at the top of the chart but looks like a bank account (a bank or wallet
name such as CBE or telebirr, "bank", "savings", "current account", or a long account number) is listed under **These
look like bank, wallet or cash accounts**. It is still imported. Take it out of the file and import it on **Bank and
cash accounts** instead, or, once imported, open it in the chart and choose **This is a bank, wallet or cash account**
(see [Bank and cash accounts](guide:banking/bank-and-cash-accounts#opened-in-the-chart-by-mistake)).

What happens to rows whose code is already in the chart:

- **Same code and same name**: skipped, and named in the result as already in the chart. Running the import twice is
  safe.
- **Same code, different name**: refused, for example "Code 6100 is Rent expense in your chart: re-code that account
  first, or use another code." Skipping it would leave your account out, and later imports that name the code would
  post to the other account. Re-code one of them in the [chart of accounts](guide:accounting/chart-of-accounts) or
  change the code in your file.

## Bank and cash accounts

Every bank account, cash box and mobile money wallet you use, with its details. Their balances are not imported here:
they come from the opening balances.

| Column | Required | What to enter |
| --- | --- | --- |
| **Name** | Required | The account's name, as it shows under Banking |
| **Kind** | Required | `bank`, `cash` or `mobile money` (also read: `current`, `savings`, `petty cash`, `cash box`, `wallet`) |
| **Currency** | Optional | Three letters; empty for the company's own |
| **Bank name** | Optional | For a bank account, such as Commercial Bank of Ethiopia |
| **Account number** | Optional | For a bank account, as on the statement |
| **Branch** | Optional | For a bank account |
| **Provider** | Optional | For mobile money, such as Telebirr or M-PESA |
| **Wallet number** | Optional | For mobile money: the wallet's phone number |
| **Float** | Optional | For a cash box kept at a fixed amount |
| **Sub-account of** | Optional | For a sub-account, such as savings under the current account: the name or code of its main account, of the same kind. List the main account above it in the file, or open it first |

An account whose name is already open (or appears twice in the file) is skipped and named in the result. Each account
takes its code as under Banking: the next free one in its kind's range, or, for a sub-account, the code beside its main
account's (1100, then 11001, 11002). A sub-account is kept in its main account's currency.

## Customers

| Column | Required | What to enter |
| --- | --- | --- |
| **Name** | Required | The customer's name, as it will show on invoices |
| **TIN** | Optional | The customer's tax number (10 digits in Ethiopia) |
| **Email** | Optional | Where invoices and statements are sent |
| **Phone** | Optional | `0911 000 000`, or `+251 911 000 000` with the country code |
| **Payment terms days** | Optional | Days to pay, such as `30` |
| **Credit limit** | Optional | In the company's currency; a warning shows when an invoice goes over it |
| **Address**, **City**, **Region** | Optional | Street or area, city, region or state |
| **Currency** | Optional | Three letters, such as `USD`; empty for the company's own |
| **Notes** | Optional | Anything to remember about them |

**Website**, **Address line 2**, **Postal code** and **Country** (its two-letter code or its English name, such as `KE`
or `Kenya`) are read too, if your file has them.

## Suppliers

The same as customers, without the credit limit:

| Column | Required | What to enter |
| --- | --- | --- |
| **Name** | Required | The supplier's name |
| **TIN** | Optional | The supplier's tax number |
| **Email**, **Phone** | Optional | How to reach them |
| **Payment terms days** | Optional | Days you have to pay them |
| **Address**, **City** | Optional | Where they are |
| **Currency** | Optional | Three letters; empty for the company's own |
| **Notes** | Optional | Anything to remember |

`Vendor` and `Vendor name` are read as **Name**.

## Products and services

| Column | Required | What to enter |
| --- | --- | --- |
| **Name** | Required | The product or service as it shows on invoices |
| **Code** | Optional | Your item code (SKU), unique |
| **Type** | Optional | `inventory`, `non inventory` or `service`. Empty means service |
| **Unit** | Optional | Such as `kg`, `bag`, `hour`, `piece` |
| **Price** | Optional | Selling price, before tax |
| **Cost** | Optional | Purchase price, before tax |
| **Reorder point** | Optional | The stock level that puts it on the reorder list |

`Stock` and `Inventory part` are read as inventory; `Non-stock` as non inventory. Only inventory items carry stock,
so give every item you count on the shelf the type `inventory` before you import its stock on hand.

> [!TIP]
> Products imported here have no quantity yet. Their opening quantities come in on the **Stock on hand** tab. See
> [Import balances and open items](guide:moving-your-books/import-balances-and-open-items#stock-on-hand).

## Related

- [Import templates and file formats](guide:moving-your-books/import-templates)
- [Import balances and open items](guide:moving-your-books/import-balances-and-open-items)
- [Chart of accounts](guide:accounting/chart-of-accounts)
- [Customers](guide:sales/customers)
