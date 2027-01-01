---
title: Troubleshooting
summary: The messages Evenbooks shows when it cannot do something, what each one means, and what to do about it.
---

When Evenbooks cannot save something, it tells you why in a red message at the top of the form, and highlights the
fields to check. The message always says what to do next. This page lists the ones people meet most often. In the
messages below, "…" stands for a name, number, amount or date from your own books.

> [!TIP]
> Most messages are rules protecting your books, not faults. Nothing is saved when a message appears, so you can fix
> the form and save again.

## Messages and warnings

A **red** message means nothing was saved. A **yellow or amber** note is a warning: Evenbooks saved or will save, but
wants you to know something. Two common warnings:

- "… would owe …, over their credit limit of …": the customer is over the credit limit you set. You can still go ahead.
- "Cash payments above ETB 50,000 must go through a bank or an authorised electronic channel.": a cash payment is above
  the legal limit. Check how it was really paid.

## Signing in and access

| Message | What it means and what to do |
| --- | --- |
| "Wrong email, password or code." | One of the three is wrong. Check the email address, and that the code is the current one in your authenticator app. |
| "Too many wrong codes. Try again in 15 minutes." | Wait 15 minutes, then try again with a fresh code. |
| You lost the phone with your authenticator app | Type one of your recovery codes instead of the code. None left? Write to support through **Help and support**: after checking who you are, support resets the app and you set it up again. See [Sign-in security](guide:getting-started/sign-in-security#lost-your-phone). |
| "Confirm your email address first: we sent you a link when you signed up." | Open the link in the confirmation email. Check your spam folder. |
| "This invitation link is not valid any more. Ask for a new one." | Ask the person who invited you to resend the invitation from **Settings › Team**. |
| "Your session is ending" | You have been inactive for nearly an hour, or signed in nearly 12 hours ago. Click **Stay signed in**. Unsaved forms are kept if you are signed out. |
| "Not available in the demo, or for your role." | Your role does not include this page. Ask an owner or admin to change your role in **Settings › Team**. |
| "Your role cannot file tax returns." | Only owners, admins, accountants and custom roles with **Tax: file and settle returns** can file. |
| "The subscription is …. The books are read-only; you can still view and export them." | The plan is not paid. An owner can pay under **Settings › Plan and billing**. |
| "This company is archived and read-only." | The company was archived. You can view and export it but not change it. See [Company profile](guide:settings/company-profile#archive-the-company). |
| "Not available in the demo. Create your own account to use this." | The demo accounts are shared by every visitor, so they cannot change a password, an authenticator app, devices or companies. Sign up for your own account. |
| "Evenbooks could not be reached. Try again in a minute." | Your connection or the service is down for a moment. Wait and try again; your unsaved form is kept. |
| "Something went wrong on our side. Nothing was saved. … send support the reference …" | A fault in Evenbooks, not in what you typed. Nothing was saved and your form is kept. Try again once. If it happens again, send the reference (eight letters and digits, such as 3FA9C21B) through **Help and support**: it leads the people who run Evenbooks to the exact error. |
| "Evenbooks could not find this: it may have been removed. Reload the page and try again." | The record was removed or changed while the page was open. Reload the page. |

## Dates, periods and locks

| Message | What it means and what to do |
| --- | --- |
| "Books are closed until …; cannot post an entry dated …." | The date is on or before the period lock. Use a date after the lock, or ask an owner or admin to move the lock back (they must give a reason). See [Close the books](guide:accounting/close-the-books). |
| "Only an owner or admin can reopen a closed period" | Accountants can move the lock forward, not back. Ask an owner or admin. |
| A box says **This period is closed** with only a **Close** button | The invoice, bill, expense or journal is dated in closed books, and only an owner or admin can change it there. Ask an owner or admin. |
| A box says **This transaction is reconciled** or **This transaction is matched to a bank statement** | The bank statement already agrees with it. Read what going ahead does, then click **Yes, edit it** to go on or **Cancel** to leave it. See [Reconcile](guide:banking/reconcile). |
| "The … return for … to … is filed (…): date the entry after the period, or correct it in a later return" | A VAT or withholding return covers that date, so its tax accounts are locked. Date the correction after the period. See [VAT](guide:tax/vat). |
| "The … return for … to … was filed on …: this edit changes the tax in it" | The edit would change the tax a filed return reported, or move it out of the return's period. Leave the tax and the month as they were (other changes are fine), or correct the difference in a later return. |
| "A report ends on or after it starts." or "The period ends on or after it starts." | The **To** date is before the **From** date. Swap them. |
| "The country, base currency, framework, calendar, fiscal year start and conversion date cannot change once anything is posted" | These are fixed after the first posting. A company that needs different ones starts new books. |
| "… is not turned on for the company yet: an owner or admin turns it on in Settings, under Accounting." | Only an owner or admin turns on a new currency. Ask one to open the account, or to turn the currency on in **Settings › Accounting** under **Currencies**; then open it yourself. |
| "A sub-account keeps its main account's currency, and … is kept in …" | A USD account cannot go under **1100 Bank account** while 1100 is in birr. Leave **Sub-account of** at **None**: it opens beside 1100 as a main account. |
| "Enter the … rate for …: there is none in the week before it." | A foreign-currency document needs an exchange rate. Enter the rate on the form, or save it in **Settings › Accounting** under **Currencies** (**Save rate**). |

## Saving documents

| Message | What it means and what to do |
| --- | --- |
| "… was changed by someone else. Reload it and try again." | Someone saved the same document after you opened it. Reload the page, check their change, and make yours again. |
| "Someone else changed these settings after you opened them. Reload and try again." | The same, for settings. |
| "… is already used by another …: every … number is different." | Document numbers are unique. Choose another number, or leave it empty to take the next one. |
| "… is above the approval limit; someone other than its creator must approve it." (for an expense, "must post it") | Ask a colleague who can approve to post it. An invoice or bill is sent to them for approval in the same step; an expense stays a draft for them to post. The limit is in **Settings › Accounting**. |
| "Your role cannot post invoices: make drafts for someone who can to approve." | Save it as a draft and send it for approval. |
| "The company is not registered for VAT, so this sale cannot carry a VAT rate. …" | Choose no tax on the lines, or turn on VAT registration in **Settings › Accounting**. See [VAT](guide:tax/vat). |
| "Journal entry … is unbalanced: debits … <> credits …" | A manual journal's debits and credits must be equal. Check the amounts. |
| "Check the highlighted fields." | One or more fields are missing or not valid. The fields are outlined in red. |

## Payments

| Message | What it means and what to do |
| --- | --- |
| "Choose a bank, cash or mobile-money account of this company, or one marked as an account that can pay bills." | The account chosen in **Paid from** cannot pay a supplier. Choose another, or ask an owner or admin to tick **Can pay bills** on it. See [Accounts that can pay bills](guide:accounting/chart-of-accounts#accounts-that-can-pay-bills). |
| "Choose a bank, cash or mobile-money account of this company." | Money goes in or out of a bank, cash or wallet account. Choose one in **Paid from** or **Received into**. |
| "More is allocated than the amount paid plus the tax withheld." | The amounts against the bills add up to more than the payment. Lower them, or raise the amount. |
| "… holds a withholding exemption certificate (…)." | This supplier is exempt. Clear **Tax withheld**. See [Withholding tax](guide:tax/withholding). |

## Tax returns

| Message | What it means and what to do |
| --- | --- |
| "The period has not ended yet: file it after …." | A return is recorded once its period is over. |
| "A return is filed after its period ends." | **Filed on** must be after the last day of the period, and no later than today. |
| "A vat return already covers … to …." | A return already overlaps this period. Open it from **Returns filed**. |
| "A return covers up to a year, ending on or after it starts." | Choose a shorter period. |
| "Choose the bank, wallet or cash account the … was paid from, in ETB." | Settling a return with tax due needs **Paid from**, in birr. |
| "Nothing is due on this return: there is nothing to settle (a credit carries forward)." | The return has no output tax. There is no payment to record. |
| "This return was settled on …." | It is already settled. Open the journal entry from **Settled**. |

## Reports that look wrong

| What you see | What to do |
| --- | --- |
| **Out by …** on the balance sheet, or **Out of balance** on the trial balance | If the report is filtered by class or location, remove the filter: filtered statements may not balance. Otherwise, ask your accountant. |
| "More than 60 columns: choose a shorter period or longer columns." | On the profit and loss, choose **Quarters** instead of **Months**, or a shorter period. |
| "The first 5,000 transactions are shown: choose a shorter period." | Narrow the period, or filter the list. |
| "The inventory account differs from the stock by …" | A journal entry was posted straight to Inventory. Correct it with a stock adjustment. See [Stock adjustments and counts](guide:inventory/stock-adjustments-and-counts). |
| A report shows nothing | Check the period: a new company has nothing before its conversion date. Drafts are not on reports. |

## Still stuck?

Note the exact message, the page you were on and what you clicked. For your role, a closed period or anything about
your company's books, ask your company's owner or accountant.

For anything else, click your name at the top right, then **Help and support**. If the page that failed shows **This
page didn't load**, click **Get help** on it instead: the reference it shows goes into your email. Where the people who
run your Evenbooks have set a support address, the Help page shows it with an **Email support** button. You can open
the Help page without signing in, so it helps when you cannot sign in too.

Never send anyone your password or authenticator codes. Support never asks for them.

## Related

- [Frequently asked questions](guide:help/faq)
- [Team and roles](guide:settings/team-and-roles)
- [Close the books](guide:accounting/close-the-books)
- [Sign-in security](guide:getting-started/sign-in-security)
