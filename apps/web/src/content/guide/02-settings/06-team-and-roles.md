---
title: Team and roles
summary: Invite your accountant and staff, give each person a role, change or remove access, choose who sees account balances, and choose who needs an authenticator app.
---

Everyone who works in your company's books has their own account and a role. The role decides what they can see and do:
a salesperson writes draft invoices and records payments, an accountant keeps the books, a viewer only looks. Each
person signs in with their own email and password, so the audit log always shows who did what.

## Before you start

- Only **owners** and **admins** manage the team. Other roles do not see the controls on this page.
- Only an **owner** can make someone else an owner. A company always keeps at least one owner.
- The person you invite needs an email address they can open.

## Invite someone

1. Go to **Settings › Team**.
2. In the invitation form at the top, type the person's **Email**.
3. Type their **Name**. It is needed only for someone new to Evenbooks; someone who already has an account keeps their
   own name.
4. Choose their **Role** (see [Roles](#roles) below). For **custom**, tick what they may do (see
   [Custom roles](#custom-roles)).
5. Click **Send invitation**.

The page confirms **Invited** and their email address, and the person appears in the list as **invited**. They receive
an email with a link that works once, for 7 days. When they accept, their status becomes **active**. See
[Accept an invitation](guide:getting-started/create-your-account#accept-an-invitation) for what they see.

![The Team page with the invitation form, the people of the company and their roles](shot:settings-team)

## The people list

Each person's row shows:

| Column | What it shows |
| --- | --- |
| **Name** | Their name and email address; **(you)** marks your own row. |
| **Role** | Their role, or for a custom role how many permissions it has. |
| **Can edit posted documents** | **Yes** if they can edit invoices and bills after posting. |
| **Sees balances** | Whether forms show them an account's balance when they choose it: **Always** for owners and admins, **Yes (their role)**, **Yes** with **Turn off**, or **No** with **Turn on**. See [Who sees account balances](#who-sees-account-balances). |
| **Authenticator app** | **On** or **Off**; **Not signed in yet** for an invitation not yet accepted. |
| **Status** | **active**, **invited** (with the date it was sent) or **deactivated**. |

## Change someone's role

1. On the person's row, choose the new role in the list.
2. Click **Change role**. For a custom role, tick the permissions and click **Save access**.

The row confirms the person's new role. They have it the next time they open a page. You cannot change your own role.

## Send an invitation again or withdraw it

For someone still **invited**:

- **Send again** sends a fresh email with a new link, valid for 7 days.
- **Withdraw** cancels the invitation. The old link stops working.

## Deactivate or reactivate someone

When someone leaves, click **Deactivate** on their row. They can no longer open the company's books. Everything they did
stays in the books and the audit log, under their name.

To give them access again, click **Reactivate**. You cannot deactivate yourself.

> [!IMPORTANT]
> Deactivate people the day they leave. Shared passwords are never needed in Evenbooks: invite each person with their
> own account instead.

## Roles

| Role | What they can do |
| --- | --- |
| **owner** | Everything: all the books, company settings, the team, plan and billing, downloading all data, and reopening closed periods. |
| **admin** | The same as an owner, except making someone an owner. |
| **accountant** | All the bookkeeping: invoices, bills, payments in and out, expenses, banking, stock, journals, the chart of accounts, exchange rates, opening balances, tracking, budgets, fixed assets, projects, tax returns and reports. Closes periods and sees the audit log. Cannot change company settings, manage people or reopen a closed period. |
| **bookkeeper** | Day-to-day entries: draft invoices and bills, payments received, expenses, all of banking (accounts, statements, reconciliation, transfers, cash counts), customers and suppliers, items and stock movements, goods received and delivery notes. Can edit posted invoices and bills and see reports. Cannot post invoices or bills: someone with approval rights does. |
| **sales** | Sees and adds customers, writes draft invoices, records payments received, delivers goods against sales orders, logs their own time. |
| **purchasing** | Sees and adds suppliers, enters draft bills, adds items and warehouses, moves and receives stock, logs their own time. |
| **approver** | Reviews and posts invoices and bills, approves payments and manual journals above the approval limits, and reviews unusual entries. Sees documents, expenses, the accounts and projects. |
| **viewer** | Read-only: documents, banking, reports, tax, projects and fixed assets. Cannot change anything. |
| **custom** | Only what you tick. |

Every role can see the company's chart of accounts and tax rates, because every form names them. Every role except
viewer can claim back expenses they paid themselves and ask for something to be bought.

## Custom roles

Choose **custom** when no role fits, for example a cashier who only records payments received and counts the cash box.

1. Choose **custom** as the role, in the invitation form or on the person's row.
2. Under **What they may do**, tick each permission they need. They are grouped by area: Sales, Payments, Contacts,
   Purchases, Expenses, Inventory, Banking, Accounting, Journals, Reports, Tax, Projects and Fixed assets, plus a few
   on their own such as **See the audit log** and **Close periods**.
3. Click **Send invitation**, or **Save access** for someone already in the team.

Managing people, downloading all data, changing company settings and reopening closed periods cannot be given to a custom
role: they stay with owners and admins.

## Who can edit posted invoices and bills

Owners, admins, accountants and bookkeepers can edit a posted invoice or bill while its period is open. To let someone
else do it, give them the accountant or bookkeeper role, or a custom role with **Edit posted invoices and bills (every
change is kept in the history)** ticked.

Every edit keeps the earlier version and records who made it, when and why. Once the books are closed for a period, only
owners and admins can still edit or void the invoices and bills dated in it. See
[Close the books](guide:accounting/close-the-books#what-can-still-change-in-a-closed-period).

## Who sees account balances

When someone chooses an account on a form, for example **Paid from** on a bill payment, the form shows its balance under
it: **Balance ETB 790,490.00**, and what is left after this payment. Owners and admins always see it. Nobody else does
until you allow it:

- **For everyone with a role:** in the **Who sees account balances** card, tick the role, for example **accountant**,
  and click **Save who sees balances**.
- **For one person:** on their row in the people list, under **Sees balances**, click **Turn on**. Click **Turn off** to
  take it away.

Nobody can turn it on for themselves. Someone who may not see balances still chooses accounts as before; the line under
the account is simply not shown, and the balances are not sent to their browser at all.

> [!NOTE]
> This decides what forms show while choosing an account. The **Banking** pages, the **chart of accounts** and the
> **reports** follow each role's own access: to keep someone away from those too, give them a role without banking,
> accounting or reports, for example **sales** or **purchasing**.

## Choose who needs an authenticator app

At the foot of the page, the **Authenticator app** card decides who must use a code from an authenticator app to sign in
to this company.

1. Under **Required for**, choose **Owners and admins (recommended)**, **Everyone in the company** or **Nobody: each
   person chooses**.
2. Read the line under it. It names anyone who does not have an app yet and will have to set one up before they can open
   the books.
3. Click **Save the sign-in rule**.

> [!WARNING]
> People named in the warning are shut out of the books until they set up an authenticator app. If you are one of
> them, you are taken to **Sign-in security** straight away; it takes about a minute. Tell the others before you save.

Whoever is not required can still turn an app on, or off, for themselves. See
[Sign-in security](guide:getting-started/sign-in-security).

## What is recorded

Every invitation, role change, deactivation, change to who sees balances and change to the sign-in rule is recorded in the
[audit log](guide:settings/audit-log).

## Related

- [Sign-in security](guide:getting-started/sign-in-security)
- [Audit log](guide:settings/audit-log)
- [Accounting settings](guide:settings/accounting-settings#approval-limits)
