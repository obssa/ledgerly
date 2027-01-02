---
title: Bank, cash and mobile money accounts
summary: Set up every place your business keeps money (banks, telebirr and M-PESA wallets, cash boxes) and see each one's balance and register.
---

Every place your business keeps money is a **money account** in Evenbooks: each bank account, each mobile money
wallet (telebirr, M-PESA, CBE Birr), each cash box and the petty cash tin. Each is an account in your chart of
accounts, with its own currency and balance. Payments, expenses, transfers and statements all name one of them.

There is one way to open one: the **New account** form under **Banking and cash**. Every other place leads there:

- In the chart of accounts, **New account** with the type **Assets** starts with the choice **Bank, wallet or cash
  account**, which opens this form and comes back to the chart once the account is saved.
- Every **Paid from** and **Received into** list (pay bills, receive a payment, an expense, a cash sale, a refund, a
  deposit, a lease or tax payment) has **+ Add new** at the top: the same form in a small window, and the new account
  is chosen for you.
- An account already opened in the chart as an ordinary asset is made a money account from its page. See
  [Opened in the chart by mistake](#opened-in-the-chart-by-mistake).

## Before you start

- A company that starts with the standard chart has **1000 Cash on hand**, **1010 Petty cash**, **1050 Undeposited
  funds**, **1100 Bank account** and **1150 Mobile money**. A company that began with its own chart has only the
  system ones among them: **1000 Cash on hand**, **1050 Undeposited funds** and **1100 Bank account** (perhaps renamed
  and re-coded already). Rename them to match yours, and open the rest here.
- An account can be kept in any currency, for example a USD export account. An owner or admin can choose a currency
  the company does not use yet: it is turned on as the account opens. Anyone else chooses from the currencies already
  turned on in your accounting settings. See [Currencies and revaluation](guide:accounting/currencies-and-revaluation).
- The balance an account had on the day you started using Evenbooks is entered as an opening balance. See
  [Opening balances](guide:moving-your-books/opening-balances).

## See your accounts

Go to **Banking › Bank and cash**. The page, **Banking and cash**, opens on the **Accounts** tab:

| Column | What it shows |
| --- | --- |
| **Code** | The account's code in the chart of accounts. |
| **Account** | Its name. Click it to open the account. |
| **Kind** | **Bank**, **Mobile money**, **Cash** or **Not yet banked**. |
| **Where** | The bank and account number, or the wallet provider and number. |
| **Reconciled** | **Reconciled through** the date of the latest finished reconciliation: click it to open that [reconciliation report](guide:banking/reconcile#find-a-reconciliation-report). **Not reconciled yet** opens the page where you start one. |
| **Balance** | The balance in the account's own currency, with that currency once you hold more than one. |
| **In ETB** | Shown when you hold accounts in more than one currency: each balance in birr, with **Cash and bank held, in ETB** at the foot. |

**Not yet banked** is the **Undeposited funds** account: cash and cheques you have received but not yet taken to the
bank. When you bank them, click **Make a deposit**. See [Bank deposits](guide:banking/bank-deposits).

![The Banking and cash page with Abyssinia Coffee's accounts and their balances](shot:banking-accounts)

The other tabs, **Transfer** and **New account**, appear when your role can use them. **Reconciliations** at the top
opens every account's reconciliations, and **Bank deposits** the list of deposits. Before any account is open, the list says so with an **Add account** button.

Each of these accounts is also in the [chart of accounts](guide:accounting/chart-of-accounts), with every other
account; the link under the list goes there, and **Banking and cash** at the top of the chart comes back.

## Open a new account

1. Go to **Banking › Bank and cash** and click the **New account** tab (or **Add account**, or **Bank, wallet or cash
   account** in the chart's **New account** form).
2. Type the **Name**, for example "CBE Bole current account" or "Telebirr wallet". Coming from the chart, the name you
   typed there is filled in.
3. Choose the **Kind**: **Bank account**, **Mobile-money wallet** or **Cash box or petty cash**. The form then asks only
   what that kind needs.
4. Choose the **Currency** the bank keeps the account in. It starts in the company's currency, or in the one the name
   already says (a name ending in "-USD" starts in USD). Currencies already in use come next; an owner or admin can also
   choose any other, and it is turned on for the company as the account opens. The currency cannot be changed once the
   account has entries.
5. To put it under another account of the same kind and currency (a savings account under its current account, a till
   under the shop's cash), choose it in **Sub-account of**. Only accounts in the chosen currency are listed: a
   sub-account always keeps its main account's currency. So a USD account is not put under **1100 Bank account** when
   1100 is in birr; leave **Sub-account of** at **None** and it opens as a main account beside 1100, for example 1101.
   If you chose 1100 first and then USD, the form moves it beside 1100 and says why. In every list of bank and cash
   accounts (here, deposits, payments, transfers) a sub-account shows under its account, a step in. **Undeposited
   funds** is never offered here: it only holds money waiting to be deposited.
6. Check the **Code** the account will get (see below).
7. For a bank account, fill in **Bank**, **Account number** and **Branch**. For a wallet, **Wallet provider** (for
   example telebirr, M-PESA or CBE Birr) and **Wallet number**. For petty cash kept at a fixed amount, the **Float**:
   what the box is topped up to.
8. Click **Open account**. The account's page opens; coming from the chart, you go back to the chart.

![The form to open a bank, wallet or cash account](shot:banking-new-account)

The **Code** is shown before you save:

- An account of its own takes the next free code in its kind's range: 1000 to 1049 for cash, 1100 to 1149 for banks,
  1150 to 1199 for mobile money.
- A sub-account takes the code beside its main account's: under 1100, the first is 11001, the next 11002, and so on.

If no code is free, the form says so. You can re-code any account in the chart later.

### From a Paid from or Received into list

Choose **+ Add new** at the top of the list. A small window asks for the name, the kind and its details, **Sub-account
of** and the **Currency** (starting in the payment's currency, chosen as on the full form), and shows the code it will
get. Click **Save account**:
the account is opened as above, recorded the same way, and chosen in the list. On a deposit it starts in the company's
currency and can be any other: the deposit is then in the new account's currency (see
[A deposit in another currency](guide:banking/bank-deposits#a-deposit-in-another-currency)).

## Opened in the chart by mistake

If a bank account was added in the chart of accounts as an ordinary (General) asset, it is left out of every **Paid
from** and **Received into** list, of deposits and of reconciliation. The chart tries to catch this as it happens: when
a top-level General asset is being added and its name looks like a bank account (a bank or wallet such as CBE, Awash,
Dashen or telebirr, the words "bank", "savings", "current account", "wallet" or "petty cash", or a long account
number), a note says **This looks like a bank account: open it under Banking instead**, and **Open it under Banking and
cash** carries the name to this form. Importing a chart lists such rows too.

To put right one that was already added, with its entries:

1. Open the account in the chart of accounts.
2. In **This is a bank, wallet or cash account**, choose what it is: **Bank account**, **Mobile-money wallet** or
   **Cash box or petty cash**.
3. If it belongs under another account of that kind, in the same currency, choose it in **Sub-account of**.
4. Click **Make it a bank account** (the button names the kind you chose).

It keeps its code, its balance and every entry made on it, and any General sub-accounts become of its kind too. The
account's page under Banking opens, where you add its bank details. The change is recorded in the audit log. Only a
General asset can be made one; an account with another kind, a liability or a system account cannot.

> [!WARNING]
> This cannot be undone: a bank, wallet or cash account with entries stays one.

> [!TIP]
> Open one account for each real account or wallet, even at the same bank. Then each one can be matched to its own
> statement and reconciled on its own.

## An account's page

Click an account's name. The tabs at the top are the account's pages:

| Tab | What it is for |
| --- | --- |
| **Register** | Every entry on the account in a period, with the running balance. |
| **Statement lines** | The bank's statement lines to review, and **Import a statement**. See [Bank statements](guide:banking/bank-statements). |
| **Reconcile** | Agree the account with its statement. See [Reconcile](guide:banking/reconcile). |
| **Cheques** | Bank accounts only: cheques written and received. See [Post-dated cheques](guide:banking/post-dated-cheques#the-cheque-register). |
| **Petty cash**, **Cash counts** | Cash accounts only. See [Transfers and cash counts](guide:banking/transfers-and-cash-counts). |
| **Details** | The account's name and bank details, and archiving. |

### The register

The **Register** opens for the last 90 days; click **Period** to choose another. It starts with **Brought forward**,
the balance before the period. Each line shows its **Date**, **Type** (payment, expense, transfer and so on), **No.**,
**What**, **Who**, **In**, **Out** and the running **Balance**. It ends with **Balance at** the last day.

**Filter** shows some lines only: a **Number**, a **Transaction type**, **Words** in the memo or description, or an
**Amount from** and **to** (in or out). Each line keeps its running balance from the whole register, and the balances
at the start and the end are the account's own. For example, **Amount from 1,000.00** in November lists the 1,000.00
paid in on 4 Nov with the balance after it, such as 1,050.00 when 50.00 came in on 3 Nov.

For an account in another currency, two more columns show each line's **Rate** and the **Amount** in birr, and the
foot shows both balances at the end of the period, such as USD 1,200.00 · ETB 154,140.00. When it holds no dollars
but some birr is left in its value, see
[Clear the birr left over](guide:accounting/currencies-and-revaluation#clear-the-birr-left-over).

![The register of the bank account, with money in and out and the running balance](shot:banking-register)

## Change an account's details

1. Open the account and click the **Details** tab.
2. Change the **Name**, **Bank**, **Account number**, **Branch**, **Wallet provider** or **Wallet number**.
3. Click **Save**.

A change of bank details is recorded in the audit log with the old and new details.

![An account's details, with the archive button](shot:banking-account-details)

## Archive an account you no longer use

When you close a bank account or stop using a wallet:

1. Move any money still in it to another account with a [transfer](guide:banking/transfers-and-cash-counts#move-money-between-accounts).
2. Open the account, click **Details**, and click **Archive account**.

An account that still holds money cannot be archived: Evenbooks tells you how much is left. An archived account leaves
the lists and the choices on new payments; its history is kept. Click **Restore account** to use it again.

## What happens in your books

Opening, renaming or archiving an account posts nothing. The account's balance is the sum of everything posted to it:
payments in and out, expenses, transfers, deposits, categorised statement lines and journal entries.

## Who can do this

| Action | Who |
| --- | --- |
| See accounts, balances and registers | Owner, Admin, Accountant, Bookkeeper, Viewer. |
| Open, change and archive accounts, from here, from **+ Add new** or under a bank in the chart | Owner, Admin, Accountant, Bookkeeper. |
| Make an ordinary asset account a bank, wallet or cash account | Owner, Admin, Accountant, Bookkeeper. |

## Related

- [Bank statements](guide:banking/bank-statements)
- [Reconcile](guide:banking/reconcile)
- [Transfers and cash counts](guide:banking/transfers-and-cash-counts)
- [Chart of accounts](guide:accounting/chart-of-accounts)
