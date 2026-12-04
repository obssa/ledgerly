---
title: Fixed assets
summary: Keep a register of your equipment, vehicles and buildings, post monthly depreciation, and revalue, write down, sell or scrap an asset.
---

A fixed asset is something your business owns and uses for more than a year: a coffee roaster, a delivery vehicle,
computers, a building. The **fixed asset register** lists each one with its cost, the depreciation charged so far and
its book value, and the monthly **depreciation run** posts the charge to your books.

## Before you start

- The asset's cost is already in your books, from the bill you bought it on (posted to a fixed asset account such as
  1500 Property, plant and equipment) or from the opening balances. Registering it records how it wears out; it does
  not post its cost again.
- Seeing the register needs a bookkeeper, approver, viewer, accountant, owner or admin role. Registering and changing
  assets, and posting depreciation, needs an accountant, owner or admin.

## The register

Go to **Accounting › Fixed assets**.

| Column | What it shows |
| --- | --- |
| **Asset** | Its code and name. Click to open it. **Disposed** marks one sold or scrapped |
| **Category** | Such as vehicles, IT or furniture |
| **Location** | The location it is at, if your company uses locations |
| **Acquired** | The date it was bought or put to use |
| **Cost** | What it cost |
| **Depreciated** | All depreciation so far, including any before Evenbooks |
| **Book value** | Cost less depreciation |

At the top, the depreciation card shows what the next run would post, asset by asset. At the bottom, **Depreciation
posted** lists every run with its month and journal entry.

![The fixed asset register with the depreciation card and the coffee roaster on the register](shot:accounting-fixed-assets)

The demo company's register holds one asset: **RST-01 Coffee roaster, 15 kg batch**, bought for ETB 1,850,000.00 and
depreciated straight line over 120 months.

## Register an asset

1. Click **Register an asset**.
2. Fill in the form (see the table below).
3. Click **Register asset**.

![The Register an asset form](shot:accounting-fixed-asset-new)

| Field | What to enter |
| --- | --- |
| **Code (tag number)** | The tag or number on the asset. No other asset may have it |
| **Name** | What it is |
| **Category** | Optional. Such as vehicles, IT, furniture |
| **Location** | Optional. Where it is kept, if your company uses locations |
| **Kept by** | Optional. The person responsible for it |
| **Acquired on** | The date it was bought or put to use |
| **Cost** | What it cost, before tax, as in the ledger |
| **Residual value** | Optional. What it should be worth at the end of its life |
| **Depreciation** | **Straight line** or **Reducing balance** |
| **Useful life (months)** | For straight line, such as 60 for five years |
| **Annual rate (%)** | For reducing balance, such as 20 |
| **Depreciated from** | Optional. Empty: the month after it is acquired |
| **Depreciated before Evenbooks** | For an asset brought in with the opening balances: the depreciation the old books had charged |
| **Kept on** | The fixed asset account its cost is on (1500 by default) |
| **Accumulated depreciation** | The account the depreciation builds up on (1590 by default) |
| **Depreciation expense** | The expense account each month's charge goes to (6700 by default) |

The **For tax** box beside them sets a separate tax depreciation schedule. Nothing in it posts to the books. See
[Tax depreciation](guide:tax/tax-depreciation).

> [!TIP]
> Bringing in a whole register from your old system? Import it in one go. See
> [Import balances and open items](guide:moving-your-books/import-balances-and-open-items#fixed-assets).

## How depreciation is worked out

- **Straight line:** (cost less residual value) divided by the useful life, the same every month.
- **Reducing balance:** the book value (cost less all depreciation so far) times the annual rate, divided by 12. The
  charge gets smaller each month.

Either way, an asset stops at its residual value: the last charge is whatever is left.

## Post the monthly depreciation

1. On **Fixed assets**, read the card **Depreciation for the month to** and the month end. It lists each asset and its
   charge.
2. Click **Post depreciation of** the total **for the month to** that date.

Runs go forward one month at a time: the next run is always the month after the last one. The checklist on
[Close the books](guide:accounting/close-the-books) reminds you if depreciation is not posted through the period you
are closing.

**What it posts:** one journal entry for the month, with two lines per asset: a debit to its depreciation expense and a
credit to its accumulated depreciation, each carrying the asset's location.

## Open an asset

Click an asset on the register. Its page has tabs:

- **Overview:** **Cost**, **Depreciated**, **Book value**, **Residual value**, how it is depreciated and from when,
  the account it is **Kept on**, and where it is and who keeps it. Any write-downs and revaluations are listed below.
- **Depreciation:** what has been **Posted**, month by month (with **Before Evenbooks** at the top if any), and **The
  next months** to come.
- **Revalue**, **Write down**, **Sell or scrap** and **Edit**, while the asset is in use and your role can manage
  assets.

![An asset's page on the Overview tab, with its cost, depreciation and book value](shot:accounting-fixed-asset-detail)

### Edit an asset

On the **Edit** tab, change what you need and click **Save changes**. Once an asset has been depreciated by a run, only
its name, category, location and keeper can change: "It has been depreciated: how it wears out stays as it was."

## Write an asset down

When an asset is worth less than its book value (damaged, idle, obsolete):

1. Open the asset and click the **Write down** tab.
2. Enter the **Date**, **Write down by** (the amount) and **Why it is worth less**.
3. Click **Write it down**.

**What it posts:** a debit to its depreciation expense and a credit to its accumulated depreciation. Later depreciation
spreads what is left over the remaining life.

## Revalue an asset

To carry an asset at its fair value, for example after a valuer's report:

1. Open the asset and click the **Revalue** tab.
2. Enter the **Date** and the **Fair value**.
3. Choose the equity account in **Surplus kept on**, such as a Revaluation surplus account. Add one to the chart first
   if you have none. After the first revaluation, the same account is always used.
4. In **How the fair value was found**, describe the evidence, such as "Valuer's report, 30 June".
5. Click **Revalue**.

**What it posts:** a rise debits the asset's cost account and credits the revaluation surplus, except where it reverses
an earlier fall charged to profit or loss, which is credited back there. A fall takes this asset's surplus first, then
profit or loss, and is credited to accumulated depreciation.

## Sell or scrap an asset

1. Post this month's depreciation first, if it is due.
2. Open the asset and click the **Sell or scrap** tab.
3. Enter the **Date it went**.
4. If it was sold, enter **Sold for** and choose the account it was **Paid into**. If it was scrapped, leave **Sold
   for** empty and **Paid into** on **— (scrapped)**.
5. Add **Why** if you like, and click **Dispose of it**.

**What it posts:** one entry takes off the asset's cost and its accumulated depreciation, brings in what it was sold
for to the bank, wallet or cash account, and posts the difference from its book value to 4960 Gain or loss on disposal
of assets. The asset leaves the register, marked **Disposed**.

> [!WARNING]
> A disposal cannot be undone from the asset page. Check the date and the amount before you click **Dispose of it**.

## Related

- [Leases](guide:accounting/leases)
- [Tax depreciation](guide:tax/tax-depreciation)
- [Close the books](guide:accounting/close-the-books)
- [Bills](guide:purchases/bills)
