---
title: Bank statements
summary: Import the statement from your bank or wallet, or fill in the template, then match, categorise or exclude each line.
---

Your bank's statement is the bank's side of the story. Importing it into Evenbooks lets you check every line against
your books: a payment you recorded is **matched**, a charge only the bank knew about is **categorised** (which posts
it), and a line that does not belong is **excluded**. Once every line is reviewed, reconciling the account is quick.
See [Reconcile](guide:banking/reconcile).

Statements work the same for bank accounts, mobile money wallets and cash accounts.

## Before you start

- Record the payments, receipts and expenses you know about first, so the statement lines have something to match.
- Have the statement as a file. Most banks let you download it from internet banking.

## Get the statement file

Evenbooks reads the statement in whatever form your bank gives it:

- a **CSV** or **Excel** export;
- the **PDF** from internet banking (a real PDF, not a scan or a photo);
- an **OFX**, **QFX**, **MT940** or **camt.053** file.

The file must be smaller than 900 KB and have at most 5,000 lines. For a long period, export one month at a time.

Banks name their columns differently. Evenbooks finds the header row and reads each column by its meaning: a date, a
description, and either one amount (negative for money out) or separate money-out and money-in columns, with a
reference and a running balance when there are any. Lines above the header (the bank's letterhead, the account number)
and lines without an amount (balance brought forward, totals) are skipped.

## Import a statement

1. Go to **Banking › Bank and cash** and open the account.
2. Click the **Statement lines** tab.
3. Under **Import a statement** at the foot of the page, choose the **Statement file**.
4. Click **Import statement**.

Evenbooks says how many lines it imported, and the dates they run from and to. Lines it has already imported are
skipped, so importing an overlapping statement adds only the new lines. The file itself is not kept.

If a line's date or amount cannot be read, or a line is dated after today, nothing is imported: Evenbooks names the
rows to correct (up to 20 at a time). Correct them in the file and import it again.

![Import a statement, with the links to the template](shot:banking-statement-import)

> [!TIP]
> No file? Open **Or paste the lines** and paste the statement's lines, with the header row, straight from a
> spreadsheet or an email.

## The statement template

If your bank gives no export you can use, or your wallet statement comes as a text message, fill in our template.
Under **Import a statement**, click **Excel** or **CSV** beside "No export from the bank? Fill in our template".

The workbook's first sheet is the one you fill in; the second sheet, **How to fill**, explains each column and where
to import the file. Keep the first line (the column names) as it is, replace the sample rows with your own, and import
the file on the account's **Statement lines** tab, as above. There is no separate check step: the file is imported
straight away, or refused as a whole with the rows to correct. Rows without an amount are skipped.

| Column | Required | What goes in it |
| --- | --- | --- |
| **Date** | Required | The day on the bank statement, for example 2026-11-02. An Excel date is fine. |
| **Description** | Required | The statement's words for the line. |
| **Reference** | Optional | The bank's reference, for example the FT number. |
| **Money in** | Optional | Money received. Or use one Amount column, negative for money out. |
| **Money out** | Optional | Money paid out. |
| **Balance** | Optional | The balance after the line, to check the statement. |

Amounts are written like 12500 or 12,500.50.

## Review the statement lines

The **Statement lines** tab has five views: **To review**, **Matched**, **Categorised**, **Excluded** and **All**, each
with its count. Each line shows its **Date**, **What the bank says** (with the reference under it), the **Amount**
(money in in green), its **Status** and, on the right, what you can do with it.

![The bank account's statement lines to review, with suggested matches](shot:banking-statement-lines)

For each line **To review**, do one of the following.

### Match it to an entry in your books

If something in your books on this account has the same amount within a week of the line, it is offered as a button:
**Match to Payment made**, with its number, date and who it was for, and how many days apart it is. Click the right one.

If nothing is offered, the line says "Nothing in the books for this amount within a week." Record the payment or
expense first (with the right account and amount), then come back, or categorise the line.

### Categorise it

For a line only the bank knew about, such as a service charge, SMS alert fee or interest:

1. Open **Categorise** under the line.
2. Choose the **Account**, for example 6600 Bank charges and payment fees.
3. Check the **Memo**. It starts with the bank's words.
4. If your company uses classes, choose a **Class**.
5. Click **Post**.

On a foreign-currency account, a **Rate** field appears; leave it empty for the day's rate.

Click **Make a rule for lines like this** to have Evenbooks suggest the same account next time. See
[Bank rules](guide:banking/bank-rules). When a rule fits a line, it is shown at the top with **Categorise by the
rule**, and **Apply the rules** above the list categorises every line a rule fits in one go.

When no rule fits but you have categorised lines like it before, the line may say **Lines like this went to 6300
Telephone and internet · all 3 before**. Click **Use 6300** to post it there, or **Make this a rule** to start a rule
from it. See [Suggestions from your books](guide:help/the-assistant#on-a-bank-statement).

### Split it over several accounts

When one line covers several things, open **Split over several accounts**. Choose an **Account**, **Amount** and
**Memo** for each part; click **+ Add a part** for more. Evenbooks shows what is still to share out; when "The parts add
up to the line", click **Post the split**.

### Exclude it

For a line that should stay out of your books, such as a duplicate or a line that belongs to another account, open
**Exclude**, type **Why it stays out of the books** and click **Exclude**.

### Undo

On a matched, categorised or excluded line, type why and click **Undo**. Undoing a categorised line reverses the entry
it made, on the line's own date.

Some lines ask you to confirm first. A pop-up says what the undo touches. Click **Yes, undo it** to go ahead or
**Cancel** to leave the line as it is:

- **A categorised line in a completed reconciliation.** The entry is reversed and the line comes off the
  reconciliation. The reconciliation is kept and lists the line under its changes.
- **A categorised line dated in a closed period.** Only an owner or admin can undo it. The books are opened for the
  undo and closed again, and both steps are recorded in the audit log.

A line that was matched to a payment, an expense or a transfer and is now in a completed reconciliation stays as it
is. To correct it, edit or void that transaction (you are asked to confirm), or undo the reconciliation.

![Statement lines already categorised, with the entries they posted](shot:banking-statement-categorised)

## What happens in your books

| You | What posts |
| --- | --- |
| Import a statement | Nothing. The lines wait for review. |
| Match a line | Nothing new: the line is tied to the entry already in your books. |
| Categorise money out | **Dr** the account you chose, **Cr** the money account. |
| Categorise money in | **Dr** the money account, **Cr** the account you chose. |
| Split a line | One entry, with a line for each part. |
| Exclude a line | Nothing. |

For example, the demo bank statement's "SERVICE CHARGE MONTHLY" of ETB 25.00 is categorised to bank charges: it posts
ETB 25.00 to Bank charges and payment fees and takes ETB 25.00 out of 1100 Bank account.

> [!NOTE]
> You cannot categorise to Accounts receivable, Accounts payable, Inventory, Opening balance equity or Retained
> earnings: those accounts are kept by documents. A customer's transfer or a payment to a supplier is recorded as a
> payment received or made (so the invoice or bill is settled), and then the statement line is matched to it.

## Who can do this

Owners, admins, accountants and bookkeepers import statements and review their lines. Viewers see the lines and how
many possible matches each one has, but cannot change them.

## Related

- [Bank rules](guide:banking/bank-rules)
- [Reconcile](guide:banking/reconcile)
- [Payments received](guide:sales/payments-received)
- [Pay suppliers](guide:purchases/pay-suppliers)
