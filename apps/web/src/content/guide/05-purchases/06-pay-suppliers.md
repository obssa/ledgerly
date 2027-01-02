---
title: Pay suppliers
summary: Record what you pay suppliers, with withholding tax, pay many bills in one run, plan payments ahead and make a bank payment file.
---

When money leaves your bank, cash box or wallet to pay a supplier, record it as a **payment made**. The payment
settles the bills it pays and records any withholding tax you kept back. There are four ways in, all under
**Purchases**:

| Page | Use it to |
| --- | --- |
| **Payments made** | Pay one supplier's bills, and see every payment. |
| **Pay many bills** | Pay several suppliers in one run from one account. |
| **Scheduled payments** | Plan a payment for a later day; it is recorded when you confirm the money went out. |
| **Bank payment file** | Download the day's transfers as a file for your bank's bulk upload. |

## Before you start

- The bills must be approved (posted). Drafts cannot be paid. See [Bills](guide:purchases/bills#approve-a-bill).
- You need a bank, cash or mobile money account to pay from: [Bank and cash accounts](guide:banking/bank-and-cash-accounts).
  Another account, such as Owner's capital, can pay too once it is
  [marked for it](#when-the-money-did-not-come-from-your-bank).
- Check the supplier's **TIN** and any withholding exemption on their [supplier record](guide:purchases/suppliers).

## The payments made list

Go to **Purchases › Payments made**. Every payment is listed, newest first: **Date**, **Supplier**, **Payment
method**, **Reference no.**, **Applied to** (how many bills), **Withholding tax** and **Amount**. A reversed payment is
marked **Reversed**. When scheduled payments are due, a banner says so, with **Open scheduled payments**.

![The payments made list](shot:purchases-payments-made-list)

## Pay one supplier's bills

1. Go to **Purchases › Payments made** and click **+ Pay bills**. (From a bill, click **Pay this bill**; from a
   supplier's page, click **Pay**.)
2. Choose the **Supplier** and click **Show open bills**. Their open bills are listed by due date: **Ref**, **Bill
   no.**, **Due date** (overdue in red) and **Open balance**. Every column and field with an amount names its
   currency, for example **Open balance (ETB)** and **Pay now (ETB)**.
3. In **Pay now**, type what you are paying on each bill. Or click **Pay all, with withholding** to pay every bill in
   full with the suggested withholding, or type the amount first and click **Spread the amount** to share it over the
   oldest bills.
4. Under **Payment**, check **Amount paid**: what reaches the supplier. Until you type it, it follows what you put in
   **Pay now**, less the tax withheld.
5. Check **Tax withheld** and type the **Withholding receipt number** you give the supplier (see below).
6. Type any **Bank fee** the bank charged you.
7. Set the **Date**, the **Payment method** and **Paid from**: the account the money left.
8. Type the transfer number in **Reference (transfer number)**. For a cheque, type the **Cheque number**.
9. Check the summary under the bills, then click **Save and close**. The payment is recorded and opens. **Save and
   new** records it and opens the form again for the next payment.

![Paying Ethio Telecom's open bills, with the amounts filled in](shot:purchases-pay-bills)

| Field | What to enter |
| --- | --- |
| **Amount paid** | What the supplier actually receives: the bills less the tax withheld. Required. |
| **Tax withheld** | Withholding tax kept back for the tax authority. A suggestion is shown under it. |
| **Withholding receipt number** | The number of the withholding receipt you give the supplier. |
| **Bank fee** | What the bank charged for the transfer. It is added to what leaves the account. |
| **Date** | When the money left. |
| **Payment method** | **Bank transfer**, **Cash**, **Cheque**, **Mobile money**, **Card**, **Other**, or one of your company's own. **+ Add new** adds another: see [Payment methods of your own](#payment-methods-of-your-own). A payment from an account that is not a bank, cash or wallet account cannot be by cheque. |
| **Paid from** | The bank, cash or mobile money account the money left, or another account marked **Can pay bills**. Under the list you see its balance and what it will be after this payment, for example **Balance ETB 1,250,000.00 · after this payment ETB 950,000.00**; the line turns red when a bank, wallet or cash account would go below zero. Only roles that may see the books or the bank see balances. |
| **Cheque number** | For a cheque: from the cheque book. Each number is used once per account. |
| **Reference** | The bank's transfer number, or anything that identifies the payment. |

### When allocated and paid differ

Above the **Payment** section, the summary shows **Paid**, **Tax withheld** (when there is), **Allocated** and **Not
allocated**. The amount paid plus the tax withheld is what comes off the bills. While it differs from what you
allocated, a note says why, the reason shows beside the save buttons, and **Save and new** and **Save and close** stay off.

- **More allocated than paid** (red): "ETB 500.00 more is allocated than was paid and withheld. Lower an allocation or
  raise the amount."
- **More than a bill owes** (red, on its row): "BILL-0031 owes only ETB 3,000.00."
- **Less allocated than paid** (amber): "ETB 2,000.00 is not allocated. Saved like this it becomes an advance to Selam
  Supplies, and their balance shows ETB 2,000.00 advance until it is used." Click **Spread the amount**, or tick
  **Keep ETB 2,000.00 as an advance** to keep it on purpose, for their next bill.

To pay a supplier in advance with no bill, type the amount and tick **Keep … as an advance**. The tick keeps the amount
it names: leave more over after ticking it and it clears, so you confirm the new amount. Evenbooks checks again when
you save, and a payment that leaves money over without the tick is not recorded.

The supplier list and the supplier's page show an advance as **2,000.00 advance**, never as a minus, linked to **Pay
bills**, where **Credits available** lists the payments it comes from.

### Withholding tax

In Ethiopia, when you pay a supplier more than a set amount, you keep back withholding tax and pay it to the tax
authority for them. Evenbooks shows the rule under **Tax withheld**: **WHT3** (3% of the price before VAT) for a
supplier with a TIN, or **WHT30** (30%) for one without. Goods above ETB 20,000.00 and services above ETB 10,000.00
are subject to it.

The suggestion is worked out on the price before VAT of what you are paying. For example, paying Addis Packaging PLC's
bill of ETB 27,600.00 (ETB 24,000.00 plus VAT): 3% of ETB 24,000.00 is ETB 720.00 withheld, so **Amount paid** is
ETB 26,880.00.

> [!IMPORTANT]
> The suggestion is advice; you confirm the amount. Evenbooks splits what you pay into goods and services from the
> bills' lines, and tests each against its own threshold: the hint shows both, for example "This payment: goods
> 24,000.00, services 0.00; suggested 720.00." See [How the suggestion is worked out](guide:tax/withholding#how-the-suggestion-is-worked-out).
> For a supplier marked exempt, **Tax withheld** is closed: the exemption is shown instead. See
> [Withholding](guide:tax/withholding).

A bill that already has tax withheld on it (added on the bill with **+ Add withholding**) is owed less the tax, and is
left out of the suggestion: "BILL-… already has tax withheld on it, so nothing more is suggested for it." See
[Add withholding to a bill](guide:tax/withholding#add-withholding-to-a-bill).

> [!WARNING]
> Cash payments above ETB 50,000.00 must go through a bank or an authorised electronic channel. Evenbooks warns you
> when a cash payment is above the limit, but still records it.

### When the money did not come from your bank

Sometimes a bill is paid and no money leaves your bank, cash box or wallet. The owner pays a supplier from their own
pocket, or a lender pays the supplier for you. The bill is still settled; you owe the owner or the lender instead.

First, an owner or admin marks the account, once:

1. Go to **Accounting › Chart of accounts** and open the account, for example 3050 Owner's capital or your loan account.
2. Under **Edit account**, tick **Can pay bills** and click **Save**. See
   [Accounts that can pay bills](guide:accounting/chart-of-accounts#accounts-that-can-pay-bills).

Then pay the bill as usual. In **Paid from**, the account is listed under **Other accounts that can pay bills**. There
is no **Bank fee** and no cheque, because no bank takes part.

For example, the owner pays a bill of ETB 1,000.00 with their own money. Paid from 3050 Owner's capital, the entry is
Accounts payable ETB 1,000.00 debit and Owner's capital ETB 1,000.00 credit. The bill is **Paid**, your bank balance is
unchanged, and the owner's capital is ETB 1,000.00 higher.

> [!NOTE]
> These accounts are for **Pay bills** and **Pay many bills**. A scheduled payment still leaves a bank, cash or wallet
> account, and the bank payment file lists only payments from those.

### Foreign-currency bills

If the supplier bills you in another currency, choose it in **Bills in**. The form shows that currency's bills, and
every amount on it is in that currency and says so: **Open balance (USD)**, **Pay now (USD)**, **Amount paid (USD)**,
**Tax withheld (USD)** and **Bank fee (USD)**. From a bill, **Pay this bill** opens the form on the bill's currency.

**Paid from** offers the accounts in that currency and in your company's; one in a third currency is greyed, with the
reason under it: see [Pay from an account in another currency](#pay-from-an-account-in-another-currency). The **Rate**
is filled in for the payment's date and says whose it is: your company's own rate of that day, otherwise the official
rate with its source and day. It follows the date until you type your own.

Paying from a birr account, the bills get a second column, **Pay now (ETB)**. Type in either column and the other
follows at the rate: ETB 75,000.00 at 150.00 pays USD 500.00 of the bill. What you type in birr is what the account
pays, to the cent, and the rate is worked out from it. Under **Tax withheld** and **Bank fee**, a line shows each in
birr, for example "= ETB 4,500.00".

**Amount paid in ETB, before the bank's fee** is the amount at the rate, with the sum under it, for example
**USD 2,000.00 × 132.50 = ETB 265,000.00**. When the bank took another ETB amount, type it from the bank slip and the
rate is worked out from it. Whichever you typed last stays.

Above the save buttons, one line says the payment in both currencies, for example "Pays USD 500.00 of BILL-0031 ·
ETB 75,000.00 leaves CBE Birr at 150.00". Read it before you save.

A birr figure typed in a dollar field is caught. Type 150,000 against a bill that owes USD 1,000.00 and the row says
"BILL-0031 owes only USD 1,000.00." and, under it, "If 150,000.00 is ETB, that is USD 1,000.00." Click **Use
USD 1,000.00** to put that in the field. **Amount paid**, **Tax withheld** and **Bank fee** are checked the same way.

Each bill is settled at the rate it was entered at, and the difference is an exchange gain or loss. The form shows it
before you save, for example "Exchange loss ETB 2,500.00: BILL-0042 was entered at 131.25." The payment's page shows the
rate, the amount in ETB and the gain or loss booked. **Confirm** on a scheduled payment, and a refund in another
currency, fill in the rate the same way.

A bill paid in parts clears to the cent. Each part comes off at the bill's rate, and the payment that pays it off takes
exactly what is left of it in ETB, so any cent of rounding is booked with it as exchange gain or loss. The payment's
page can show that cent where the form did not.

### Pay from an account in another currency

A bill in ETB is paid from an ETB account. Your USD and EUR accounts are in the **Paid from** list, greyed, with the
reason under each. To use that money, move it to an ETB account first:

1. Under the greyed account, click **Transfer from this account**, or **Transfer the money first** under the list. A new
   transfer opens in another tab with the accounts already chosen where they are known. What you typed in the payment
   stays as it is.
2. Type the **Amount sent** and the **Amount received** in ETB, as on the bank's advice, and click **Transfer**. See
   [Transfers between currencies](guide:banking/transfers-and-cash-counts#transfers-between-currencies).
3. Go back to the payment's tab. The balances are up to date: choose the ETB account and click **Save and close**.

The exchange and the payment are two entries, so the books show the bank's rate and any exchange gain or loss apart from
what the supplier was paid. Expenses, batch payments and scheduled payments work the same way.

### Open in more than one currency

A supplier can have bills open in more than one currency, for example one in ETB and two in USD. The form shows one
currency at a time, so Evenbooks points to the others:

- The form opens on a currency with something open: the supplier's own currency if anything is open in it, otherwise
  the currency of the bill due first.
- Above the bills, a note names what is open in each other currency and how it is paid, for example "Also open in
  USD: 2 bills, USD 1,200.00. This payment does not pay them: switch, and pay them from an account in USD or ETB."
  Click **Switch to USD** to see those bills instead. It does the same as choosing USD in **Bills in**: **Paid from**
  starts again from an account that can pay in USD, and the **Pay now** amounts are cleared.
- When nothing is open in the currency shown, "No open bills in ETB" is followed by the currencies that have open
  bills, each with its switch.

A supplier credit or an advance is used only in its own currency. When a USD supplier credit has nothing open in USD
to go to, **Apply credit** says so and how many bills are open in other currencies, for example "No other open bill in
USD. 1 is open in ETB; a credit applies only in its own currency." A USD payment with an advance left says the same on
its page.

## Payment methods of your own

Besides the six methods every company has, you can name the ways you really pay, such as each bank's transfers or
cheques. Each method you add works like one of the six, for good, and follows its rules.

For example, you pay some suppliers by cheques from your Dashen Bank cheque book:

1. On **Pay bills**, open **Payment method** and choose **+ Add new**.
2. In **Method name**, type "Dashen cheque". In **Works like**, choose **A cheque (needs its number)**.
3. Click **Save method**. It is chosen on the form, and **Cheque number** appears.
4. Type the cheque's number, for example 000301, and record the payment.

What each kind brings with it:

| Works like | On a payment made |
| --- | --- |
| **A cheque** | Needs the **Cheque number**, and can be printed from the payment's page. It is not offered in **Pay many bills**: cheques are written one supplier at a time. |
| **A bank transfer** or **Mobile money** | Its payments are in the [bank payment file](#make-a-bank-payment-file) under **Bank transfer** or **Mobile money**. A method "Dashen transfer" that works like a bank transfer is in the file with your other transfers. |
| **Cash** | Gets the warning when a payment in cash is above the limit. |

The payment list, the payment's page and the transactions report name the method. To rename it or switch it off, go
to [Settings › Sales › Payment methods](guide:settings/sales-settings#payment-methods-of-your-own): a method switched
off is no longer offered, and the payments and scheduled payments that have it keep it, so confirming a payment
scheduled by it still works.

## Use a credit

When you choose the supplier in **Pay bills**, **Credits available** lists every credit you hold with them that is not
applied yet: supplier credits, advances (payments with a part not applied) and amounts paid by journal. Use them before
you pay, so you pay only what is left.

1. In **Credits available**, click **Apply** beside the credit.
2. What you owe the supplier in that currency is listed, with the credit already spread over it, the oldest first.
   Change any amount in **Apply**, or click **Oldest first** to spread it again.
3. Check **Date applied**. It cannot be before the credit's date or the date of a bill it settles.
4. Check **Applied** and **Credit left**, then click **Apply credit**.

One credit can settle several bills, several credits can settle one bill, and a credit can be used in part: the rest
stays under **Credits available**. A credit larger than the bills settles them in full and keeps what is left over.
Evenbooks refuses to apply more than the credit has left, or more than a bill still owes.

For example, Sidama Growers billed you ETB 2,000,000.00, and ETB 1,000,000.00 of it was paid by a journal that debits
Accounts payable. Under **Credits available**, click **Apply** beside the journal and apply it to the bill: the bill's
open balance becomes ETB 1,000,000.00, and the ageing no longer shows the journal under **Not applied**.

Applying a credit moves no money and posts no entry: the supplier's balance is the same, and the bill simply owes less.
In a foreign currency, when the credit and the bill were recorded at different rates, the difference is posted as an
exchange gain or loss on the date applied.

An amount you owe the supplier by journal is listed in **Bills to pay** after the bills, as **Journal** with its
number. Pay it like a bill, or apply a credit to it.

> [!NOTE]
> Every open bill of the supplier is listed, however many there are.

## Undo an application

Every settlement can be taken back on its own, without touching anything else.

1. Open the bill, the payment, the supplier credit or the journal. Its **Applied** list shows each settlement: what it is with, the date and the amount. On a bill or a supplier credit, the list is the **Applied** tab in the panel beside it.
2. Click **Un-apply** beside the one to undo.
3. Check **Date un-applied**. It cannot be before the date it was applied.
4. Click **Un-apply**. (**Keep it** closes the question and changes nothing.)

The bill owes that amount again, and the credit is available again. Nothing else changes: both records stay as they are, with their numbers, dates and
entries, and every other application is left alone. An exchange difference posted when it was applied is reversed on
the date un-applied.

- One bill of a payment that paid several is un-applied without reversing the payment. That amount becomes an
  advance to the supplier, ready to apply to another bill or to take back as a refund.
- A journal with an open item that is applied cannot be reversed or edited: un-apply it first, and the message says so.
- Nothing is applied or un-applied on a date inside closed books: choose a later date.
- A refund is not un-applied. Reverse the refund on its own page.

The ageing reports follow the dates: as at a day before the application, or after it was un-applied, the bill shows
as open and the credit as not applied.

## Save a draft

If the payment is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Purchases › Payments made**. A draft opens for the same supplier. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may pay bills.
A bill paid in the meantime is no longer listed when you open the draft.

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## What happens in your books

| Account | Debit | Credit |
| --- | --- | --- |
| Accounts payable | Amount paid + tax withheld | |
| Bank charges and payment fees | Bank fee | |
| The account paid from | | Amount paid + bank fee |
| Withholding tax payable | | Tax withheld |

For the Addis Packaging example, with no fee: Accounts payable ETB 27,600.00 debit; the bank ETB 26,880.00 credit;
Withholding tax payable ETB 720.00 credit. The withholding is owed to the tax authority until you file and settle the
withholding return.

## A payment's page

Click a payment's date in the list. You see the date, method, reference, **Tax withheld**, **Withholding receipt**,
**Bank fee** and what the payment is **Applied** to: each bill, and each amount owed by journal, with an **Un-apply**
button (see [Undo an application](guide:purchases/pay-suppliers#undo-an-application)). Beside the payment, a panel
shows the amount, what is not applied yet, and any tax withheld or bank fee, with its **Activity**. The bar at the top
has **Edit** and the menus **Print** and **More**; each action opens in a pop-up.

- **Print › Cheque** lays out the cheque (payee, date, amount in figures and words) to print or copy onto the cheque
  leaf.
- **Print › Withholding receipt** opens the **Withholding tax certificate** for the supplier: your company and theirs
  with TINs, the payment before withholding, the part before VAT the tax is on, the rate, the tax withheld and what was
  paid. Print it, sign and stamp it.
- **Apply to a bill**: if part of the payment is an advance, the bar offers this button. Choose a **Bill** and
  **Amount** and click **Apply to the bill**. Or take the money back with **More › Record a refund from the supplier**.
- **More › Fix a mistake**: click **Edit** to change a recorded payment in place. See [Edit a payment](#edit-a-payment).
- **More › Reverse**: for a cheque that bounced or a transfer that came back. Give the **Date** and **Reason** and
  click **Reverse payment**. The entry is reversed and its bills are open again.

![A payment made with the bills it settled, and the panel beside it](shot:purchases-payment-made-detail)

### Edit a payment

A recorded payment with a wrong date, account, method, reference, amount, withholding or bill is edited in place.

1. Open the payment and click **Edit** (in the bar, or in **More › Fix a mistake**).
2. In **Reason for the change**, say why, for example "The transfer was 5,000, on the 13th". Required.
3. In **Bills to pay**, each bill shows what it would owe without this payment. Change the **Pay** amounts, or move
   the payment to another of the supplier's bills. What you do not allocate is an advance to the supplier: the tick
   starts set for what the payment already left over, and leaving more over asks you to tick it again.
4. Change the amount, the tax withheld and its receipt number, the bank fee, the date, the method, the account, the
   cheque number or the reference.
5. Click **Save and close**.

The payment and its entry keep their numbers and show the new figures. An edit is not a reversal: the payments list,
the bank register, the supplier's statement and the reports show the payment once, as it stands. Each bill owes what
it would if the payment had been entered this way from the start. The **History** keeps the version before the change,
with who changed it, when and why. The supplier and the currency never change: for those, reverse the payment and
record it again.

A payment the bank already agrees with (reconciled, or matched to a bank statement line), or dated in closed
books, is changed too. Evenbooks asks first: when you click **Edit** or **Reverse payment**, a box says what the change touches and what
happens if you go ahead. Click **Cancel** to leave everything as it is, or the **Yes** button to go on. The
reconciliation stays; it is marked as changed only if the bank side (the amount, the account or the date) changes,
and a statement line stays matched unless it does. In closed books only an owner or admin can go ahead. See
[Reconcile](guide:banking/reconcile).

Sometimes a payment cannot be edited as it is. The **Fix a mistake** pop-up then says why instead of offering **Edit**:

| Why | What to do |
| --- | --- |
| Tax was withheld and the withholding tax return for its period is filed | Correct it in a later return. |
| It pays an amount owed by journal | Un-apply that in the **Applied** list, edit the payment, then apply it again. |
| It is in a foreign currency, and part of it was applied or un-applied after it was recorded, or refunded | Reverse the payment and record it again (reverse the refund first). |
| Its account was made inactive since | Make the account active again in the chart of accounts, edit the payment, then make it inactive again. |
| It was reversed, or its cheque bounced | It is not edited. Record the payment again if it was right. |
| It is dated in a closed period or fiscal year | Only an owner or admin can edit it. See [Close the books](guide:accounting/close-the-books). |

An edit also keeps what other records say of the payment. A payment that was partly refunded cannot be edited below
what was refunded: reverse the refund first. The payment a post-dated cheque became keeps the cheque's account, number,
amount and date, and a confirmed scheduled payment keeps its account and date. An edit is refused if someone else changed the payment after you opened it: open it again and repeat
the change.

## Pay many bills at once

1. Go to **Purchases › Pay many bills**.
2. Choose **Pay from**, the **Date**, the **Payment method** and a **Reference** for the run, for example RUN-11.
   **Pay from** offers the accounts in your company's currency; one in another currency is greyed, with why.
3. Open bills in your company's currency are listed by supplier, earliest due first. Tick each bill to pay.
4. To pay part of a bill, type the amount in **Pay (ETB)**. Empty, the whole amount owed is paid.
5. For each supplier, check **Tax withheld** and type its **Withholding receipt**. The tax is suggested from the bills
   you ticked, as for a single payment; type another amount to change it.
6. Check **Selected**, then click **Pay selected bills**.

Each supplier gets one payment. All are made, or none: if one supplier's payment does not check out, the run stops and
the message names them. Cheques are written one supplier at a time, from **Pay bills**.

A run pays each bill with money; it does not use credits. When a supplier has an advance or a credit waiting, their
group says so, such as "Has ETB 1,000,000.00 not applied: use it in Pay bills". Click the link to apply it to their bills
first (see [Use a credit](#use-a-credit)), then come back for the rest.

![Pay many bills, with open bills grouped by supplier](shot:purchases-pay-many-bills)

### Bills open in other currencies

A run pays only in your company's currency. When bills are open in another currency, a note above the suppliers says
how many and how much in each, for example "Also open in USD: 3 bills, USD 4,500.00", with a link for each supplier,
such as **Pay Abay Freight in USD**. The link opens **Pay bills** for that supplier, already in USD. Pay them there,
one supplier at a time.

## Schedule a payment for later

A scheduled payment is a plan, not money: nothing is in the books until someone confirms the money went out.

1. Go to **Purchases › Scheduled payments** and click **+ Schedule a payment** (or **Schedule payment** on a bill).
2. Choose the **Supplier** and click **Show open bills**.
3. Tick the bills to pay. **Pay on the day** starts with the full amount owed; type less to pay part. **All of them,
   in full** ticks every bill.
4. Set **Pay on**. You get an email that morning.
5. Choose **Pay from**, the **Payment method**, a **Reference**, and a **Note** for whoever confirms it.
6. Click **Schedule payment**.

A bill can be in only one scheduled payment at a time. The bill's page shows the plan, with **Pay now instead**.

A plan is in one currency. When the supplier's bills are open in more than one, choose it in **Bills in**; the form
opens on one as **Pay bills** does, and a note names what is open in the others, each with its switch.

![Scheduled payments still to pay](shot:purchases-scheduled-payments)

The list shows **To pay**, **Paid**, **Cancelled** or **All**. Each plan shows when it is due: **In 7 days**,
**Tomorrow**, **Due today** or **2 days late**.

### Confirm a scheduled payment

1. Open the plan from the list.
2. In **The money went out? Confirm it**, set the **Payment date**.
3. Check **Tax withheld** (suggested as above) and type the **Withholding receipt number**, any **Bank fee**, and for a
   cheque the **Cheque number**.
4. Check **Leaves the account**, then click **Confirm payment**.

For a plan in another currency, the amounts name that currency and show their value in ETB beside them. The tax is
suggested once the **Rate** is there, because the thresholds are in ETB.

The payment is recorded as an ordinary payment made, the bills are marked as paid, and the plan shows **Paid** with a
link to **Open the payment**. To change a plan, click **Edit**. If it will not be paid this way, click **Cancel this
payment**, say **Why is it cancelled?** and click **Cancel payment**. Nothing was in the books, so nothing is undone.

![A scheduled payment with the form to confirm it](shot:purchases-scheduled-payment-detail)

## Make a bank payment file

Many banks accept a file of transfers to approve in one go. Evenbooks builds it from payments you have already
recorded. The file moves no money: your bank does, when you approve the upload there.

1. Record the payments first, by **Bank transfer** or **Mobile money**, one by one or in a batch.
2. Go to **Purchases › Payments made** and click **Bank file**.
3. Choose **Paid on**, **By** (**Bank transfer** or **Mobile money**) and **From**, and click **Show**.
4. Check the list: **Supplier**, **Bank** or **Provider**, **Account**, **Reference** and **Amount**, with the
   **Total**.
5. Click **Download the file**. It is a CSV with the columns Beneficiary, Bank (or Provider), Account number (or Mobile
   number), Amount, Currency, Reference and Payment.

Suppliers without bank or wallet details are listed under **Not in the file**: add the details to the supplier and come
back. Reversed payments are left out.

![The bank payment file for one day's transfers](shot:purchases-bank-payment-file)

> [!WARNING]
> If a supplier's account details changed in the last 30 days, the page warns you and marks them "details changed".
> Call the supplier on a number you already had and confirm the new account before you upload the file. Changed bank
> details are a common way money is stolen.

## Who can do this

| Action | Who |
| --- | --- |
| Pay bills, pay many bills, confirm or change scheduled payments, make the bank file | Owner, Admin, Accountant. |
| Reverse a payment | Owner, Admin, Accountant. |
| Edit a recorded payment | Owner, Admin, Accountant, Bookkeeper, or a custom role with "Edit posted invoices and bills". In a closed period, only an Owner or Admin. |
| Apply a credit, un-apply a settlement | Owner, Admin, Accountant (whoever can pay suppliers). A journal's credit against an amount owed by journal also needs a role that writes journals. |
| See payments and scheduled payments | Also Bookkeeper, Sales, Approver and Viewer. |

## Related

- [Bills](guide:purchases/bills)
- [Withholding](guide:tax/withholding)
- [Reconcile](guide:banking/reconcile)
- [Post-dated cheques](guide:banking/post-dated-cheques)
