---
title: Units and assemblies
summary: Buy and sell in cartons or sacks, sell bundles, build products from their parts, and make variants for sizes and colours.
---

A product is often bought in one unit and sold in another, sold as part of a set, or made from other products. These
tools, all on a product's page, keep the stock right in each case.

## Before you start

- [Add the product](guide:inventory/products-and-services) first.
- Adding units, parts and variants needs a role that may change items: owner, admin, accountant, bookkeeper or
  purchasing. Building an assembly needs owner, admin, accountant, bookkeeper or purchasing.

## Units

A product is always counted in its own **Unit** (each, kg, bag). If you also buy or sell it in bigger units, add them,
each a fixed number of the product's own unit: a carton of 12, a 25 kg sack.

1. Open the product and its **Units** tab. It shows *Counted in …* with the units it has.
2. In **Unit**, type the name, such as *Carton*.
3. In **… in one**, type how many of the product's own unit are in one, such as *12*.
4. If the carton has its own barcode, type it in **Its barcode (optional)**.
5. Click **Add unit**.

On invoices, bills and orders you can then choose the unit on each line. A line of 2 cartons moves 24 of the product's
own unit, and the suggested price is 12 times the price of one.

![The Units tab of a product with the form to add a unit](shot:inventory-product-units)

> [!IMPORTANT]
> A unit's name and size never change once added, because documents already use them. If a carton changes from 12 to
> 10, click **Archive** on the old unit and add a new one. Documents in the old unit keep it.

A unit cannot have the same name as the product's own unit or another of its units. Services have no Units tab.

## Bundles

A bundle is sold as one line but made of other products and services, such as a gift box of coffee and a cup, or an
event package of coffee and catering.

1. Add a product with **Type** set to **Bundle**.
2. Open its **Parts** tab.
3. In the first row, choose a product or service (stock products are marked *(stock)*) and type how many go into one
   bundle, in that part's own unit.
4. Click **+ Add part** for each further part, up to 50. Click **×** to remove a row.
5. Click **Save parts**.

Selling the bundle takes its stock parts out of the warehouse at their cost. Non-stock parts and services move nothing.

> [!NOTE]
> A bundle's parts can be changed only until it is first used on a document. After that they stay as they are, so old
> invoices stay true. To sell a different mix, add a new bundle.

## Assemblies

An assembly is a stock product you make from other stock products: a 1 kg bag of roasted coffee made from green coffee
and a printed bag. Building some takes the parts out of a warehouse and puts the finished product in, at the parts'
cost.

The **Assembly** tab appears on stock products that are not tracked by batch or serial number.

### Set the parts

1. Open the finished product and its **Assembly** tab.
2. In each row, choose a stock product and type how many go into **one** of the finished product. For example, 1.2 of
   **Green coffee, Sidama grade 2** (kg) and 1 of **Coffee bags, 1 kg, printed** for each bag of roasted coffee.
3. Click **+ Add part** for more rows.
4. Click **Save parts**.

### Build

1. On the **Assembly** tab, type **Build how many**.
2. Check **On** (the date; not in the future).
3. In **In**, choose the warehouse where the parts are and the finished goods will be.
4. Add a **Reference** if you like, such as a batch sheet number.
5. Click **Build**.

Evenbooks says *Built, at a cost of …*. Each build is listed below with its date, quantity, warehouse, reference and
value.

![The Assembly tab of a stock product with its parts list and the build form](shot:inventory-product-assembly)

> [!WARNING]
> A build cannot be undone or deleted. If you built too many, correct it with
> [stock adjustments](guide:inventory/stock-adjustments-and-counts#adjust-stock). The warehouse must hold enough of
> every part, or the build is refused.

## Variants

If you sell a product in sizes, colours or other options, make a variant for each combination. Each variant is a
product of its own, with its own stock, SKU, barcode and price, grouped under the original.

1. Open the product and its **Variants** tab.
2. In the first **Option**, type a name such as *Size*, and in **Values, separated by commas**, type *250 g, 500 g, 1 kg*.
3. Add up to two more options, such as *Roast* with *Light, Dark*.
4. Click **Make the variants**.

Evenbooks makes one product per combination (here six), named like *Roasted coffee — 500 g / Dark*, with the
original's type, unit, prices, accounts, costing and tracking. At most 100 are made at once. Running it again with a
new value adds only the combinations not made yet.

Each variant is listed on the tab and opens like any product: give it its own SKU, barcode and price on its
**Details** tab. A variant's page says which product it is a variant of. Bundles and variants themselves cannot have
variants.

## What happens in your books

- **Units** and **variants** post nothing by themselves.
- **Selling a bundle** posts the sale to the income account on its line, like any line, and for its stock parts also
  debits **Cost of goods sold** and credits **Inventory** at their cost.
- **Building an assembly** posts nothing. The value moves from the parts to the finished product, all within
  Inventory, and both moves appear on the bin cards as *Production*.

## Related

- [Products and services](guide:inventory/products-and-services)
- [Price lists](guide:inventory/price-lists)
- [Bin card and stock reports](guide:inventory/bin-card-and-stock-reports)
