---
title: Forms and numbering
summary: Choose the fields your sales and purchase forms show, the columns of the bank deposit and journal entry, add custom fields, and decide how each kind of document is numbered.
---

**Settings › Forms** keeps your forms as simple as your business needs. Turn on only the fields you use (a discount, a
deposit, shipping details), add up to three fields of your own, and choose how invoices, quotes, orders and the other
documents are numbered.

## Before you start

- Only an **owner** or **admin** can change these settings. Everyone else can read them.
- Changes apply to **new** documents. Documents already saved keep their fields and numbers.

## Choose the fields on your forms

The **Customize forms** table lists the optional fields. Tick a field under **Sales forms** (invoices, quotes and cash
sales) or **Purchase forms** (bills, expenses and orders to suppliers) to show it there. A dash means the field does not
apply to that side.

![The Customize forms table with the optional fields for sales and purchase forms](shot:settings-forms)

| Field | What it adds |
| --- | --- |
| **Service date on each line** | A date on each line, for when the service was given or the goods supplied. |
| **SKU on each line** | The product's SKU beside its name. |
| **Shipping (ship to, ship via, date, tracking no.)** | Sales only. Where and how the goods go. |
| **Cc and Bcc on emails** | Sales only. Copy other people when you email a document. |
| **Message on statement** | Sales only. A line that appears on the customer's statement. |
| **Discount** | Sales only. A discount on the document. |
| **Deposit** | Sales only. A deposit the customer has paid towards the invoice. |
| **Tags** | Tags for analysis. See [Tags](guide:accounting/tags). |
| **Attachments** | Files attached to the document, such as a signed delivery note. |
| **Income account on each line (otherwise the product's)** | Sales only. Choose the income account per line instead of using the product's. |

### Track classes and locations

If you report by branch or department, set how they are recorded on documents:

- **Track classes** and **Track locations**: **Off**, **On each line (usual)** or **One for the whole transaction**.
  - **On each line**: every line of an invoice, bill, expense, quote or order has its own **Class** and **Location**,
    in columns of the line, so one sale for two departments is split correctly. **Class for every line…** and
    **Location for every line…**, beside **+ Add line**, put one choice on every line at once. New lines start on the
    last choice made there.
  - **One for the whole transaction**: one choice at the top of the form, used for all its lines.

Documents saved before you changed this keep their values: a line without its own class or location takes the one of
its document, on screen, on the PDF and in reports. Companies that used **One for the whole transaction** before
December 2026 were moved to **On each line**; switch back here if you prefer it.

The classes and locations themselves are listed under **Settings › Tracking**. See
[Tracking](guide:settings/tracking).

### Columns on the bank deposit and journal entry

A bank deposit and a journal entry have no sales or purchase side, so they have a small table of their own,
**Bank deposit and journal entry**. Each line of these two forms can carry a **Class**, a **Location** and a
**Project**, and all three start ticked.

- Untick a column under **Bank deposit** or **Journal entry** to take it off that form. The other form keeps its own
  choice.
- A column that is off is not asked, and nothing is saved in it. A deposit or journal saved before keeps what it has
  until someone edits it: the edit is saved the way the form is now.
- A column shows only when there is something to choose: at least one class, location or project under
  **Settings › Tracking**.
- **Import lines** on a journal entry does not read a **Class**, **Location** or **Project** column of the file while
  that column is off, and says so in its note.

**Customize this form**, in the title row of a bank deposit or a journal entry, opens this table. It is for these two
forms only: a recurring journal keeps all three columns.

### Add custom fields

Under **Custom fields** you can add up to three fields of your own, such as a PO number or crop year.

1. Type the **Field 1 name**, for example "Crop year".
2. Tick where it appears: **Sales**, **Purchases**, or both.
3. Tick **Print on the document** if customers or suppliers should see it on the printed document.
4. Repeat for **Field 2 name** and **Field 3 name** if you need them.

To remove a custom field, clear its name.

### Save

Click **Save form content**. The bar at the foot of the screen says **Saved. New invoices and bills show these fields.**

## Numbering

Every kind of document has its own numbering: invoices, credit notes, cash sales, quotes, sales orders, bills (our
reference), supplier credits, purchase orders and expenses. Each is a row in the **Numbering** card, saved on its own.

![The Numbering card with a row for each kind of document and its next number](shot:settings-numbering)

| Column | What to choose |
| --- | --- |
| **Numbers** | **Automatic**: the next number in the sequence is given when a document is saved. **From a printed book**: you type each number from a pre-printed, authority-approved invoice book. |
| **Prefix** | The letters before the number. The defaults are INV- for invoices, CN- for credit notes, SR- for cash sales, QT- for quotes, SO- for sales orders, BILL- for bills, VC- for supplier credits, PO- for purchase orders and EXP- for expenses. |
| **Date in it** | **Month and year** (the default), **Fiscal year** or **No date**. |
| **Digits** | How many digits the counter has, from 1 to 8. With 4, the first number ends in 0001. |
| **Typed by hand** | Ticked, a person may type their own number on a document instead of the next one. Each number can be used only once. |

Under the document's name, **Next** shows the number the next document will get. As you change a row, **Will look
like** shows the new format before you save it.

### Change how a document is numbered

1. Find the document's row, for example **Invoices**.
2. Change the **Numbers**, **Prefix**, **Date in it**, **Digits** or **Typed by hand**.
3. Click **Save** on that row.

The row confirms **Saved. The next number will be** followed by the next number.

### How the date part works

For an invoice dated 4 December 2026 with the prefix INV- and 4 digits:

- **Month and year**: INV-12-2026-0001. The month and year are the document's own, in the Ethiopian calendar for a
  company that uses it. The counter goes back to 1 each fiscal year.
- **Fiscal year**: INV-2027-0001, for a fiscal year from July 2026 to June 2027. The year is the one the fiscal year
  ends in, and the counter goes back to 1 each fiscal year.
- **No date**: INV-0001, one counter that never restarts.

### Bills

A bill's number on screen is the supplier's own invoice number, typed as its **Bill no.** Evenbooks also gives each bill
a reference of its own in the background, always automatic, which is why the bill row shows **Automatic** and
**Bill no. is the supplier's**.

> [!NOTE]
> A document gets its number when it is saved. If a saved draft is deleted later, its number is not reused and leaves a
> gap. The counter is never set by hand: it always moves on to the next unused number, skipping any number already
> typed by hand.

## What is recorded

Changes to form content and numbering are recorded in the [audit log](guide:settings/audit-log).

## Related

- [Tracking](guide:settings/tracking)
- [Sales settings](guide:settings/sales-settings)
- [Invoices](guide:sales/invoices)
- [Bills](guide:purchases/bills)
