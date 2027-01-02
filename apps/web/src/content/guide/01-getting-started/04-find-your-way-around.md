---
title: Find your way around
summary: The main menu, the tabs of each section, the search, finding a record by its number, the New menu, the company switcher and your own menu.
---

Every page in Evenbooks has the same frame: the main menu down the left side, a bar across the top, and under it the
tabs of the section you are working in. Once you know these, you can reach any page in two clicks, or with the
keyboard alone.

## The main menu

On a laptop or a larger screen, the main menu is a narrow dark strip on the left. Each section has an icon with its
name under it:

| Section | What is in it |
| --- | --- |
| **Overview** | Where the business stands today. See [The overview](guide:getting-started/the-overview). |
| **Sales** | Customers, quotes, sales orders, invoices, cash sales, payments received, credit notes, refunds and statements; delivery notes too, once switched on in **Settings › Sales**. |
| **Purchases** | Suppliers, requisitions, purchase orders, goods received, bills, supplier credits, payments made, expenses and expense claims. |
| **Banking** | Bank, cash and mobile money accounts, bank rules and post-dated cheques. |
| **Inventory** | Products and services, price lists, stock on hand, bins, stock counts, batches and the bin card. |
| **Projects** | Projects and timesheets. |
| **Accounting** | The chart of accounts, journal entries, fixed assets, leases, revaluation, opening balances, closing the books, tags and budgets. |
| **Tax** | The tax centre, withholding, tax rates, tax depreciation and e-invoicing. |
| **Reports** | Financial statements, ledgers, ageing, cash forecast and saved reports. |
| **Settings** | At the foot of the strip: the company, accounting, sales, forms, tracking, plan, team, sign-in security, import and the audit log. |

Anything marked **Soon**, such as **Payroll**, is still to come.

### Open a page from the menu

1. Point at a section in the menu. A card slides out beside it with the section's pages. The pages you use every day
   are listed first; the rest are under **More**.
2. Click the page you want.

Clicking the section's name itself opens its first page, for example **Sales** opens **Customers**.

![The main menu with the Sales card open beside it, listing the Sales pages](shot:getting-started-menu-card)

> [!TIP]
> With the keyboard: move to a section with <kbd>Tab</kbd>, press <kbd>→</kbd> or <kbd>Space</kbd> to open its card,
> move through the pages with <kbd>↑</kbd> and <kbd>↓</kbd>, press <kbd>Enter</kbd> to open one and <kbd>Esc</kbd> to
> close the card.

## Tabs and the breadcrumb

Under the top bar, the pages of the section you are in are shown as tabs. From **Invoices** you can go straight to
**Payments received** or **Credit notes** without going back to the menu. When there are more tabs than fit, arrows
appear at the ends of the row.

Above each page's title, the breadcrumb says where you are, for example **Sales › Invoices**. On a page deeper down,
such as one invoice, the part before is a link back to the list.

## Search or jump to any page

The search box in the top bar opens any page or form by name, finds a record by its number, and finds customers,
suppliers and products.

1. Click **Search or jump to…**, or press <kbd>Ctrl</kbd> <kbd>K</kbd> (<kbd>⌘</kbd> <kbd>K</kbd> on a Mac) on any page.
2. Type a few letters: "trial", "vat", "new bill", a customer's name, or a number such as "INV-0012".
3. Move through the results with <kbd>↑</kbd> and <kbd>↓</kbd> and press <kbd>Enter</kbd>, or click a result.

