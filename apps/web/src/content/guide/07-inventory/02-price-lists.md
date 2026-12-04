---
title: Price lists
summary: Give a group of customers their own prices, such as wholesale, and have them suggested on every invoice, quote and order.
---

A price list is a group of customers who pay its prices. Put a customer on a list, and when you choose a product on
their invoice, quote or sales order, Evenbooks suggests the list's price instead of the product's own. You can always
type a different price on the line.

The demo company has one list, **Wholesale**, for cafes and hotels buying 20 kg or more a month.

## Before you start

- [Add the products and services](guide:inventory/products-and-services) the list will price.
- Making and changing price lists needs a role that may change items: owner, admin, accountant, bookkeeper or
  purchasing. Putting a customer on a list is part of editing the customer.

## How a list's price is chosen

A list's price is suggested only when all three are true:

1. The customer is on the list.
2. The document is in the list's currency. A list in ETB prices ETB invoices; a customer billed in USD needs a list in
   USD.
3. The product has a price on the list. A product left off the list keeps its own sale price.

## Create a price list

1. Go to **Inventory › Price lists**.
2. Under **New price list**, type a **Name**, such as *Wholesale* or *Hotels*.
3. Choose the **Currency**. It starts as your company's currency.
4. Add **Notes** if they help, such as *Cafes and hotels*.
5. Click **Add price list**.

The new list opens, ready for its prices.

![The Price lists page with the Wholesale list and the New price list form](shot:inventory-price-lists)

| Field | What to enter |
| --- | --- |
| **Name** | 2 to 120 characters. Each list's name is unique. |
| **Currency** | The currency of the documents it prices. |
| **Notes** | Who the list is for, or how it was agreed. Optional. |

## Set the prices

The **Prices** card lists every active product and service with its **Own price** beside a box for the **Price on
this list**.

1. Open the list from **Inventory › Price lists**.
2. In **Price on this list**, type the price for each product the list covers. For example, *1,050.00* for
   **Roasted coffee, Yirgacheffe 1 kg** where its own price is ETB 1,150.00.
3. Leave the box empty (it shows *Not listed*) for products that keep their own price.
4. Click **Save prices**.

Evenbooks says how many prices it saved. To take a product off the list, empty its box and save again.

![A price list with a price per product and the customers on it](shot:inventory-price-list-detail)

> [!TIP]
> A list's price is for one of the product's own unit. A line in another unit, such as a carton of 12, is suggested
> at 12 times the list's price. See [Units and assemblies](guide:inventory/units-and-assemblies#units).

## Put customers on a list

1. Go to **Sales › Customers** and open the customer.
2. In **Price list**, choose the list. **None (each product's own price)** takes them off.
3. Save the customer.

The list's **Customers** card shows everyone on it, each a link to their page. An archived customer still on the list
is shown with *(archived)*. A customer is on one list at a time. See [Customers](guide:sales/customers).

## Change a list

1. Open the list.
2. In the **Price list** card, change the **Name**, **Currency** or **Notes**.
3. Click **Save**.

## Archive a list

1. Open the list.
2. Click **Archive price list** at the top of its page.

An archived list shows **Archived**. It is no longer suggested, and no customer can be put on it. Its prices are kept.
To use it again, open it and click **Restore price list**.

> [!NOTE]
> You cannot archive a list while customers are on it, archived customers included. Move them to another list, or to
> none, first: the **Customers** card shows who they are.

## What happens in your books

Nothing posts when you create or change a price list. It only suggests prices. What posts is the invoice or cash sale
you make, at the price on its lines.

## Related

- [Products and services](guide:inventory/products-and-services)
- [Customers](guide:sales/customers)
- [Quotes](guide:sales/quotes)
- [Create and send an invoice](guide:sales/invoices)
