# The guide's outline

Folder / file names (the slug after the two digits is the address). Links between chapters may only point at pages in
this list: `guide:<chapter-slug>/<page-slug>`, e.g. `guide:sales/invoices`. A writer may add pages inside their own
chapters (others will not link to them), but never renames or drops a page listed here.

| Folder | Page files |
| --- | --- |
| `01-getting-started` (Getting started, icon home) | 01-welcome, 02-create-your-account, 03-set-up-your-company, 04-find-your-way-around, 05-the-overview, 06-sign-in-security |
| `02-settings` (Settings, icon settings) | 01-company-profile, 02-accounting-settings, 03-sales-settings, 04-forms-and-numbering, 05-tracking, 06-team-and-roles, 07-plan-and-billing, 08-audit-log |
| `03-moving-your-books` (Moving your books in, icon books) | 01-before-you-import, 02-import-templates, 03-import-your-lists, 04-import-balances-and-open-items, 05-opening-balances, 06-after-you-import |
| `04-sales` (Sales, icon sales) | 01-customers, 02-quotes, 03-sales-orders-and-delivery-notes, 04-invoices, 05-recurring-invoices, 06-cash-sales, 07-payments-received, 08-credit-notes-and-refunds, 09-statements-and-reminders |
| `05-purchases` (Purchases, icon purchases) | 01-suppliers, 02-requisitions-and-purchase-orders, 03-goods-received, 04-bills, 05-supplier-credits, 06-pay-suppliers, 07-expenses, 08-expense-claims, 09-supplier-statements |
| `06-banking` (Banking, icon bank) | 01-bank-and-cash-accounts, 02-bank-statements, 03-bank-rules, 04-reconcile, 05-transfers-and-cash-counts, 06-post-dated-cheques |
| `07-inventory` (Inventory, icon inventory) | 01-products-and-services, 02-price-lists, 03-warehouses-and-stock-on-hand, 04-stock-adjustments-and-counts, 05-bins-batches-and-expiry, 06-units-and-assemblies, 07-bin-card-and-stock-reports |
| `08-projects` (Projects and time, icon projects) | 01-projects, 02-timesheets |
| `09-accounting` (Accounting, icon books) | 01-chart-of-accounts, 02-journal-entries, 03-recurring-journals, 04-review-queue, 05-fixed-assets, 06-leases, 07-currencies-and-revaluation, 08-tags, 09-budgets, 10-close-the-books |
| `10-tax` (Tax, icon tax) | 01-tax-centre, 02-vat, 03-withholding, 04-tax-calendar-and-reminders, 05-tax-depreciation, 06-e-invoicing |
| `11-reports` (Reports, icon reports) | 01-running-reports, 02-financial-statements, 03-receivables-and-payables, 04-ledger-reports, 05-sales-purchases-and-stock, 06-cash-forecast-and-health, 07-custom-and-saved-reports |
| `12-help` (Help, icon alert is not available: use settings) | 01-faq, 02-troubleshooting, 03-keyboard-shortcuts, 04-glossary |

The demo company the screenshots are taken in is built by `apps/api/app/Domain/Identity/DemoSetup.php` (Abyssinia
Coffee: its customers, suppliers, products, bank accounts and documents). Use its names in examples so the text and
the screenshots agree.
