---
title: Bank, cash and mobile money accounts
summary: Set up every place your business keeps money (banks, telebirr and M-PESA wallets, cash boxes) and see each one's balance and register.
---

Every place your business keeps money is a **money account** in Evenbooks: each bank account, each mobile money
wallet (telebirr, M-PESA, CBE Birr), each cash box and the petty cash tin. Each is an account in your chart of
accounts, with its own currency and balance. Payments, expenses, transfers and statements all name one of them.

## Before you start

- New companies start with **1000 Cash on hand**, **1010 Petty cash**, **1100 Bank account** and **1150 Mobile money**
  from the chart. You can rename them to match yours, and open more.
- For an account in another currency, for example a USD export account, turn the currency on first in your accounting
  settings. See [Currencies and revaluation](guide:accounting/currencies-and-revaluation).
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
| **Balance** | The balance in the account's own currency. |
| **In ETB** | Shown when you hold accounts in more than one currency: each balance in birr, with **Cash and bank held, in ETB** at the foot. |

**Not yet banked** is the **Undeposited funds** account: cash and cheques you have received but not yet taken to the
bank. When you bank them, click **Make a deposit**. See [Bank deposits](guide:banking/bank-deposits).

![The Banking and cash page with Abyssinia Coffee's accounts and their balances](shot:banking-accounts)

The other tabs, **Transfer** and **New account**, appear when your role can use them. **Bank deposits** at the top
opens the list of deposits.

## Open a new account

1. Go to **Banking › Bank and cash** and click the **New account** tab.
2. Type the **Name**, for example "CBE Bole current account" or "Telebirr wallet".
3. Choose the **Kind**: **Bank account**, **Mobile-money wallet** or **Cash box or petty cash**.
4. To put it under another account of the same kind (a savings account under its current account, a till under the
   shop's cash), choose it in **Sub-account of**. A sub-account takes that account's currency. In every list of bank
   and cash accounts (here, deposits, payments, transfers) it shows under its account, a step in. An account you
   already keep in the chart of accounts with no kind can be moved under a bank account too, with its entries: see
   [Chart of accounts](guide:accounting/chart-of-accounts).
5. Otherwise choose the **Currency**. It cannot be changed later.
6. For a bank account, fill in **Bank**, **Account number** and **Branch**.
7. For a wallet, fill in **Wallet provider** (for example telebirr, M-PESA or CBE Birr) and **Wallet number**.
8. Click **Open account**.

![The form to open a bank, wallet or cash account](shot:banking-new-account)

Evenbooks gives the account the next free code in the chart: 1000 to 1049 for cash, 1100 to 1149 for banks, 1150 to
1199 for mobile money. If a range is full, it says so.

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

The **Register** opens for the last 90 days; choose another period at the top. It starts with **Brought forward**,
the balance before the period. Each line shows its **Date**, **Type** (payment, expense, transfer and so on), **No.**,
**What**, **Who**, **In**, **Out** and the running **Balance**. It ends with **Balance at** the last day.

For an account in another currency, two more columns show each line's **Rate** and the **Amount** in birr.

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
| Open, change and archive accounts | Owner, Admin, Accountant, Bookkeeper. |

## Related

- [Bank statements](guide:banking/bank-statements)
- [Reconcile](guide:banking/reconcile)
- [Transfers and cash counts](guide:banking/transfers-and-cash-counts)
- [Chart of accounts](guide:accounting/chart-of-accounts)
