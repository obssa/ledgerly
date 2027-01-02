---
title: Payments received
summary: Record money a customer paid, settle their invoices with it, and handle withholding, bank fees, overpayments and bounced cheques.
---

When a customer pays, record the payment and say which invoices it settles. The invoices' open balances go down, the
money appears in the bank, cash or mobile money account it went into, and anything not used stays as the customer's
credit. The payment also records the tax the customer withheld and any fee the bank kept.

## Before you start

- The invoices must be posted. A draft cannot be paid: see
  [Create and send invoices](guide:sales/invoices#approve-and-post-an-invoice).
- Make sure the account the money went into exists in
  [Bank and cash accounts](guide:banking/bank-and-cash-accounts).

## Receive a payment

1. Go to **Sales › Payments received** and click **+ Receive a payment**. You can also click **Receive payment** on a
   customer's page or on a posted invoice; the customer is then already chosen.
2. In **Customer**, choose who paid and click **Show open invoices**.
3. If the customer owes in more than one currency, choose in **Invoices in** which invoices this payment is for.
4. Fill in the payment (see the table below): at least **Amount received**, **Date**, **Payment method** and **Received into**.
5. In **Invoices settled**, type in the **Settle** column how much goes to each invoice, or click **Settle oldest
   first** to spread it from the oldest invoice. Until you type **Amount received**, it follows what you settle, less
   the tax withheld.
6. Check the summary under the table: **Received**, **Tax withheld**, **Allocated** and **Not allocated**. When they
   differ, a note says what to do: see [When allocated and received differ](#when-allocated-and-received-differ).
7. Click **Save and close**. The payment is recorded and opens. **Save and new** records it and opens the form again
   for the next payment.

![The payment form for a customer, with the amount, withholding, account and the open invoices to settle](shot:sales-payment-new)

| Field | What to enter |
| --- | --- |
| **Amount received (ETB)** | What the customer paid, in the payment's currency. Required. |
| **Tax withheld by the customer** | The amount on the customer's withholding certificate, if they withheld tax. Once you enter what the payment settles, the hint shows the usual amount, for example "suggested 750.00". An invoice that already has tax withheld on it is left out: "INV-… already has tax withheld on it, so nothing more is suggested for it." |
| **Their certificate number** | Shown once you enter withholding. Keep the certificate: it backs your credit against profit tax. |
| **Bank fee kept** | A fee the bank or wallet took off the amount. The account receives the amount less the fee. |
| **Date** | The day the money arrived. |
| **Payment method** | **Bank transfer**, **Cash**, **Cheque**, **Mobile money**, **Card**, **Other**, or one of your company's own, such as **Telebirr** or **CBE Birr**. **+ Add new** adds another: see [Payment methods of your own](#payment-methods-of-your-own). |
| **Received into** | The bank, cash or mobile money account, in the payment's currency or your company's. Its balance shows under the list, and what it will be after this payment. An account in another currency is greyed, with why under it. Money moves between currencies with a [transfer](guide:banking/transfers-and-cash-counts). |
| **Cheque number (cheques only)** | The cheque's number. |
| **Reference (transfer number)** | The bank or wallet transaction number, to find it later on the statement. |
| **Rate** | For a payment in another currency. Filled in with the rate for the payment's date, and it says whose it is. Type your own to use it. |
| **Amount received in ETB, before the bank's fee** | For a payment in another currency into an ETB account: the amount at the rate, worked out for you. Type what the account received, from the bank slip, and the rate is worked out from it instead. |

### How much a payment settles

A payment settles the **amount received plus the tax withheld**. For example,
an invoice of ETB 52,900.00 settled by a customer who withheld ETB 920.00 and transferred ETB 51,980.00: enter
**Amount received** 51,980.00 and **Tax withheld by the customer** 920.00, and settle 52,900.00 against the invoice.
See [Withholding](guide:tax/withholding) for how withholding receivable is used.

> [!IMPORTANT]
> If the customer has open invoices, fill in the **Settle** column or click **Settle oldest first**. Left empty, no
> invoice would be marked as paid, so **Save and close** stays off until you allocate the payment or tick **Keep … as
> a credit**.

### When allocated and received differ

The summary under the invoices compares what the payment brings, **Received** plus **Tax withheld**, with what you
allocated. While they differ, a note under it says why, the reason shows beside the save buttons, and **Save and new**
and **Save and close** stay off.

- **More allocated than received** (red): "ETB 500.00 more is allocated than was received. Lower an allocation or
  raise the amount."
- **More than an invoice owes** (red, on its row): "INV-0012 owes only ETB 3,000.00."
- **Less allocated than received** (amber): "ETB 2,000.00 is not allocated. Saved like this it becomes a credit for
  Abebe Trading, and their balance shows ETB 2,000.00 credit until it is used." Click **Settle oldest first**, or
  tick **Keep ETB 2,000.00 as a credit** to keep it on purpose.

The tick keeps the amount it names. Leave more over after ticking it and the tick clears, so you confirm the new
amount. When the customer has no open invoice in the payment's currency, the same tick keeps the whole payment as
their credit.

Evenbooks checks again when you save. A payment that leaves money over without the tick is not recorded, and the form
says how much is left and whose credit it would become.

### A payment in another currency

A USD payment goes into an account kept in USD, or into one in your company's currency (ETB). The form fills in the
**Rate** for the payment's date and says whose it is, for example "Official rate of 27 Dec 2026 (National Bank of
Ethiopia, weighted average). Type another to use your own." A rate your company entered for a day comes before the
official rate of that day. Change the date and the rate follows it, until you type one.

Every amount on the form is in the payment's currency and says so: **Open balance (USD)**, **Settle (USD)**, **Amount
received (USD)**, **Tax withheld by the customer (USD)** and **Bank fee kept (USD)**. From an invoice, **Receive
payment** opens the form on the invoice's currency.

Into an ETB account, the invoices get a second column, **Settle (ETB)**. Type in either column and the other follows
at the rate: ETB 75,000.00 at 150.00 settles USD 500.00 of the invoice. What you type in birr is what the account
receives, to the cent, and the rate is worked out from it. Under the tax withheld and the bank's fee, a line shows each
in birr, for example "= ETB 4,500.00".

Into an ETB account, **Amount received in ETB, before the bank's fee** is the amount at the rate, and the sum shows
under it, for example **USD 1,000.00 × 132.50 = ETB 132,500.00**. It follows the amount, the rate and the date. When
the bank slip shows another ETB amount, type that: what the bank gave is what you received, so the rate is worked out
from it. Whichever of the two you typed last stays.

Each invoice is cleared at the rate it was entered at, so a payment at another rate books an exchange gain or loss. The
form shows it before you save, for example "Exchange gain ETB 1,250.00: INV-0012 was entered at 131.25." The payment's
page shows the rate, the amount in ETB and the gain or loss its entry booked.

Above the save buttons, one line says the payment in both currencies, for example "Receives USD 500.00 for INV-0012 ·
ETB 75,000.00 reaches CBE Birr at 150.00". Read it before you save.

A birr figure typed in a dollar field is caught. Type 150,000 against an invoice that owes USD 1,000.00 and the row
says "INV-0012 owes only USD 1,000.00." and, under it, "If 150,000.00 is ETB, that is USD 1,000.00." Click **Use
USD 1,000.00** to put that in the field.

An invoice paid in parts clears to the cent. Each part comes off at the invoice's rate, and the payment that pays it
off takes exactly what is left of it in ETB, so any cent of rounding is booked with it as exchange gain or loss. The
payment's page can show that cent where the form did not.

Editing a posted payment's amount works the ETB amount out again at its rate, unless you type the bank's.

### Overpayments and advances

What you do not allocate, once you tick **Keep … as a credit**, stays as the customer's credit. A customer with no
open invoice in that currency sees "No open invoices in ETB: the payment becomes the customer's credit." The customer
list and the customer's page show a credit as **2,000.00 credit**, never as a minus, and it links to **Receive a
payment**, where **Credits available** lists the payments and credit notes it comes from. Use it later on the
payment's page (below), or pay it back with a refund.

### Open in more than one currency

A customer can owe in more than one currency, for example one invoice in ETB and two in USD. The form shows one
currency at a time, so Evenbooks points to the others:

- The form opens on a currency with something open: the customer's own currency if anything is open in it, otherwise
  the currency of the invoice due first.
- Above the invoices, a note names what is open in each other currency and how it is settled, for example "Also open
  in USD: 2 invoices, USD 1,200.00. This payment does not settle them: switch, and receive for them into an account in
  USD or ETB." Click **Switch to USD** to see those invoices instead. It does the same as choosing USD in **Invoices
  in**: **Received into** starts again from an account that can take USD, and the **Settle** amounts are cleared.
- When nothing is open in the currency shown, "No open invoices in ETB" is followed by the currencies that have open
  invoices, each with its switch.

A credit is used only in its own currency. When a USD credit note has nothing open in USD to go to, **Apply credit**
says so and how many invoices are open in other currencies, for example "No other open invoice in USD. 2 are open in
ETB; a credit applies only in its own currency." A USD payment with a part not applied says the same on its page. The
credit waits for the next USD invoice, or you can refund it.

## Payment methods of your own

Every company has six payment methods: **Bank transfer**, **Cash**, **Cheque**, **Mobile money**, **Card** and
**Other**. You can add the ways your customers really pay, by the name you know them by. A company in Ethiopia starts
with **Telebirr** and **CBE Birr** as well; one in Kenya with **M-Pesa** and **Airtel Money**.

Each method you add works like one of the six, for good, and follows its rules: one that works like a cheque needs the
cheque's number, one that works like a bank transfer or mobile money goes in the
[bank payment file](guide:purchases/pay-suppliers#make-a-bank-payment-file), and one that works like cash gets the
cash limit's warning on **Pay bills**. In your books it is the same as the kind it works like.

For example, your customers pay into your Telebirr business wallet, and you want your payments to say so:

1. On **Receive a payment**, open **Payment method** and choose **+ Add new**.
2. In **Method name**, type "Telebirr business".
3. In **Works like**, choose **Mobile money (telebirr, M-PESA …)**.
4. Click **Save method**. It is added to your company's payment methods and chosen on the form.
5. Record the payment as usual, for example ETB 2,500.00 received into your telebirr wallet account, and click
   **Save and close**.

The payment list, the payment's page, its receipt ("Payment method Telebirr business") and the transactions report
name **Telebirr business**. The entry is the one any mobile money payment makes: ETB 2,500.00 debited to the wallet
account and credited to Accounts receivable.

To rename the method later, or to switch it off when you stop taking it, go to
[Settings › Sales › Payment methods](guide:settings/sales-settings#payment-methods-of-your-own). A method switched
off is no longer offered on new payments; the payments that have it keep it, and editing one of them keeps it too. A
method is never deleted.

> [!NOTE]
> **+ Add new** is offered to the roles that may add a method: Owner, Admin, Accountant, Bookkeeper and Sales (a custom
> role needs **Payments: add a payment method of the company's own**). Renaming and switching off is for an Owner or
> Admin.

## Use a credit

When you choose the customer in **Receive a payment**, **Credits available** lists every credit they hold that is not
applied yet: credit notes, payments with a part not applied and credits by journal. Use them before you record new
money, so the customer pays only what is left.

1. In **Credits available**, click **Apply** beside the credit.
2. What the customer owes in that currency is listed, with the credit already spread over it, the oldest first. Change
   any amount in **Apply**, or click **Oldest first** to spread it again.
3. Check **Date applied**. It cannot be before the credit's date or the date of an invoice it settles.
4. Check **Applied** and **Credit left**, then click **Apply credit**.

One credit can settle several invoices, several credits can settle one invoice, and a credit can be used in part: the
rest stays under **Credits available**. Evenbooks refuses to apply more than the credit has left, or more than an
invoice still owes.

Applying a credit moves no money and posts no entry: the customer's balance is the same, and the invoice simply owes
less. In a foreign currency, when the credit and the invoice were recorded at different rates, the difference is posted
as an exchange gain or loss on the date applied.

An amount the customer owes by journal is listed in **Invoices settled** after the invoices, as **Journal** with its
number. Settle it like an invoice, or apply a credit to it.

> [!NOTE]
> Every open invoice of the customer is listed, however many there are.

## Undo an application

Every settlement can be taken back on its own, without touching anything else.

1. Open the invoice, the payment, the credit note or the journal. Its **Applied** list shows each settlement: what it is with, the date and the amount. On an invoice or a credit note, the list is the **Applied** tab in the panel beside it.
2. Click **Un-apply** beside the one to undo.
3. Check **Date un-applied**. It cannot be before the date it was applied.
4. Click **Un-apply**. (**Keep it** closes the question and changes nothing.)

The invoice owes that amount again, and the credit is available again. Nothing else changes: both records stay as they are, with their numbers, dates and
entries, and every other application is left alone. An exchange difference posted when it was applied is reversed on
the date un-applied.

- One invoice of a payment that settled several is un-applied without reversing the payment. That amount becomes
  the customer's credit, ready to apply to another invoice or to pay back as a refund.
- A journal with an open item that is applied cannot be reversed or edited: un-apply it first, and the message says so.
- Nothing is applied or un-applied on a date inside closed books: choose a later date.
- A refund is not un-applied. Reverse the refund on its own page.

The ageing reports follow the dates: as at a day before the application, or after it was un-applied, the invoice shows
as open and the credit as not applied.

## Save a draft

If the payment is not ready yet, click **Save draft** instead of **Save and close**. Nothing is in the books until it is
posted, and a draft can be half done: it is checked when it is posted, not when it is saved.

Drafts are on the **Drafts** tab of **Sales › Payments received**. A draft opens for the same customer. Each draft has three buttons:

- **Open** fills the form in with what was saved. Change it and click **Save draft** again, or click **Save and close** to
  post it. Once posted, the draft is gone.
- **Post** posts it as it was saved, checked as the form checks it. If something is wrong it says what: open the draft
  to fix it.
- **Discard** deletes the draft. Nothing was posted, so nothing is reversed.

Whoever saved a draft sees it, and so does anyone whose role may receive payments.
An invoice paid in the meantime is no longer listed when you open the draft.

> [!NOTE]
> If someone else saved the draft after you opened it, saving tells you so. Open it again to see their changes, then
> make yours.

## The payment list

**Sales › Payments received** lists every payment, newest first, with the **Date**, **Customer**, **Payment method**,
**Reference no.**, how many invoices it was **Applied to**, and the **Amount**. A reversed payment is marked
**Reversed**. Click the date to open a payment.

![The list of payments received with each customer, method, reference and amount](shot:sales-payments-list)

## A payment's page

The page shows the date, method, reference, cheque number, **Tax withheld**, **Bank fee**, and what the payment is
**Applied** to: each invoice, and each amount owed by journal, with the amount and an **Un-apply** button (see
[Undo an application](guide:sales/payments-received#undo-an-application)). The bar at the top has **Apply to an invoice**
while part of the payment is not applied, **Edit**, and the menus **Print** and **More**. **More** has **Fix a mistake**,
**Refund what is left**, **The cheque bounced** (cheques only) and **Reverse**. Each opens in a pop-up. Beside the
payment, a panel shows the amount, what is not applied yet, and any tax withheld or bank fee, with its **Activity**.

To give the customer a receipt, click **Print**, then **Print receipt**: a **Payment receipt** opens as a PDF beside the
page, with your letterhead, **Received from**, the date, the payment method, the reference (and cheque number), each
invoice it paid with the amount paid now, the **Amount received**, any tax withheld, what is not applied yet, the amount
in words and a place to sign as **Received by**. **Download PDF** saves it. A reversed payment prints with **VOID**
across the page.

![A payment's page with the invoices it settled and the panel beside it](shot:sales-payment-detail)

### Apply credit left on a payment

1. Open the payment and click **Apply to an invoice**. The pop-up shows what is not applied yet.
2. Choose the **Invoice** and check the **Amount**. It starts at what is left, or at what the invoice owes when that
   is less. More than either shows in red with the reason, and the button stays off.
3. Click **Apply to the invoice**.

### Pay an overpayment back

1. Open the payment and click **More**, then **Refund what is left**. In the pop-up, check the **Amount** (at most
   what is left: more shows in red, and **Save and close** stays off).
2. Choose **Paid from**, **Payment method** and **Date**, and add a **Reference** or **Cheque number (cheques only)**.
3. Click **Save and close**. See [Credit notes and refunds](guide:sales/credit-notes-and-refunds#refund-a-customer).

### A cheque bounced

1. Open the cheque payment and click **More**, then **The cheque bounced**. In the pop-up, enter **Returned by the bank
   on**.
2. Enter **The bank's charge**, if any, and a **Reason** such as "Insufficient funds".
3. Click **Record bounced cheque**.

The payment is reversed on the day the bank returned the cheque, its invoices owe again, and the bank's charge is
booked to bank charges. The deposit and the bounce both stay on the bank statement. See also
[Post-dated cheques](guide:banking/post-dated-cheques).

### Edit a payment

A recorded payment with a wrong date, account, method, reference, amount or invoice is edited in place.

1. Open the payment and click **Edit** (in the bar, or in **More › Fix a mistake**).
2. In **Reason for the change**, say why, for example "The bank shows 5,000, received on the 13th". Required.
3. Change the **Amount received**, **Tax withheld by the customer**, **Bank fee kept**, **Date**, **Payment method**,
   **Received into**, **Cheque number** or **Reference**.
4. In **Invoices settled**, each invoice shows what it would owe without this payment. Change the **Settle** amounts,
   or move the payment to another of the customer's invoices. What you do not allocate stays as the customer's credit:
   the tick starts set for what the payment already left over, and leaving more over asks you to tick it again.
5. Click **Save and close**.

The payment and its entry keep their numbers and show the new figures. An edit is not a reversal: the payments list,
the bank register, the customer's statement and the reports show the payment once, as it stands. Each invoice owes
what it would if the payment had been entered this way from the start. The **History** keeps the version before the
change, with who changed it, when and why. The customer and the currency never change: for those, reverse the payment
and record it again.

A payment the bank already agrees with (reconciled, or matched to a bank statement line), or dated in closed
books, is changed too. Evenbooks asks first: when you click **Edit**, **Reverse payment** or **Record bounced cheque**, a box says what the change touches and what
happens if you go ahead. Click **Cancel** to leave everything as it is, or the **Yes** button to go on. The
reconciliation stays; it is marked as changed only if the bank side (the amount, the account or the date) changes,
and a statement line stays matched unless it does. In closed books only an owner or admin can go ahead. See
[Reconcile](guide:banking/reconcile).

Sometimes a payment cannot be edited as it is. The **Fix a mistake** pop-up then says why instead of offering **Edit**:

| Why | What to do |
| --- | --- |
| It is on a bank deposit | Take it off the deposit (edit or void the deposit, see [Bank deposits](guide:banking/bank-deposits)), edit the payment, then deposit it again. |
| It is the deposit taken with an invoice | The invoice says its amount. Reverse the payment to change it. |
| Tax was withheld and the withholding tax return for its period is filed | Correct it in a later return. |
| It pays an amount owed by journal | Un-apply that in the **Applied** list, edit the payment, then apply it again. |
| It is in a foreign currency, and part of it was applied or un-applied after it was recorded, or refunded | Reverse the payment and record it again (reverse the refund first). |
| Its account was made inactive since | Make the account active again in the chart of accounts, edit the payment, then make it inactive again. |
| It was reversed, or its cheque bounced | It is not edited. Record the payment again if it was right. |
| It is dated in a closed period or fiscal year | Only an owner or admin can edit it. See [Close the books](guide:accounting/close-the-books). |

An edit also keeps what other records say of the payment. A payment that was partly refunded cannot be edited below
what was refunded: reverse the refund first. The payment a post-dated cheque became keeps the cheque's account, number,
amount and date. An edit is refused if someone else changed the payment after you opened it: open it again and repeat
the change.

### Reverse a payment

For a transfer that came back, or a payment that should never have been recorded:

1. Open the payment and click **More**, then **Reverse**.
2. In the pop-up, enter the **Date** and the **Reason**, and click **Reverse payment**.

The entry is reversed and the invoices owe again. A payment that was partly refunded cannot be reversed until the
refund is reversed.

> [!WARNING]
> Reversing changes your books and the invoices' balances, and cannot be undone. If the payment was right and only a
> detail or the allocation was wrong, edit it instead: see [Edit a payment](#edit-a-payment).

## What happens in your books

| Line | Debit | Credit |
| --- | --- | --- |
| The money that arrived, less the bank's fee | Bank, cash or mobile money account | |
| The bank's fee | Bank charges and payment fees | |
| Tax the customer withheld | Withholding tax receivable | |
| Each invoice settled, and any credit left | | Accounts receivable |
| A foreign-currency payment whose rate moved | Foreign exchange gains and losses (either side) | |

A bounced cheque or reversal posts the opposite entry on its date.

## Who can do what

| Role | Payments received |
| --- | --- |
| Owner, Admin, Accountant | Record, apply, un-apply, refund, reverse and record bounced cheques. |
| Bookkeeper, Sales | Record payments, apply credit and un-apply it. |
| Owner, Admin, Accountant, Bookkeeper | Edit a recorded payment. A custom role needs **Edit posted invoices and bills**. In a closed period, only an Owner or Admin. |
| Approver, Viewer | See payments. |

## Related

- [Create and send invoices](guide:sales/invoices)
- [Reconcile](guide:banking/reconcile)
- [Withholding](guide:tax/withholding)
- [Statements and reminders](guide:sales/statements-and-reminders)
