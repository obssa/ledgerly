---
title: The Tax centre
summary: One page for your VAT, withholding and turnover tax returns: the worksheet, the filing calendar, the returns filed and the tax audit file.
---

The Tax centre is where you prepare and record your tax returns. Every figure on it is read from your books, so there
is nothing to type in: when you post an invoice, a bill or a supplier payment, the Tax centre already shows its tax.

## Open the Tax centre

1. In the sidebar, go to **Tax › Tax centre**.
2. At the top, under the title, choose the return you want to see: **VAT**, **Withholding tax** or **Turnover tax**.

![The Tax centre on the VAT tab, with last month's figures and the return already filed](shot:tax-centre-vat)

> [!TIP]
> Press <kbd>Ctrl</kbd> <kbd>K</kbd> and type "vat" or "withholding" to jump straight to the Tax centre.

## What is on the page

From top to bottom, the Tax centre shows:

| Part | What it shows |
| --- | --- |
| **Report period** | The period of the worksheet. It opens on **Last month**, the month you usually file for. |
| Overdue or due soon notice | A coloured line, for example "1 return overdue. 1 due within ten days. See the filing calendar below." |
| **Before you file** | With the [assistant](guide:help/the-assistant#before-filing-a-tax-return) on, what in the period is worth a look before filing: VAT claimed without the supplier's tax number, sales at 0% or exempt, documents not posted, payments with nothing withheld. Shown only when there is something. |
| **Figures** | The tax for the period: what you owe the tax authority, or the credit you carry forward. |
| By rate and documents | For VAT: the sales and purchases at each rate, then every document one by one, with the journals and bank deposits whose lines carry a tax code. For withholding: the register of payments with tax withheld. |
| **Not explained by a current document** | Manual journals without a tax code, voids and edits that moved a tax account. Shown only when there are any. |
| Filed, or **Record the return as filed** | A green line linking to the return if the period is already filed; otherwise the form to record it as filed. |
| **Filing calendar** | Each month's return, its due date and where it stands. |
| **Tax audit file** | The documents and ledger lines of the period, as CSV files. |
| **Returns filed** | Every return recorded, with its reference, net amount, the amount due and whether it is paid. |

## Choose the period

1. In **Report period**, pick a preset such as **Last month**, **Last quarter** or **This fiscal year**, or choose
   **Custom** and type the **From** and **To** dates.
2. Click **Run report**.

A return covers up to a year. If the period you choose is longer than a year, or ends before it starts, the page says
"A return covers up to a year, ending on or after it starts. Choose another period above." and keeps the
**Report period** filter, so you can pick another. You can only record a return as filed once its period has ended, so
presets that end in the future (such as **This month**) show the figures but not the filing form.

> [!NOTE]
> You can also open any month from the filing calendar: click the month (for example **2026-10**) in the **Period**
> column, and the worksheet opens on that month.

## How the worksheet is built

Evenbooks reads what the tax accounts moved in the period:

- **VAT**: VAT payable (output VAT) for your sales, and VAT receivable (input VAT) for your purchases.
- **Withholding tax**: Withholding tax payable, for the tax you withheld from suppliers.
- **Turnover tax**: its own payable account, for sales taxed at a turnover tax rate.

Entries that settled an earlier return are left out, so a payment to the tax authority never appears as tax of the
period. Under the figures, each document that carried tax is listed and links to the invoice, cash sale, bill or
expense, so you can check any amount. A manual journal whose lines carry a tax code is listed with them as a
**Journal**, at its rate (see [Tax on a journal line](guide:accounting/journal-entries#tax-on-a-journal-line)), and a
bank deposit whose other money carries a tax code as a **Bank deposit**, under its DEP number (see
[Tax on a deposit line](guide:banking/bank-deposits#tax-on-a-deposit-line)); a reversed one comes to nothing. Anything else that moved a tax account without a document behind it (a journal without
a tax code, a voided document, an edit) is listed under **Not explained by a current document**: it is part of the
figures, so look at it before you file.

Documents marked **Out of scope of tax** never appear on a return.

## Filter the worksheet

Click **Filter** under the period to narrow the lists of documents (the figures and the rates stay the whole return's):

- **Documents**: **Sales only** or **Purchases only** hides the other list.
- **Rate**: the documents at one rate, each with its amount at that rate. With **Documents** on both, the rate on both
  sides. Clicking a rate's amount does the same.
- **Name or TIN**: the documents whose customer's or supplier's name or TIN holds what you type.
- **Number**: one document by its whole number, or by the supplier's reference.

For example, with **Sales only** and **Abebe** in **Name or TIN**, the sales list shows Abebe Trading's invoice INV-0012
(taxable 1,000.00, VAT 150.00) and ends with **Total of the documents shown**: 1,000.00, 150.00 and 1,150.00. On the
withholding worksheet, **Name or TIN** and **Number** (the certificate) narrow the payments with tax withheld.

The filters are in the page's address. **Download CSV**, **Download Excel** and **Print or save as PDF** at the top
give the worksheet as shown: the figures, the rates, and the documents the filter keeps, each list with its total.

## The returns filed

The **Returns filed** table lists every return you have recorded: **Return**, **Period**, **Filed**, **Reference**,
**Net**, **Due** and **Paid**. **Return** names the kind: **VAT**, **Withholding** or **Turnover tax**. **Net** is
the tax of the period alone; **Due** is what you pay the tax authority for it, after any VAT credit brought forward
(see [VAT](guide:tax/vat)). A green date in **Paid** means the return is settled; **Not yet** means you still need to
record the payment. Click the return's name to open it.

## Turnover tax

The **Turnover tax** tab shows a worksheet only for a company that has a turnover tax (TOT) rate. Without one, it says
"This company has no turnover tax. If your country has one, add a TOT rate in Tax rates (your tax adviser confirms the
rate)." **Tax rates** links to [the Tax rates page](#tax-rates).

## Tax rates

**Tax › Tax rates** lists the rates your documents and payments use: **Code**, **Name**, **Kind**, **Rate**, **From**
and **Until**. Your country pack installed the statutory ones.

To add a rate (owner, admin, accountant, or a custom role with **Tax: manage tax rates**):

1. Under **Add a rate**, type the **Code** (letters, digits and _; saved in capitals, for example TOT2) and the **Name**.
2. Choose the **Kind**, type the **Rate (%)** (for example 2) and the day it **Takes effect on**.
3. Click **Add rate**.

A rate is never changed. When the law changes, add the same code again from the day the new rate takes effect:
documents of earlier days keep the old rate. The same code cannot be added twice from the same day. Each rate added is
recorded in the audit log. Have your tax adviser confirm the rate before you add it.

## The tax audit file

When the tax authority or an auditor asks for your records, download them from the **Tax audit file** card:

1. Set the **Report period** to the period they asked for and click **Run report**.
2. In **Tax audit file**, click **Download the documents** for every document of the period, or **Download the ledger
   lines** for every line posted in the period.

The files are CSV, which opens in any spreadsheet program, and Amharic names display correctly. Each download is
recorded in the audit log, with who downloaded it and for which period.

![The Tax audit file card with its two download buttons](shot:tax-audit-file)

## Who can use the Tax centre

| Role | What they can do |
| --- | --- |
| Owner, admin, accountant | See the worksheets and returns, record returns as filed and record their payment. |
| Viewer | See the worksheets, the calendar and the returns filed. |
| Custom role | What it was given: **Tax: see worksheets and returns** and **Tax: file and settle returns**. |
| Bookkeeper, sales, purchasing, approver | No access: the page says "Not available in the demo, or for your role." |

## Related

- [VAT](guide:tax/vat)
- [Withholding tax](guide:tax/withholding)
- [Tax calendar and reminders](guide:tax/tax-calendar-and-reminders)
- [Team and roles](guide:settings/team-and-roles)