Before you type, the box suggests the pages people open most. As you type, it lists the records that carry a number
you typed (see [Find by number](#find-by-number)), matching pages, the forms that create something (**New invoice**,
**New bill**) and four searches: **Find customers**, **Find suppliers**, **Find products** and **Search the journal**,
each opening that list already filtered by what you typed. Press <kbd>Esc</kbd> to close the box.

![The search box open with "invoice" typed and the matching pages and forms listed](shot:getting-started-search)

## Find by number

A number is often all you have: the one on a supplier's statement, a customer's payment slip or a line of the bank
statement. There are two ways to find the record that carries it: the search in the top bar, from any page, and the
search box at the top of each list.

### From the search in the top bar

1. Press <kbd>Ctrl</kbd> <kbd>K</kbd> (<kbd>⌘</kbd> <kbd>K</kbd> on a Mac) on any page, or click **Search or jump to…**.
2. Type the number, for example "INV-0012", "R-100", "DEP-3" or "TRF-2".
3. A moment after you stop typing, the records that carry it are listed first, each with what it is, the customer or
   supplier and its date: **INV-0012**, with **Invoice · Sheger Grand Hotel** and the invoice's date beside it. Press
   <kbd>Enter</kbd> or click one to open it.

| You type | It finds |
| --- | --- |
| The whole number, capitals or not: "inv-0012" | Invoice INV-0012, and nothing else |
| Only the figure: "12" or "0012" | Every record whose number ends in 12: INV-0012, QT-0012, DEP-12 and TRF-12, but not INV-0112 |
| A supplier's bill number: "R-100" | The bill they numbered R-100, shown as **R-100 (our BILL-0007)** |
| The number on a receipt, a supplier's credit note or a customer's order: "R-7781" | The expense, supplier credit, invoice, quote or order that carries it, with **their no. R-7781** beside its name |
| A payment's reference or cheque number: "FT26311", "000123" | The payment received or made, or the refund |
| "DEP-3" or "TRF-2" | Deposit 3 or transfer 2 |
| A deposit slip's number: "SLIP-31" | The deposit made with that slip |
| A journal number: "JV-1809-001" | That manual journal entry |
| A requisition's number: "PR-0004" | That purchase requisition, when it is yours or you approve or order |

So a record is found by either of its numbers: the one your company gave it, or the one someone else wrote on it. Type
the whole of their number: its figure alone ("7781") does not find it, because two suppliers can both use the same
figure.

Part of a number is not the number: "INV-00" finds nothing. At most 10 records are listed; when more carry the number,
the search says so, and typing more of it narrows them down. You are shown only what your role may open: someone who
may not see bills is never shown a bill, so someone in sales finds no bills, purchase orders or expenses. It works
whether or not your company has the assistant switched on.

### From a list's search box

Every list of documents and payments has a search box under its dates, named for what it finds there, for example
**Number, PO no. or customer** on **Invoices**.

1. Type all or part of a number, a reference or a name: "0012", "PO-77" or "sheger".
2. Click **Find**. The list shows only what matches, in the period chosen above it, and its pages keep the search.
3. Click **Show all** to clear the search. The period stays as it was.

Capitals do not matter, and part of any of them is enough: on **Bills**, "r-10" finds the bills numbered R-100 and
R-101. What you type is only text, so "5%" finds a reference with "5%" in it.

| List | Its search box finds |
| --- | --- |
| **Invoices**, **Quotes**, **Sales orders** | The number, the customer's PO number, the customer's name |
| **Cash sales** | The number, the till slip or transaction number, the customer's name |
| **Credit notes** | The number, the customer's name, the number of the invoice it corrects |
| **Payments received** | The payment's reference or cheque number, the number of an invoice it paid, the customer's name |
| **Bills** | The supplier's bill number, ours, the supplier's name |
| **Supplier credits** | Our number, the supplier's credit note number, either number of the bill it corrects, the supplier's name |
| **Purchase orders** | The number, the supplier's reference, the supplier's name |
| **Purchase requisitions** | The number, what it is for, the supplier, the name of who asked |
| **Expenses** | The number, the receipt number, the supplier's name |
| **Payments made** | The payment's reference or cheque number, either number of a bill it paid, the supplier's name |
| **Journal entries** | The memo or the journal number |
| **Deposits** | The deposit's number, "DEP-3" or "3", the slip number, the memo |
| **Transfers** | The transfer's number, "TRF-2" or "2", the memo, the name of either account |

A search only reads: nothing is changed by finding a record.

## Get help on any page

Click **Help** in the top bar, or press <kbd>?</kbd>, to open the assistant beside the page you are on. It says what
the page is for, lists what you can do there, and answers a question typed in your own words from this guide. A
question typed in the search box also gets its answer there. See [The assistant](guide:help/the-assistant).

## Create anything with New

The green **New** button in the top bar is a shortcut to every form.

1. Click **New**, or press <kbd>N</kbd> on any page (when you are not typing in a field).
2. Pick what to create. The four used most are large tiles at the top: **Invoice**, **Payment received**, **Bill** and
   **Expense**. The rest are grouped under **Sales**, **Purchases** and **Accounting**.

Opening a form creates nothing: the document is saved only when you save it on the form.

![The New menu with the four most used forms as tiles and the others grouped by area](shot:getting-started-new-menu)

## Entering a record

A form that adds or changes a record fills the window from edge to edge: a new invoice, bill, expense, quote, order or
credit note, a payment received or made, a refund, a journal entry, a deposit or transfer, an expense claim, a new
customer, supplier, product or project, a stock count, a reconciliation or an import. The side menu and the section's
tabs are hidden while it is open, and only the bar at the top stays: your company, the search, **Help**, **New** and
your own menu. They come back the moment you leave the form.

The form's title stays in view under the top bar while you scroll, and says what you are working on: **New invoice
INV-0042**, **New bill** with the supplier's bill number, **Journal entry JE-0107**, with **Draft** beside a document
not yet approved. The number is the one in the form, so when you type another the title follows. On a new customer,
supplier, product or project, the title shows the name as you type it. On a phone the title moves up with the form, to
leave the screen to the fields.

On a wide screen, a long form uses the width: a new customer's or supplier's **Name and contact** sit beside the
**Billing address**, and the other parts two by two under them.

The red **Close** button leaves the form. It is the last button in the form's title, after **Customize this form**
where a form has it, so it stays in view while you scroll. On a phone it is on the left of the save bar at the foot of
the screen instead, because there the title moves up with the form. Each form has this one Close, and no separate
Cancel. Close goes back to the page you opened the form from: the list as you left it, with its filters, or the
customer, supplier or record you started from. A form opened from another form goes back to that form. Opened from a
link or a bookmark, it goes to the list, or to the record you were changing. Nothing is lost: what you typed is kept as
a draft in this browser, so opening the form again brings it back.

The save bar is fixed to the foot of the window, so its buttons are always in view however long the form is:

- On the left, the total (and **Close**, on a phone).
- On the right, the buttons, the same three on every form that enters a document, a payment or a transfer:
  - **Save draft** keeps it to finish later. Nothing is in your books until it is saved in full.
  - **Save and new** saves it and opens an empty form of the same kind. A line at the top of the new form says what
    was saved, for example "Saved INV-0007.", with **Open it** beside it.
  - **Save and close** saves it and opens what was saved. It is the main button: <kbd>Ctrl</kbd> <kbd>Enter</kbd>
    presses it.

What saving does depends on the form. An invoice, bill, expense, cash sale, journal or deposit is posted. A payment or
a transfer is recorded. A quote is marked as sent, a sales order confirmed, a purchase order issued, a requisition
submitted. When saving does more than post, a short line beside the buttons says so, for example "Saving sends it for
approval." If the posting is refused (the period is closed, for example), nothing is lost: it is kept as a draft, and a
message says why.

A form that changes a posted document has **Save and close** alone. A form that belongs to one other document, such
as a credit note or a refund, has no **Save and new**.

A record you change on its own page, such as a customer or a product, and the **Settings** pages keep the menus.
Each settings form has its save button at its foot, and the button stays in view while you scroll the form.

## Typing amounts

Amounts and quantities show thousands separators as you type: type 1234567.5 and the field shows 1,234,567.5. When
you leave an amount field it shows two decimals, 1,234,567.50. Quantities and hours keep the decimals you typed, and
exchange rates and percentages stay exactly as you type them. A comma is always a thousands separator: type a point
for decimals. Amounts already saved show the same way when you open a document to edit it.

### Which currency an amount is in

Every amount names its currency, also when your company uses only one:

- **In a field you type in**, the code stands inside the field, before the figure: ETB 1,250.00. On a document in
  another currency it is that document's code, and on a bank or cash account kept in another currency, the account's.
- **In a table**, the column's heading names it: **Amount (ETB)**, **Debit (ETB)**, **Unit price (USD)**. Where the
  rows of a list can be in different currencies, each amount carries its own code instead.
- **On a total**, the code stands before the figure: **Total banked ETB 12,400.00**.
- **On a page whose figures are all in one currency** (fixed assets, leases, a project, the tax centre), one line
  under the title says so: *Amounts in ETB*.

## Long names and descriptions

Nothing on a form scrolls sideways. A line's description, and every memo, note and reason, wraps onto a new line when
it reaches the edge of its box and grows downward as you type, so you read all of it at once. A message box grows the
same way, up to about twenty lines, and then scrolls inside itself.

Lists on a document's lines (account, product, tax) fill their column. A name too long for it is cut short; point at
the list, or open it, to read it in full.

- **Class, project and location** are columns of each line, after **Tax**, so a line is always one row. A long
  description wraps and its box grows downward; it never pushes the line wider. When a window is too narrow for every
  column, each line shows as a card of its labelled fields instead, as on a phone. To give every line the same class or
  location, choose it in **Class for every line…** or **Location for every line…**, beside **+ Add line**.
- **When the columns still do not fit** across the window, for example a bill with many columns on a laptop, or with
  the assistant open beside the form, each line is shown as a card: its fields side by side, as many as fit, each with
  its name above it, and the description across the card. It goes back to a table as soon as there is room again. On a
  phone the lines are always cards.

## Pop-ups

A pop-up that holds a list of lines, such as **Receive goods**, **Record a delivery**, **Landed cost** or **Write off a
bad debt**, opens almost as wide as the window. A short one, such as a confirmation or **+ Add new** on a list, stays
small in the middle of the screen. Either one closes with **Esc** or **Cancel**, and the page behind it stays as it
was.

## Switch company

The company you are working in is named at the top left of the bar, with its currency under the name.

1. Click the company's name, then **Switch company**. The same button is in your own menu at the top right, and the
   search finds it.
2. The **Choose a company** page lists every company you belong to. Click **Open** on the one you want, or anywhere
   on its card.

The page shows **Opening** and the company's name while its books load. Then its overview opens and a short note at
the top says **Now working in** with the name; you stay signed in. The company opens on a fresh page, so nothing of
the company before stays on screen: a form you left half filled there is not carried over, and what you typed in it is
kept for when you go back to that company. To stay where you were, click **Back to** and the company's name at the top
of the page.

With only one company the menu has no **Switch company**: it says this is your only company. To add one, click
**+ Add a company** (see [Set up your company](guide:getting-started/set-up-your-company#add-another-company)). In the
shared demo the menu says instead that adding a company needs your own account.

A link to a record of another company (in an email, or from a colleague) opens a page that says it isn't in this
company. When you belong to more than one, it offers **Switch company**, so you can open the right one.

## See all your companies

The **Choose a company** page is also the place to see how all your companies are doing: for an accountant or
bookkeeper who looks after several businesses, or an owner with more than one company. It opens after you sign in, and
from **Switch company** at any time.

- The company open in this browser comes first, marked **Working here now**, with **Continue**. Before one is open,
  the one this browser opened last is marked **Last opened here**.
- Each card shows the company's country and currency and **Your role** there.
- Under it, once its books have been read, either **Nothing needs attention** or how many notices are **urgent** and
  how many are **to look at**. Click **See what needs attention** for the first three: a bank account not reconciled
  for weeks, a tax return due, unusual entries waiting for review, customers to chase, cash running short. Point at a
  notice to read why it is shown; click it to open that company at the page where it is dealt with.
- With more than six companies, a search box finds one by name, currency or your role. Press the arrow keys to move
  between companies and **Enter** to open one.
- Archived companies are in the closed **Archived** group at the end, read-only: you can still open, read and export
  their books.
- **Add a company** is the last card.

What each company shows follows your role in it: where your role does not include reports, the card says so; a
company that has switched the assistant off shows no notices; one that asks for an authenticator app says so. Nothing
is changed on this page.

## One company at a time in a browser

A browser works in one company at a time: all its tabs, and the installed app on the same computer, share it. When you
switch company in one tab, any other tab still showing the company before is paused, so nothing typed there can be
saved into the wrong books. The paused tab says which company the browser is in now, and offers two buttons:

- **Continue in** the company the browser is in now: the tab opens that company's overview.
- **Switch the browser back to** the company the tab was showing: every tab is then in that company, and any other
  tab still showing the other one is paused in its turn.

What you typed in a paused tab is kept with its company's unfinished forms, so it is there again when you go back to
that company. To work in two companies side by side, open the second one in another browser, or in a private window
of the same browser.

## Your own menu

Click your name or initials at the top right for:

- **Switch company**, when you belong to more than one: the **Choose a company** page.
- **Sign-in security**: your password, authenticator app and signed-in devices.
- **Company settings**: the company's profile and settings.
- **User guide**: this guide, in a new tab.
- **Help and support**: the guide's answers, who in your company can help, and how to contact support (see
  [Troubleshooting](guide:help/troubleshooting#still-stuck)).
- **Install the app**: put Evenbooks on your home screen or desktop (see
  [Install the app](guide:getting-started/install-the-app)). Not shown inside the installed app.
- **My reports**: what you sent with **Report an issue**, and what support did about it.
- **Sign out**.

## On a phone or tablet

On a smaller screen the main menu folds away. Tap the menu button at the top left to open it from the side. Each section
is a row: tap its name to open its first page, or the arrow beside it to show its pages. The company switcher is at the
top of this menu. Tap outside the menu, or press <kbd>Esc</kbd>, to close it.

To open Evenbooks from your home screen like any other app, install it: tap the install icon at the top of the page (see
[Install the app](guide:getting-started/install-the-app)).

## Notices at the top of the page

Sometimes a line appears above the page's title for the whole company, for example when the free trial ends within a
week, a payment for Evenbooks is overdue, or the books are read-only. See
[Plan and billing](guide:settings/plan-and-billing).

## Related

- [The overview](guide:getting-started/the-overview)
- [Keyboard shortcuts](guide:help/keyboard-shortcuts)
- [Company profile](guide:settings/company-profile)
