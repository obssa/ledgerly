---
title: Chart of accounts
summary: See every account with its balance, add accounts, rename and re-code them, group them and archive the ones you no longer use.
---

The chart of accounts is the list of every account your books post to: your bank and cash, what customers owe you,
your sales, rent, salaries and so on. Each account has a code, a name, a type and, often, a kind. Every company starts
with a chart built on IFRS for SMEs with the accounts Ethiopian businesses need, and you can shape it to fit your
business.

Your bank, wallet and cash accounts are in the chart too, but they are opened under **Banking and cash**, where they
get their bank details, statements and reconciliation. The chart leads you there: see
[Bank, wallet and cash accounts](#bank-wallet-and-cash-accounts). **Banking and cash** at the top of the chart opens it.

## Open the chart

Go to **Accounting › Chart of accounts**. The accounts are grouped in the order of the financial statements:
**Assets**, **Liabilities**, **Equity**, **Income** and **Expenses**. Each group is a table:

| Column | What it shows |
| --- | --- |
| **Code** | The account's number. Accounts are listed in code order, each indented under the account it sits under |
| **Account** | The name. Click it to open the account. A **System** badge marks the accounts the books post to on their own; **Can pay bills** marks those [offered when you pay suppliers](#accounts-that-can-pay-bills) |
| **Kind** | What the account is used for within its type, such as Fixed asset, Accrual, Sales or Cost of sales |
| **Balance** | The balance today, shown the way people read it: a loan of ETB 5,000.00 reads 5,000.00, not -5,000.00 |

If you use other currencies, **In its own currency** shows the balance of an account kept in another currency, with
that currency (such as USD 2,500.00), and the **Balance** column names yours. See
[Accounts kept in another currency](guide:accounting/currencies-and-revaluation#accounts-kept-in-another-currency).

![The chart of accounts, grouped by type, with codes, kinds and balances](shot:accounting-chart-of-accounts)

To see archived accounts too, click **Show archived** at the top. **Hide archived** puts the list back.

### Needs attention

When an account sits where the books cannot count it with its main account, a **Needs attention** note at the top of
the chart lists it, says what is wrong and what to do. Nothing is wrong with its entries; it only needs a better place.
You may see:

- **A sub-account under an account that is read on its own**, such as Accounts receivable, Accounts payable,
  Inventory, VAT payable or receivable, Withholding tax payable or receivable, Undeposited funds, Retained earnings or
  Opening balance equity. Invoices, bills, the ageing reports, the tax returns and stock valuation read those accounts
  by themselves, so a sub-account under one of them is left out. Open it and choose another place in **Under** (the top
  of the chart, or another main account). If it holds a balance that belongs to a supplier or a customer, move the
  balance instead: see [Move a balance to Accounts payable or receivable](#move-a-balance-to-accounts-payable-or-receivable).
- **A sub-account whose kind is not its main account's** and that could not be changed for you: a system account, a
  bank, wallet or cash account, an account kept by its documents (receivable, payable, inventory), or one with entries
  made as another kind under a bank account. Move it to the top of the chart or under a main account it fits.
- **An account more than four levels deep**: move it, or the account above it, higher up.

The same note shows on the account's own page.

### Move a balance to Accounts payable or receivable

Older books sometimes kept one supplier's or customer's money in a sub-account under Accounts payable or Accounts
receivable, such as **20001 Global CARS dealers**. A payment posted there does not reach the supplier's account, so
their bills still show as unpaid. Moving the balance puts it on their account, where it can be applied.

1. In the **Needs attention** note, click **Move to Accounts payable** (or **Move to Accounts receivable**) beside the
   sub-account. The same button is on the account's own page and in the
   [payables and receivables check](guide:reports/receivables-and-payables#payables-and-receivables-check).
2. Choose the **Supplier** (or **Customer**) the balance belongs to. When the sub-account is named after one, it is
   chosen for you.
3. Check the **Date** and the **Amount**. The amount starts as the whole balance; type less to move part of it.
4. Change the **Memo** if you wish, read the note under the form, and click **Move to Accounts payable**.

It posts one journal entry: the amount leaves the sub-account and goes on that supplier's account under Accounts
payable. A balance that was a payment shows there as **Not applied**, and the page offers **Apply it to a bill**, which
opens **Pay bills** with the credit listed under **Credits available**. Once the sub-account holds nothing, **Archive**
and its code is offered too.

> [!NOTE]
> The move needs a role that posts journal entries. Where journals over an amount need approval, a larger move waits
> for approval like any other journal. A sub-account of another kind than its main account, or one kept in another
> currency, is not moved this way: the page says why.

## Types and kinds

The **type** decides where an account appears in the reports. The **kind** refines it, and some features look for an
account of a particular kind (the fixed asset register, for example, offers only fixed asset accounts).

| Type | Kinds | Examples from the standard chart |
| --- | --- | --- |
| Assets | Fixed asset, Contra asset, Prepayment, Deposit, Tax receivable | 1500 Property, plant and equipment; 1590 Accumulated depreciation; 1400 Prepaid expenses |
| Liabilities | Accrual, Loan, Deferred income, Tax payable, Payroll | 2100 Accrued expenses; 2500 Loans payable; 2300 VAT payable (output VAT) |
| Equity | Capital, Drawings, Reserve | 3000 Share capital; 3300 Owner's drawings |
| Income | Sales, Other income, Contra income | 4000 Sales; 4900 Other income |
| Expenses | Operating, Cost of sales, Depreciation, Finance cost, Income tax | 6100 Rent expense; 5000 Cost of goods sold; 7000 Interest expense |

An account with no kind is **General**. When you choose a kind in the **New account** form, the line under the field
says what that kind does, such as "Equipment, vehicles and buildings: offered in the asset register and on bills, shown
with fixed assets".

The kind also decides what a bill or expense line on the account counts as. Expense, fixed asset, prepayment and
accrual accounts are costs, and take a tax code. Loans, other liabilities, deposits and equity accounts such as drawings
settle something instead: no tax, and they are left out of the VAT return's purchases and the withholding base. See
[Which accounts a line can use](guide:purchases/bills#which-accounts-a-line-can-use).

### A sub-account takes its main account's kind

A sub-account is part of its main account, so it is always of the same type, kind and currency. There is nothing to
choose: put "Computers" under 1500 Property, plant and equipment and it is a fixed asset account, offered in the asset
register and on bills like its main account. The **Kind** field shows the kind it takes, such as "Fixed asset, as 1500
Property, plant and equipment".

- Under a **General** main account (one with no kind), each sub-account has a kind of its own, chosen from the list.
- Under a bank, wallet or cash account, a sub-account is one of that kind (see below).
- When you change a main account's kind, its sub-accounts take the new kind too, and each change is recorded in the
  audit log. If a sub-account already has entries made as another kind, the change is refused: move that sub-account
  out first.
- Accounts already out of line when this rule came in were put in line for you, each with a line in the audit log.
  Those that could not be are listed under [Needs attention](#needs-attention).

## Add an account

You need to be an accountant, owner or admin.

1. Click **+ New account** at the top. The page moves to the **New account** form under the chart.
2. Choose the **Type**. For **Assets**, choose what it is first: **Bank, wallet or cash account** leads to Banking (see
   below); **Another asset** carries on here.
3. Enter the **Name**.
4. Enter the **Code**, such as `6150`. It must not be used by another account.
5. In **Under**, choose the account it sits under, or leave **Top level**. Only accounts of the same type are offered.
   Some main accounts are greyed and cannot be chosen: those that invoices, bills, tax or stock read on their own (point
   at one to see why), and those already four levels down.
6. Under a main account with a kind, the **Kind** field shows the kind the account takes. At the top level or under a
   General account, choose the **Kind**, or leave it **General**. The choices follow the type.
7. For an asset or liability account, choose its **Currency** when your company works in more than one (turned on
   in the **Currencies** card of **Settings › Accounting**). A loan in dollars or a deposit held abroad is kept in that currency.
   Only a bank, wallet, cash, loan, deposit or General account can be: a fixed asset, a prepayment or stock is kept in yours. A sub-account
   is always in the currency of the account it sits under, so the field shows that currency instead of a choice.
8. Click **Add account**.

> [!NOTE]
> Many forms also let you add an income or expense account on the spot, from their account list. The **+ Add new**
> dialog has a **Sub-account of** choice, and for an asset account a **Currency** choice. **Sub-account of** offers only
> main accounts of the kind you chose, or General ones.

## Bank, wallet and cash accounts

A bank account, a mobile-money wallet or a cash box is opened under **Banking and cash**, never as an ordinary asset
here: an ordinary asset is left out of every **Paid from** and **Received into** list, of deposits and of
reconciliation. The chart helps you get it right:

- **The first choice for an asset.** In **New account**, with the type **Assets**, choose **Bank, wallet or cash
  account** and click **Open it under Banking and cash**. Banking's form opens with the name you typed; once the account
  is saved you come back to the chart, on the new account's page. See
  [Open a new account](guide:banking/bank-and-cash-accounts#open-a-new-account).
- **A name that looks like a bank account.** When you add a top-level asset with no kind (General) and its name looks
  like a bank account (a bank or wallet such as CBE, Awash, Dashen or telebirr, the words "bank", "savings", "current
  account", "wallet" or "petty cash", or a long account number), a note says **This looks like a bank account: open it
  under Banking instead**. **Open it under Banking and cash** carries the name over. If it is something else, add it as
  it is. Importing a chart lists such rows in the same way.
- **One added here already.** On the page of a General asset, **This is a bank, wallet or cash account** makes it one,
  with its code, its balance and every entry kept. See
  [Opened in the chart by mistake](guide:banking/bank-and-cash-accounts#opened-in-the-chart-by-mistake).
- **A sub-account under a bank account.** An account added here **Under** a bank, wallet or cash account is one of that
  kind: a savings account under the current account is a bank account, listed with the banks, paid into, deposited
  into and reconciled like them. It is the same account Banking would open, so it needs the same permission (owner,
  admin, accountant or bookkeeper) and is recorded in the audit log in the same way; add its bank details under
  Banking. Opened from Banking instead, it also gets the code beside its main account's (1100, then 11001).

Opening, or making, a bank, wallet or cash account needs a role that can manage Banking: owner, admin, accountant or
bookkeeper. Others see the note and are told who can.

## Accounts that can pay bills

Suppliers' bills are paid from your bank, wallet and cash accounts. An owner or admin can let other accounts pay bills
too, for when no money leaves your bank: an owner pays a supplier from their own pocket (Owner's capital), or a lender
pays the supplier for you (the loan account).

1. Open the account, or fill in **New account**.
2. Tick **Can pay bills** and save.

The account then shows a **Can pay bills** badge and is offered in **Paid from** when you
[pay suppliers](guide:purchases/pay-suppliers#when-the-money-did-not-come-from-your-bank).

- The tick is offered for General, prepayment, deposit, accrual, loan, capital and drawings accounts. Income, expense and
  **System** accounts never pay bills, nor do fixed assets or tax and stock accounts.
- A bank, wallet or cash account needs no tick: it can always pay bills.
- Clear the tick to stop offering the account. Payments already recorded stay as they are.
- If the account becomes another kind, such as a fixed asset, the tick is taken off for you.
- Only an owner or admin can tick or clear it. Each change is recorded in the audit log.

## Sub-accounts in the lists you choose from

Every list of accounts in Evenbooks shows the chart's shape: on an invoice or bill line, in a journal, a deposit, a bank
rule, a report filter and everywhere else, each sub-account sits straight under its main account, a step further in for
each level. When a list does not offer the main account itself (one of a kind the list leaves out, a system account,
an archived one, or the bank account a deposit goes into), the main account is still shown above its sub-accounts,
greyed, so you always see where an account belongs. It cannot be chosen there.

When you type in a list to search it, each account found keeps the accounts it sits under above it.

## Open an account

Click an account's name. The account page shows its **Type**, **Kind**, the account it sits **Under**, its
**Currency** and its **Balance**. For an account kept in another currency, the balance shows both figures, each with
its currency, such as USD 2,500.00 · ETB 321,125.00. Click **Transactions on this account** to open its general ledger.

![One account's page, with its type, kind, balance and the Edit account form](shot:accounting-account-detail)

A bank, wallet or cash account opens under Banking instead, with its register and statement.

## Rename, re-code or move an account

1. Open the account.
2. Under **Edit account**, change the **Code**, the **Name**, the **Kind**, **Under** or the **Currency**.
3. Click **Save**.

Renaming or re-coding keeps the account's kind, including a kind the list does not offer, such as an inventory account
added with your industry's accounts.

When you move an account **Under** a main account with a kind, it takes that kind:

- An account with no entries, or a **General** account with entries, takes the kind when you save.
- An account with entries made as another kind does not move there, because its kind says what those entries were.
  Its main accounts of other kinds are greyed in **Under**, with why when you point at them. Open a new account under
  the main account instead and move the balance across with a journal.
- An account with sub-accounts moves with them, and they take the kind too. A move that would put any of them more than
  four levels deep is refused.
- Nothing is moved under an account that is read on its own, such as Accounts receivable or VAT payable.

An account's currency can be changed only while nothing is posted to it and nothing sits under it. Once it has entries,
its currency stays: what was posted was posted in that currency. Open a new account for the other currency instead.
Income, expense and equity accounts are always in your company's currency. Bank, wallet and cash accounts get their
currency when they are opened under Banking.

Everything already posted to the account stays on it: renaming or re-coding changes how it is shown, not what it holds.

### Move an account under a bank, wallet or cash account

An account under a bank, wallet or cash account is one of that kind, whether it has entries or not. When you choose a
bank account in **Under**, the **Kind** field shows the kind the account takes, such as "Bank, as Bank accounts", and
saving makes it a bank account. From then on it is listed with the banks: you can pay from it, pay into it, deposit
into it, transfer and reconcile, and its entries and balance stay as they were.

- A **General** account (one with no kind) moves under a bank account with its entries. If you kept each of your bank
  accounts as a General account under one main bank account, they are bank accounts now.
- An account of another kind, such as a prepayment or a fixed asset, moves only while it has no entries. Once it has
  entries its kind stays, because the kind says what those entries were. Open a new account under the bank account
  instead and move the balance across with a transfer.
- An account with sub-accounts of its own does not move under a bank account: move its sub-accounts first.
- The account must be in the bank account's currency.
- A bank, wallet or cash account that has entries stays one. It does not go back to General.

Making an account a bank, wallet or cash account this way needs a role that can manage Banking, as opening one does.
The change is recorded in the audit log.

## System accounts

Accounts with the **System** badge are the ones Evenbooks posts to on its own: Accounts receivable, Accounts payable,
Inventory, VAT payable and receivable, Retained earnings, Opening balance equity, Foreign exchange gains and losses,
and others. A system account can be renamed and re-coded to fit your own numbering, but its kind stays and it cannot be
archived.

Some accounts are kept by their documents and never take a manual journal: inventory, goods received not invoiced,
undeposited funds, retained earnings, and the sub-accounts under Accounts receivable and Accounts payable. They are
corrected through credit notes, stock adjustments, deposits and the year-end close. Accounts receivable and Accounts
payable themselves take a journal line only with a customer or supplier on it: see
[Journal entries](guide:accounting/journal-entries#entries-on-accounts-payable-or-receivable).

## Archive an account

Accounts are never deleted. An account you no longer use is archived: it disappears from the lists you choose from, and
its history stays.

1. Open the account.
2. Click **Archive account**.

Only an account that holds nothing, with nothing active under it, can be archived. **Restore account** brings it back.

## Add the accounts your industry needs

Each line of business starts with some accounts of its own on top of the standard chart. If your business has changed,
or started without an industry, you can add them later.

1. On the chart, click **Industry accounts**.
2. On the left, click your industry. Yours is marked **(yours)**, and each shows how many accounts it would add.
3. Check the table: each account is **In the chart**, **To add**, or **Code used by another account**.
4. Click **Add** and the number of accounts.

Only the accounts the chart lacks are added. An account already there, or one whose code another account uses, is left
as it is.

![The Industry accounts page, with the industries on the left and the accounts each would add](shot:accounting-industry-accounts)

## A company that began with its own chart

If your company chose to start with its own chart, it began with only the **System** accounts. A note at the top of
the chart says so and offers three ways on: **Add an account**, **Import your chart** (see
[Import your lists](guide:moving-your-books/import-your-lists#chart-of-accounts)) and **Add standard accounts**.

1. Click **Standard accounts** at the top of the chart (or **Add standard accounts** in the note).
2. Check the table of standard accounts your chart left out.
3. Click **Add** and the number of accounts to add them all, or add only the ones you need by hand.

## Related

- [Journal entries](guide:accounting/journal-entries)
- [Import your lists](guide:moving-your-books/import-your-lists)
- [Ledger reports](guide:reports/ledger-reports)
- [Accounting settings](guide:settings/accounting-settings)
