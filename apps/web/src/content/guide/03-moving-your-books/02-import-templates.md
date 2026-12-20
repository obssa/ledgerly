---
title: Import templates and file formats
summary: Download a ready-made Excel or CSV template, or bring your own file, and learn how amounts, dates and columns are read.
---

Every import starts from a spreadsheet: an Excel workbook (.xlsx) or a CSV file. You can start from the template
Evenbooks gives you for each import, or use the file your old system exported as it is. This page explains both, and
how Evenbooks reads columns, amounts and dates.

## Download a template

1. Go to **Settings › Import**.
2. Under **What to import**, click the tab for what you are bringing in, for example **Customers**.
3. In the card **The file**, click **Download Excel template** or **Download CSV template**.

![The File card on the Import page, with the two template buttons and the list of columns read](shot:moving-your-books-template-card)

The file is named after the import, for example `evenbooks-customers-template.xlsx`. It holds no company data, only
the column headings and a few sample rows.

To fill it:

1. Open the template in Excel or another spreadsheet program.
2. Replace the sample rows with your own. Keep the first line, the column headings, as it is.
3. Leave an optional column empty, or delete it, if you do not use it.
4. Save the file, keeping the same format (.xlsx or .csv).
5. Back on the same tab, choose the file under **Excel or CSV file** and click **Check**.

> [!TIP]
> Use the Excel template where you can. Its second sheet, **How to fill**, lists every column with whether it is
> required, how it is written, what goes in it and an example. Its text columns keep TINs, phone numbers and codes
> exactly as typed, so a TIN such as `0012345678` keeps its leading zeros.

## Use your own file instead

You do not have to use the template. Evenbooks reads:

- **An Excel workbook (.xlsx).** Only the first sheet is read. Formulas are not run: each cell gives the value Excel
  last saved.
- **A CSV file (.csv or .txt).** Comma-separated or semicolon-separated; the separator is worked out from the first
  line. Save from Excel with **File › Save as › CSV UTF-8** so Amharic names come through correctly.
- **Pasted lines.** Copy the rows, including the heading line, and paste them into **Or paste the lines (the first line
  names the columns)**.

The older Excel format (.xls) is not read: open it and save it as .xlsx or CSV first.

## Columns and headings

The first line of the file names the columns. The card **The file** lists, for the tab you are on, every column
Evenbooks reads, each marked `*` (required) or `(optional)`, with a short note on what goes in it.

- Headings are matched without regard to capitals, spaces or hyphens: `Payment terms days`, `payment_terms_days` and
  `Payment-Terms-Days` are the same column.
- The common names other systems export are read too. For customers, for example, `Customer name`, `Display name` or
  `Company name` are read as **Name**; `Mobile` or `Telephone` as **Phone**; `VAT number` or `Tax number` as **TIN**.
  For the chart of accounts, `Account number` or `Nominal code` is read as **Code**, and `Account type` or `Category`
  as **Type**.
- Columns Evenbooks does not read are left out. After a check, the result names them ("Columns not read: …"), so you
  can see whether a column you need was missed because of its heading.
- If a required column cannot be found, the check names the columns the first line must have and opens **Match your
  columns**.

### Match your columns

After a check, **Match your columns** lists each column of your file with what Evenbooks reads it as, for example
**Cust Name** read as **Customer (or Supplier)**. Change any that are wrong, or choose **Not read** to leave a column
out, then click **Check** again. Your file stays chosen, so you do not need to choose it again. Your file itself is not
changed: the matching applies to this import only.

## How values are read

| Kind of value | How to write it | Examples |
| --- | --- | --- |
| Amount | Up to 2 decimals. Thousands separators and spaces are allowed. | `12500`, `12,500.50` |
| Date | Year, month, day (always read this way), or in your date format with `/`, `.` or `-`. An Excel date cell is fine. | `2026-09-15`, `15/09/2026` |
| Whole number | Digits only | `30`, `120` |
| Text | As it should appear | `Sheger Grand Hotel` |
| Currency | Three letters; leave empty for the company's own | `ETB`, `USD` |

The templates write their sample dates in your company's date format (**Settings › Company**, **Date format**). Under
**Dates in this file are written**, choose **Day first**, **Month first** or **Year first** if a file uses another
format than your setting, for example a file from a supplier abroad: `06/15/2026` is read as 15 June only when
**Month first** is chosen. A company on the Ethiopian calendar writes dates in that calendar. A full company backup
always uses `2026-09-15`, because it is meant for machines to read.

Payment terms written the way other systems write them are understood: `Net 30` and `30 days` become 30, and
`Due on receipt` becomes 0.

## Limits

- Up to **2,000 rows** below the heading line in one file.
- A CSV file of up to **900 KB**, or an Excel workbook of up to **5 MB**. Split a larger list into two files.
- A journals file holds at most **500 journals**.
- The check lists up to 100 rows that need a fix. Correct those and check again to see whether more follow.

## Read the result of a check

After **Check**, a message at the top of the form says what happened:

- **All rows are fine.** For example "All 48 rows are fine. Import them to add the customers." Nothing has been kept
  yet: click **Import** to add them.
- **Some rows need a fix.** For example "3 of 48 rows need a fix; nothing was kept (this was a check)." A table lists
  each **Row** (the line number in your file, counting the heading as line 1), the **Name**, and **What to fix**.
  Correct the file and check again.
- **Rows already there.** Accounts already in the chart and bank accounts already open are skipped and named, so an
  import can safely be run twice.

> [!NOTE]
> Bank statements are not imported here: each bank or wallet account imports its own statement, with its own
> template. See [Bank statements](guide:banking/bank-statements).

## Related

- [Before you import](guide:moving-your-books/before-you-import)
- [Import your lists](guide:moving-your-books/import-your-lists)
- [Import balances and open items](guide:moving-your-books/import-balances-and-open-items)
