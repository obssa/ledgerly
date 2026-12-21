# Evenbooks security

Security review of 14 Nov 2026, done before the project moved to Claude Code. This file is the
standing record: what protects the system, what was proven by a test, what is written but never run,
and what must be built before a real customer signs in.

**Status in one line:** the database layer is hardened and tested (46 checks). The Laravel request layer
now runs (14 Nov 2026) and its feature tests run as `ledgerly_web` with two-company isolation tests (S1 done). Sign-in is not finished (no authenticator
code yet). The product is **not ready for real customer data** until the "Before launch" list is done.

## 1. What we are protecting, and from whom

| Asset | Worst case |
|---|---|
| A company's books | Another company reads or changes them |
| The ledger and audit log | Someone rewrites history to hide fraud |
| Sign-in details (password hash, authenticator secret, tokens) | Account takeover |
| Tax registration (invoice numbers, QR, authority credentials) | Invoices issued in a company's name |
| Availability | Books unreachable at month end or a filing deadline |

| Who | What they try |
|---|---|
| A stranger on the internet | Guess passwords, inject SQL or script, flood the API |
| A signed-in user of another company | Read or write across the tenant boundary by changing ids |
| A low-rights user inside a company | Give themselves a higher role, reopen a closed period, edit without trace |
| An Evenbooks staff member | Look into or change a customer's books without a reason on record |
| Someone holding a stolen laptop, token or database backup | Use what they found |

## 2. Controls in place

"Tested" means a test in this repository fails if the control is removed. "Written" means the code
exists but has not been executed anywhere (Laravel could not be installed in the build sandbox).

### Tenant isolation
| Control | State |
|---|---|
| Every business table has `company_id` and PostgreSQL row-level security; no context means no rows. Two tables of shared reference data have no `company_id`: `state_transitions` and `published_rates` (official exchange rates, below) | Tested: T8, T22, T24, T35 |
| The context is set per transaction, so a pooled connection cannot carry it to the next request | Tested: T24 |
| Partitions cannot be read directly, only through the parent table where the policy applies | Tested: T16 |
| The application connects as `ledgerly_web`: not owner, not superuser, no BYPASSRLS, cannot create or alter anything | Tested: T34, T35 |
| User records (email, password hash, authenticator secret) visible only to the user and their company | Tested: T32 |
| Eloquent global scope adds the company filter as a second layer | Tested: `TenantIsolationTest` (scope alone, RLS bypassed) |
| `ResolveCompany` checks an active membership before the company enters the context | Tested: `TenantIsolationTest` (B's id in the header, every company route) |

### Access inside a company
| Control | State |
|---|---|
| Only an owner or admin can add, change or remove members | Tested: T26 |
| Only an owner can grant, change or remove the owner role | Tested: T27 |
| A company always keeps one active owner | Tested: T28 |
| An invited user can accept the invitation and change nothing else | Tested: T29 |
| An account's balance is shown on forms only to owners, admins and whoever an owner or admin ticks by name (`memberships.sees_balances`) or by role (`settings.balance_roles`); nobody ticks themselves, not even while accepting an invitation; for anyone else the balances are left out of the API's answer, and the web leaves them out of the page (`BalanceAccess`, 160) | Tested: T202, `AccountBalancesTest` |
| Reopening a closed period and changing company settings need an owner or admin | Tested: T30 |
| Adding a company to an organisation needs its creator, owner or admin | Tested: T31 |
| The application cannot change its own subscription status or plan | Tested: T22 |
| The assistant (Help on every page) is built in. Its help text is the user guide, shipped with the web app; the search that answers a question runs in the person's browser. It calls no outside service and no API route of its own, so the page security policy is unchanged (`connect-src 'self'`); a question typed in its panel is not sent to the server and is not stored. It shows the same guide to everyone and reads nothing of a company's books; it never saves, approves, posts, pays, sends or deletes. It is offered when the deployment (`ASSISTANT_ENABLED`), the company (its setting, changed by an owner or admin, audited) and the role (`assistant.use`, which every role has) allow; each route added for it later asks for `assistant.use` first and then for the permission of what it reads | Tested: `AssistantSettingTest`; web `knowledge.test.ts`, `search.test.ts` |
| Every controller action checks a permission (`authorizeCompany`) | Written; all 21 company routes reviewed by hand (route-by-role test is S4) |

### Integrity of the books
| Control | State |
|---|---|
| Ledger lines cannot be changed or deleted; entries must balance; closed periods refuse postings | Tested: T1–T7, T18 |
| Posted documents change only through a saved version (full edit history) | Tested: T9, T12, T13 |
| Audit log is append-only and hash-chained; tampering is detected | Tested: T10, T14, T15, T33 |
| State machines refuse illegal status moves in the database | Tested: T19–T21, T23 |
| Balances table cannot be written by the application and is checked against the ledger | Tested: T17, T25 |
| Concurrent posting and period close cannot interleave | Tested: C1–C4 |

### Sign-in and sessions
| Control | State |
|---|---|
| Passwords: 10+ characters, checked against known leaked passwords, stored with bcrypt | Written |
| Lockout: 5 failures per email or 20 per address locks sign-in for 15 minutes | Written |
| Same answer and same timing whether or not the email exists | Written |
| Tokens stored as hashes, expire after 12 hours, deleted at sign-out | Written |
| Idle sign-out (30 Nov 2026, `SessionIdleTest`): a token not used for `SESSION_IDLE_MINUTES` (60) is refused and deleted. The web warns five minutes before, counts activity in every tab, tells the API while the person types (so a long unsaved form never times out), and signs out cleanly with a reason on the sign-in page; the 12-hour end is warned too. Unsaved forms stay in the browser and come back after signing in (forgotten on an explicit sign-out) | Tested |
| Caching: every API response and every signed-in page is `no-store` (never kept by Cloudflare, a proxy or the browser's history); only the built scripts, styles and fonts are cached (`public, immutable`, a year, their names change with every build); lookups are shared only within one page request (React `cache()`), never across people or companies; the session itself is never cached | Written |
| Authenticator secret encrypted in the database | Written |
| **Authenticator code at sign-in** | **Not built** |
| **Email verification, password reset, sign out everywhere** | **Not built** |

### Suppliers and bills (Module 3)
| Control | State |
|---|---|
| Bills name suppliers and invoices name customers, in the database (T46); bill and invoice routes reach only their own kind | Tested |
| A supplier's payout details are changed only by `contacts.edit` roles; each change is audited as `payout_changed` with the old and new details | Tested |
| Duplicate bills (same supplier and reference, or same total on the same date) are flagged on the bill | Tested |
| The chart of accounts (no balances) and the tax rates are readable by every role: every document form names them | Tested |
| Paying suppliers (`payments.pay`) is for accountants, owners and admins; bookkeepers and purchasing staff record bills only | Tested |
| A payment made settles only its supplier's bills; no tax is withheld from a supplier with an exemption certificate (T47) | Tested |
| Refunds: paying a customer back needs `payments.pay`; a refund settles only credits of its contact and never gives back more than is left (T50) | Tested |
| Stock: the database costs every move and keeps the balances; the application can only read them; stock never goes below zero by default (T51) | Tested |
| Bank statements: imported by `banking.review` roles only; the file is read and dropped, never stored; what the bank said cannot be changed or deleted; a line is explained by one entry of the same account for the same amount; an explained entry cannot be reversed until the match is undone (T54) | Tested |
| Reconciliation (`banking.reconcile`): finishes only at a zero difference, saves its report, locks the account through the statement date; a completed reconciliation never changes; only the latest is undone, with a reason kept in the audit log (T55) | Tested |
| Cheques: a cheque number is used once per bank account and kept by a cancelled cheque; only a cheque received bounces, reversed on or after the day it came in, the bounce date written once with the reversal (T56); bouncing needs `payments.reverse` | Tested |
| Petty cash: only cash accounts keep a float; a cash count (`banking.count`) names who counted, is never changed or removed, and leaves the books holding what was counted, its difference posted to cash over and short (T57) | Tested |
| Chart of accounts (`accounting.chart`, accountants): accounts are never deleted; system accounts keep their key and stay active; only an empty account with nothing active under it is archived; sub-accounts stay within their company and type (T58) | Tested |
| Manual journals (`journals.create`): never on accounts kept by documents, checked by the database (T59); only manual journals are reversed by hand, with a reason in the audit log; entries made by documents are corrected through the document | Tested |
| Manual journals above `settings.approval.journal_above` wait as requests: asked and decided by the person signed in (the database checks it), approved or rejected by someone other than the asker (`journals.approve`), decided once, never changed or deleted (T60); an approval checks the journal again before posting | Tested |
| Period close (`periods.close`): the close checklist informs the close and its open items are kept in the `period_closed` audit record; reopening needs `periods.reopen` (owner, admin) and a reason | Tested |
| Currency revaluation (`accounting.revalue`, accountants): one run per date, made by the person signed in, naming its own revaluation entry and the reversal dated after it; kept as made, never changed or deleted (T61) | Tested |
| Recurring journals (`journals.create` to set up, edit, pause, resume and post what is due; `accounting.view` to read): checked as manual journals when set up and each time they post, within the journal approval limit, posted as the person who set them up or last edited or resumed them (a trigger refuses anyone else, T63). The hourly scheduler runs as the application login outside any company: `recurring_journals_due()` (SECURITY DEFINER) gives it template, company and poster ids only, and nothing inside a company's context; each template then posts in its own company's tenant transaction | Tested |
| Fixed assets (`assets.view`: accountant, bookkeeper, approver, viewer; `assets.manage` and `assets.depreciate`: accountant, owner, admin): an asset uses the company's own fixed asset, accumulated depreciation and expense accounts and locations; once depreciated, its cost, residual value, method, life or rate, start and accounts never change; one run per month end, by its own entry dated that day; runs and charges are kept as posted (the app role may only add them); no asset is depreciated below its residual value (T69); an asset is disposed of once, by its own entry dated on or after it was acquired, and never changes again; the proceeds go only to the company's own money account (T70, `TenantIsolationTest`) | Tested |
| Time entries (`projects.time` to log one's own: accountant, bookkeeper, sales, purchasing, approver, owner, admin; `projects.manage` for everyone's and to bill them): an entry is for a project of the company, worked by an active member, entered by the person signed in; a billed entry (its invoice not void) never changes or goes; only billable hours are billed, on an invoice of the company (T68); someone else's hours are not found for those who see only their own; billing loads the project before the body, so another company's is not found | Tested |
| Projects (`projects.view`: accountant, bookkeeper, approver, viewer, owner, admin; `projects.manage`: accountant, owner, admin): a project's details belong to a project dimension of the company, for one of its customers; a document line names only a project of its own company (T67); the line rules accept only an active project, loaded through row-level security; two-company attempts in `TenantIsolationTest` | Tested |
| Report exports (`reports.view`): the web builds the CSV from the report the API gives the same person under their own session, escapes cells a spreadsheet would run as formulas, and records the export (`POST reports/exports`: report from a fixed list, format csv or pdf, period, row count) in the audit log before handing the file over; printing or saving as PDF is recorded the same way before the print dialog opens | Tested |
| Stock counts (Module 4, `StockCountTest`): the warehouse and every item are loaded as the company's own; a count is of the stock as it stands (dated today, or a day after which nothing moved in that warehouse); each difference is a stock adjustment the database values and the net posts through the posting service; `inventory.adjust`; in the audit log with every difference | Tested |
| Open invoices and bills from the old books (057, Module 1; T83, `OpeningDocumentTest`): `accounting.opening`; the customer or supplier is loaded through row-level security (another company's is not found, by id or by name in a file); dated on or before the conversion date and only an invoice or a bill (database rules), and the flag never changes; posted through the posting service on the conversion date against opening balance equity; never sent to the tax authority (database rule); an old number in Evenbooks' own automatic series is refused so numbers never collide; corrected by voiding, never edited; each one in the audit log | Tested |
| Imports (Module 1, `ImportTest`, `ChartImportTest`): customers, suppliers, items, accounts and open invoices and bills from a CSV read as text (900 KB, 2,000 rows at most, never stored, never run); each row goes through the same endpoint, validation and audit as adding by hand; an account's parent and an opening balance's account are found by code through the company-scoped model (another company's code is not found); only known columns are read; all rows or none are kept, and a check keeps nothing; opening balances go through `PUT opening-balances` as one set (its checks, one entry at the conversion date); the permission of adding that kind by hand (`contacts.create`, `inventory.items`, `accounting.chart`, `accounting.opening`) | Tested |
| Invoices by email (Module 2, `InvoiceEmailTest`): only a posted invoice or credit note, only to the customer's own email address on record, by staff who write invoices (`invoices.create`), at most once in five minutes per document, not from the shared demo accounts; the message carries the document's lines and totals and nothing else of the company; every sending in the audit log | Tested |
| Invoice PDFs (Module 2, `InvoiceEmailTest`): a posted invoice or credit note, `invoices.view` to download (`invoices.create` to email it, attached); built by dompdf from an HTML page the API writes from the company's own records, every value escaped (a customer named with markup prints as text; the company's template texts too, and its accent colour taken only as #RRGGBB), remote files, scripts and PHP off and reads confined to the temporary folder; served as a download (`nosniff`, `no-store`) and passed on by the web under the user's own session; `composer audit` in CI covers the library | Tested |
| Quotes accepted online (065, Module 2; T91, `QuoteLinkTest`): a link made only by a member, for a quote the company has sent, when it is emailed (a new email replaces the unanswered link); only the SHA-256 of its 64-hex token is kept, for up to 90 days; the application cannot write links; looking up and answering run only outside any company's context and give only that quote's company and id, the quote then read or moved inside its own company as no member (`system`, with the customer's name as the reason); answered once, refused once the quote is no longer waiting (cancelled, expired) or past its date, the whole answer rolled back if the quote cannot move; the public routes are throttled like sign-in; the web's `/quote` page is the only signed-out page added | Tested |
| Quotes and sales orders (056, Module 2; T82, `QuoteTest`): sales documents behind `invoices.view` and `invoices.create`, each route finding only its own kind (a quote's id is not found on the order or invoice routes); the customer, accounts, tax rates and items are loaded as the company's own; a document made from a quote or order names one of its own company and customer that was accepted, one live document each, and the link never changes (database rules); a quote or order owes nothing and posts nothing; a revision after it went to the customer keeps the earlier version in `document_versions`; the daily expiry reads ids only from `quotes_expiring()`, outside any company, and changes each quote in its own company's context; email to the customer is refused for the shared demo accounts and limited to once in five minutes; every save and move is in the audit log | Tested |
| Post-dated cheques (062, Module 5; T88, `PostDatedChequeTest`): `banking.view` to read; `payments.receive` for a cheque received and `payments.pay` for one written, checked first (from the cheque's own side for present and cancel); the customer, supplier and bank account are the company's own (database rules and company-scoped validation); dated after the day it changed hands, a written cheque's number used once per account, unchanged once recorded, presented once as the matching payment (same side, contact, account, number, currency and amount, on or after its date) or cancelled, never deleted (database rules); held cheques post nothing, the payment goes through the usual payment rules; each step in the audit log | Tested |
| Tax depreciation schedule (061, Module 9c; T87, `TaxDepreciationTest`): `assets.view` to read and `assets.manage` to set an asset's tax rule; read through company-scoped queries; one tax rule per asset and never more claimed before Evenbooks than the cost (database rules); a schedule only: nothing posts and the books' depreciation rule stays locked once depreciated; changes in the audit log with the asset | Tested |
| FIFO costing (064, Module 4; T90, `FifoTest`): an item's costing is set with `inventory.items` before its first stock move and never changes after, only on a stock item (database rules); cost layers are written only by the valuation trigger (the application role can read them, under row-level security, and cannot write them); moves out take the oldest layers and never take a FIFO item below zero; the cost reaches the ledger through the posting service as for average items | Tested |
| Landed costs (060, Module 4; T86, `LandedCostTest`): `inventory.adjust` to apply (it changes stock values), `bills.view` to read; both bills are loaded through the company-scoped model (another company's is not found); two posted bills of the company, never one onto itself, posted in an entry of its own, never beyond the cost bill's amount before tax with the cost bill locked, value-only moves onto stock on hand, kept and never changed (database rules); posted through the posting service; in the audit log | Tested |
| Goods sent back to a supplier (059, Module 4; T85, `SupplierReturnTest`): `bills.create` and `bills.approve`, as any supplier credit; the items are loaded as the company's own; only a credit note or a supplier credit says goods moved, and what goes back on a bill's supplier credits never exceeds what it brought in, item by item, with the bill locked against two at once (database rules); the goods leave at the weighted average the database decides and the inventory account is kept equal to the stock through the posting service | Tested |
| Goods returned on a credit note (058, Module 4; T84, `CreditNoteReturnTest`): `invoices.create` to write it and `invoices.approve` to post it, as any credit note; the items are loaded as the company's own; only a credit note says its goods came back, and what comes back on an invoice's credit notes never exceeds what it sold, item by item, with the invoice locked against two at once (database rules); the goods come back at the cost they left with and the cost moves through the posting service | Tested |
| Stock issued to a project (055, Module 9a; T81, `StockIssueTest`): a `project_issue` move takes stock out and names a project of its own company (database rule; no other move names one); the item, warehouse, project and cost account are loaded as the company's own; the cost is posted through the posting service, tagged with the project; `inventory.adjust`; in the audit log | Tested |
| Tax return reminders (054, Module 7; T80, `TaxReminderTest`): sent only to active members who may file tax (`tax.file`), naming the return and period with no figures; once per period and stage, kept as sent, company-isolated; the scheduler learns only company ids from `tax_reminder_companies()` outside any company (never the demo, archived or suspended companies, or a company that turned them off), then works in each company's context | Tested |
| Subscriptions (053, Module 11; T79, `SubscriptionTest`): the application cannot change a plan or status (column grants, 007) nor read `subscription_events`; the operator changes them as the owner role (`ledgerly:subscription` through `.github/workflows/billing.yml`, owner password on stdin only, every input checked against a fixed pattern on the server); time moves a subscription only towards less, by `subscriptions_tick()` outside any company and never for the shared demo, and only when `BILLING_ENFORCE` is on; suspended and cancelled books are read-only (402 on any change); payment instructions only to owners and admins | Tested |
| Custom report (Module 10, `CustomReportTest`): every choice (rows, columns, figure, account type) is one of a fixed list in code and maps to a fixed SQL expression, never text from the request (a request naming SQL is refused with 422); a dimension filter must be the company's own; values are bound; read under row-level security with the company named; `reports.view`; saved reports accept it only with those options (051) | Tested |
| Retention (050, Module 9a; T77, `RetentionTest`): held only on a posted invoice of the company, never more than it owes, with its own entry through the posting service (accounts receivable to retention receivable, a receivable-kind account no manual journal reaches); the database lowers and restores the invoice's open amount with it; kept, never removed, released once; the invoice is not voided or edited while it holds retention; `payments.receive`; held and released in the audit log | Tested |
| Project milestones (049, Module 9a; T76, `ProjectMilestoneTest`): a milestone belongs to a project of the company and is billed only on that company's invoice to the project's customer; once on an invoice that stands it is fixed and kept (database rule), until the invoice is voided; managed and billed with `projects.manage`; another project's milestone is not found; every add, change, removal and billing in the audit log | Tested |
| Payment reminders (048, Module 2; T75, `InvoiceReminderTest`): only for a posted invoice of the company with something owed, sent to the customer's own email by staff who write invoices (`invoices.create`) at most once a day, or by the scheduler (which learns only ids from `invoice_reminders_due()`, outside any company, then works in each company's context) once per step; records are append-only and company-isolated; not from the shared demo accounts; every reminder in the audit log | Tested |
| Custom roles (047, Module 11; T74, `TeamTest`): a custom role works only with the permissions stored on its membership; the database keeps them a list of `module.action` or `module.*` names, never `*`, and only on a custom role; the API lets an owner or admin tick single permissions from `permissions.grantable` (which leaves out managing people, exporting all data, company settings and reopening periods) and always adds `company.view`; changing them is audited with before and after | Tested |
| Company data export (Module 11, `company.export`: owners and admins; `CompanyExportTest`): every company table the database knows, as one CSV each in a ZIP, read as the application in the company's context (row-level security applies, and each query names the company); link hashes, retry keys, queues, counters and per-user settings left out; formula cells neutralised as in report CSVs; three an hour per person; not for the shared demo accounts; each download in the audit log; `TenantIsolationTest` reads inside the ZIP for company B's values | Tested |
| Signed-in devices (Module 11, `SessionTest`): each sign-in keeps a short device name ("Chrome on Windows", never the full browser string) and the address, both believed from the web server only with its key (S16); one lists and signs out only one's own sessions, not the current one (that is sign out); not for the shared demo accounts, whose sessions are every visitor's (`not.demo`); ending one is logged without the token | Tested |
| Team and invitations (046, `users.manage`: owners and admins): an invitation is an `invited` membership and a one-time link (only its SHA-256 hash kept, at most 14 days, 7 by default, a new link replaces the last); the app role reads only its own company's links (hashes) and writes none, links are made by `invitation_issue()` only for an owner or admin of that company and an open invitation, read and used once by `invitation_lookup()` and `invitation_take()` only outside any company (T73); someone new gets an account with no usable password until they accept; accepting runs as the invited person, who may only accept their own invitation (008); only an owner grants or removes the owner role and a company keeps an owner (database rules); nobody deactivates themselves; deactivated people keep their history; the shared demo accounts send no invitations and change no one (`not.demo`); every invitation, link sent again, role change, deactivation, reactivation and acceptance is in the audit log (`TeamTest`, `DemoLoginTest`) | Tested |
| Saved and scheduled reports (045, `reports.view`): row-level security on company and person, so each person sees only their own (another member's id is a 404); saved by the person signed in, an active member (T72); options limited to each report's own values, an account or warehouse loaded through its company-scoped model; the scheduler finds what is due through `saved_reports_due()` (ids only, outside any company), sends in the company's context as that person, only while they are an active member who reads reports; the email holds the report's name and period and a link that needs signing in, never figures; saving, changing, removing and sending are in the audit log (`SavedReportTest`) | Tested |
| Salesperson (044): an invoice names an active member of its own company (checked in the API and by the database, T71); only sales documents name one; a credit note keeps its invoice's, even after that person left; `GET people` (`company.view`) lists active members' names only, no roles or emails (`SalespersonTest`) | Tested |
| Stock movement and stock ageing (`reports.view`): read-only, from the company's own stock moves under row-level security and an explicit company filter; a warehouse is loaded through its company-scoped model (another company's is refused, `StockReportTest`); every SQL fragment fixed in code, dates and ids bound | Tested |
| Audit log (`audit.view`: accountant, owner, admin): read-only, the company's own rows under row-level security; filters validated (dates, uuids, action and record type as `[a-z_]` words) and bound as parameters; newest first in pages of 100 by id; the chain check calls `audit_log_verify` for the current company only; exported as CSV through the report export, itself recorded | Tested |
| Tax audit file (`tax.view`): CSV of the company's documents or ledger lines for a period, built by the API from company-scoped queries; a text cell starting with `=`, `+`, `-`, `@`, tab or CR gets an apostrophe so a spreadsheet never runs it (CSV injection); every export is in the audit log with its period and row count; the web route only passes the file on, under the user's own session | Tested |
| Tax returns (`tax.view`: accountant, viewer, owner, admin; `tax.file` to file and settle: accountant, owner, admin): a return is filed by the person signed in, after its period, never overlapping another of its kind, its figures adding up and never changing; settled once, by its own entry dated after the period; a filed period is refused for that tax's accounts in `PostingService` and in the database (T66). The worksheet's document conditions are fixed strings chosen in code, the dates and ids bound parameters | Tested |
| Review queue (`accounting.view` to read; `journals.review` to mark reviewed: accountant, approver, owner, admin): an entry is reviewed once, by the person signed in, in its own company; reviews are kept as they were, the application role may only add one (T65); the flags are fixed names computed in code, the time zone and dates are bound parameters | Tested |
| Reclassify in bulk (`journals.create`): the lines are loaded through the company (another company's line is refused, `TenantIsolationTest`), all of one account and of standing entries; the journal is drafted by `ManualJournal` (kept accounts refused on either side) and goes through the approval limit; the audit record names every line moved | Tested |
| Audit adjustments (`periods.reopen`, owner and admin): only into the latest closed year whose audit is not signed off, dated its last day, never on accounts kept by documents (T64); the lock steps back a day only while the adjustment and the new closing entry post, inside one transaction; signing off (`periods.reopen`) is final: the year stays closed and its sign-off never changes (T64) | Tested |
| Year-end close (`periods.close`; reopening `periods.reopen`, owner and admin, with a reason): one standing closing entry per fiscal year, dated its last day; a year is closed only with it and with the books locked through its end (T62); a year already locked is closed by an owner or admin, the lock stepping back a day only for the closing entry | Tested |

Product decision (CLAUDE.md, light controls): no second approver for payout changes and no three-way match. The audit
record and the duplicate warning are the controls; `settings.approval.bill_above` is the one optional approval step
(like `invoice_above` and `journal_above`), set by owners and admins in Company settings.

### Demo sign-in (off unless `DEMO_LOGINS=true`)
One shared account per role in a demo company, one click from the sign-in page (`config/demo.php`).
| Control | State |
|---|---|
| Which accounts are demo accounts is a table only the owner role writes (`018_demo_accounts.sql`, T45); the deploy fills it | Tested |
| A demo account is an active member of the demo company only; the database refuses it any other membership | Tested |
| Setup always creates new users with random passwords; it never adopts an existing account with a demo address | Tested |
| Demo accounts cannot change password, authenticator, recovery codes or email, sign out other devices, create or archive a company, or get a reset email; the web hides those actions in a demo session and says why | Tested |
| Demo owner works without an authenticator (a shared second factor protects nothing); this can only reach the demo company | Tested |
| Demo sessions last 2 hours; the sign-in is rate-limited like the password sign-in | Tested |
| Turned on and off by the repository variable `DEMO_LOGINS`; the deploy writes it to the server's settings | Written |

Every visitor shares the demo data and can change it. Turn demo sign-in off (`DEMO_LOGINS=false`) before real
customers use the same database. When e-invoicing goes live (`EINVOICE_FORCE_SANDBOX=false`), keep the demo company on the
sandbox connector first.

### Test companies (104)
Real books the team tries Evenbooks out on: real accounts with their own password and authenticator, tax reminders and a
subscription, like any company. Unlike others, their owners may empty them and fill them with the sample books.
| Control | State |
|---|---|
| Which companies are test companies is a table only the owner role writes (`ledgerly:test-company`, workflow `test-company`); the application reads only its own company's mark | Tested (T130) |
| Start fresh and Fill exist only for an active owner of a test company (or the demo's owner); anyone else gets 404, and the database functions check again | Tested (`TestCompanyTest`, T130) |
| Start fresh deletes nothing: the old company is archived (read-only) and every active member joins the new one with the same role; once a minute along the chain | Tested |
| Taking a company out of the demo removes its demo accounts, switches off their membership and sign-ins, and retires their addresses, so demo sign-in can be turned on again later without touching it | Tested |
| Accounts the operator makes get a 20-character generated password written only to a mode-600 file on the server, never to the run's log or by email; it is read once and the file deleted | Written |
| Every change (owners added, demo removed, name, mark, start fresh, fill) is in the company's audit log | Tested |

### Official exchange rates (146)
Once an hour `ledgerly:import-rates` asks the National Bank of Ethiopia and Frankfurter (a public service that gathers
central bank rates) for the day's rates and keeps them in `published_rates`. Forms offer them when the company entered
no rate for the day.
| Control | State |
|---|---|
| `published_rates` is the one table besides `state_transitions` with no `company_id`: it holds public reference data, the same for every company, and nothing a company wrote. This is the exception to "every new table has `company_id`"; row-level security is still on, with one policy that lets everyone read | Tested: T190, T35, `TenantIsolationTest` |
| The application role can only read the table. Rows enter through `publish_rate()` alone, which refuses inside a company or user context, takes only a known source, known currency-code shapes and figure, a positive rate of at most 6 places and a date from 1 Jan 2024 to today (one day ahead allowed for time zones), and never deletes | Tested: T190 |
| The requests carry a date and a generic User-Agent, nothing else: no company, customer or account data leaves the server, and the command runs outside any company | Tested: `RateImportTest` |
| Only the source, the date, the status and the row count are logged, never a response body. An answer in an unknown shape is dropped whole; a rate that moved more than 25% from the last one kept is held back until an operator runs the command with `--force` | Tested: `RateImportTest` |
| 20 seconds per request, at most 3 tries with a pause on 429, 5xx and connection errors, then nothing until the next hour; the address of each source comes from the environment (`RATES_NBE_URL`, `RATES_FRANKFURTER_URL`), not from input; `RATES_IMPORT=false` turns it off | Tested: `RateImportTest` |
| A rate the company entered for the day always wins; official rates are never copied into a company's `exchange_rates`, and a posted document keeps its rate | Tested: `OfficialRatesTest` |
| Turning the offer off or choosing the figure is the company's setting: owners and admins (`company.manage`), in the audit log | Tested: `OfficialRatesTest` |

Open: the default National Bank of Ethiopia figure (the weighted average) is the owner's choice of 10 Dec 2026 and
**still has to be confirmed by the tax adviser**; a company can switch to the buying or the selling rate meanwhile.
The published rates are a convenience, not advice: the person can always type the rate.

### Requests
| Control | State |
|---|---|
| All input validated; no string-built SQL anywhere (`grep` clean on 14 Nov) | Reviewed by hand |
| Idempotency keys belong to one user and one request body | Written |
| Rate limit 300 requests a minute per signed-in session (`ApiRateLimitTest`; 120 ran out in normal use: the overview alone makes 17); 10 a minute on sign-in and registration. Where the cache is the database, the general limit is counted in files (`ThrottleApiRequests`, `security.api_limiter_store`): it guards against runaway clients, and in the database it cost every call a second connection and a wait on a locked counter row. The sign-in limits stay in the database (`RequestCostTest`) | Written |
| API responses: no caching, no framing, no sniffing, HTTPS only; errors always JSON, plain 404s | Tested: `ApiResponsesTest` |
| Time taken (`Server-Timing`: PHP time, database time, number of queries) is sent only to the web server (its key), never to a browser or a stranger, who could otherwise compare query counts to learn whether an email has an account; the web app logs calls over a second with method and path only | Tested: `RequestCostTest` |
| A token's "last used" time is written at most once a minute (`AccessToken`): the one-hour idle limit and the sessions page are unchanged | Tested: `RequestCostTest`, `SessionIdleTest` |
| Database connections to the same machine (`localhost`) are not encrypted unless `DB_SSLMODE` says so: the traffic never leaves the server. Any other host: `prefer`, as before | Written |
| Web app: no framing, no sniffing, HTTPS only; no tokens in `localStorage` (none found) | Build passes |
| Amounts are decimal strings end to end, never floating point | Tested (unit tests) |
| Dependency vulnerability scan in CI (`composer audit`, `npm audit`); npm scan clean on 14 Nov | In CI |

## 3. What the review found and fixed (14 Nov 2026)

| # | Finding | Severity | Fix |
|---|---|---|---|
| 1 | Any member could insert or update memberships at database level: a viewer could become owner if one controller missed a check | High | Role-aware policies and trigger (008); T26–T29 |
| 2 | Any member could move `books_closed_until` back and reopen closed books | High | `companies_guard` (008); T30 |
| 3 | `users` had no row-level security: one missing filter would expose every email and password hash | High | Policies on `users` (008); T32 |
| 4 | Any member could add a company to an organisation they could see | Medium | `company_create` policy (008); T31 |
| 5 | `audit_log_verify` ran with owner rights for any company id | Low | Limited to the current company (008); T33 |
| 6 | Idempotency replay did not check the user: a colleague who learned a key could read the stored response | Medium | Same-user check |
| 7 | Tokens never expired | High | 12-hour expiry (`config/sanctum.php`) |
| 8 | Sign-in: no lockout per account, timing revealed whether an email exists, weak password rule | Medium | `AuthController` |
| 9 | Authenticator secret would be stored readable | Medium | `encrypted` cast |
| 10 | No security headers on API or web | Medium | `SecurityHeaders`, `next.config.ts` |
| 11 | Audit query filtered by document id only | Low | Company filter added |
| 12 | Any member could rename the organisation | Low | Owner/admin only (008); T30 |
| 13 | Functions with owner rights resolved names through the temporary schema | Low | `search_path = public, pg_temp` (008) |
| 14 | No statement or lock timeout on the application role | Medium | `docker/postgres/init.sql` |
| 15 | No dependency scan in CI | Medium | Added |
| 16 | Feature tests ran as the database owner, which bypasses row-level security | High | S1: owner migrates, requests run as `ledgerly_web`; `TenantIsolationTest` |

Found on 14 Nov 2026 by running the Laravel layer for the first time:

| # | Finding | Severity | Fix |
|---|---|---|---|
| 17 | `php artisan migrate` never applied `008_access_hardening.sql`: a database built through Laravel had none of findings 1–5, 12, 13 | High | Migration `2026_11_14_000000_apply_access_hardening` |
| 18 | Tests inside the compose container ran against the development database and rebuilt its schema (Laravel reads `$_SERVER` before phpunit's `<env>`) | High | `<server>` entries; test base refuses any database not named `*_test` |
| 19 | A 404 named the model class and echoed the requested id | Low | Plain `Not found.` for every API 404 |
| 20 | A request without a token and without `Accept: application/json` got a 500 (redirect to a missing login route); validation errors redirected | Medium | API errors always JSON; guests get 401 |
| 21 | Behind a load balancer the API could not see HTTPS (no HSTS) and saw every client as one address, so the per-address sign-in lockout would lock out everyone | Medium | `TRUSTED_PROXIES` |
| 22 | On the cPanel host, "grant all privileges" made the app login a member of the database-owner role: it could drop or alter the database. And `public` is writable by every login there, which the owner-rights functions searched | High | Tables in their own schema, functions search only it; `ledgerly:check-database-roles` stops any deploy whose app login could bypass row-level security. The membership itself could not stay revoked: see 23 |
| 23 | cPanel's PostgreSQL lets a login connect only as a member of the role named after the database (pg_hba `samerole`), and that role owns the database. Revoking the membership (22) left the API unable to connect at all | Medium, accepted on the cPanel host | `DB_ALLOW_OWNER_ROLE_MEMBERSHIP=true` there only: the role check reports the membership as a warning and still refuses superuser, RLS bypass, table ownership and CREATE in the schema. The tables and the `ledgerly` schema belong to the owner login, so row-level security still applies; the CI job `api-shared-host` runs every feature test with this membership in place. What remains is CREATE SCHEMA and ALTER DATABASE, reachable only through SQL injection; both connections set `search_path` themselves, so a planted database default does not reach the migrations. Goes away with S12 (on PostgreSQL 16+, `GRANT ... WITH INHERIT FALSE, SET FALSE`) |
| 24 | Two unnamed `throttle:n,1` middlewares on one route share one counter: every sign-in request was counted twice, so the limit of 10 a minute was 5, shared by register, sign-in and every other caller behind the same address | Medium | Named limiters with their own counters (`api`, `auth`), keyed by signed-in user or visitor address |
| 25 | On a host without Redis the cache (and so every rate-limit counter) lived on the request's own database connection: a failed request rolled back its own failed-attempt count | Medium | The database cache store uses its own connection (`DB_CACHE_CONNECTION=cache`). Since 21 Dec 2026 only the sign-in limits are counted there; the general limit is counted in files |
| 26 | Saving an invoice validated the request before checking the role: a member without `invoices.create` got a validation answer (422) instead of a refusal (403), and could probe the rules | Low | `SaveInvoiceRequest::authorize()` checks the permission first; found by `PermissionMatrixTest` |

## 4. Honest limits

- **Row-level security does not survive SQL injection.** The tenant context is a setting the application
  sets; SQL injected on the application's connection could set it too. The defence is that no SQL is ever
  built from input: query builder and bound parameters only. One `DB::raw($input)` undoes the tenant wall.
- **The owner role bypasses everything.** Migrations, billing and the staff console use it. Its password
  must live only in the deploy system and the staff service, never in the API's environment.
  (`DB_OWNER_URL` in `.env.example` is for local development only.)
- **On the cPanel host the API's login is a member of the database-owner role** (finding 23). It cannot read
  across companies, but SQL injected there could alter database settings or create schemas. Staging and
  early access only; S12 removes it.
- **The audit chain detects tampering, it does not prevent it** by someone with superuser access. Send a
  daily chain head (last hash per company) to storage the database administrator cannot write.
- **Nothing in the Laravel layer has run.** Every "Written" row above becomes real only when its test passes.

## 5. Before launch (blocking)

Do these in Claude Code, in this order. Each ends with a test.

| Task | What | Done when |
|---|---|---|
| ~~S1~~ | **Done 14 Nov 2026.** Run feature tests as `ledgerly_web` (migrate with the owner connection, serve requests with the application connection). Add a two-company test for **every** endpoint: company B's id in the URL, body and header returns 404 or 403, never data | The suite fails if a policy or scope is removed |
| ~~S2~~ | **Done 15 Nov 2026** (`MfaTest`, `TotpTest`, database test T36). Authenticator code (TOTP) at sign-in: enrol with QR, 10 one-time recovery codes (stored hashed), required for owner and admin, required for all staff. Code checked before the token is issued; code attempts rate-limited. **30 Nov 2026** (`AuthenticatorPolicyTest`): each company chooses who must have one (Settings → Authenticator app): owners and admins (the default), everyone, or nobody. Only owners and admins change it, and the change is audited. Whoever is not required turns theirs on or off under Sign-in security (off needs the password and a code); the API refuses to turn it off while any company of theirs requires it. The Team list shows who has one | Sign-in without a code fails for an enrolled user |
| ~~S3~~ | **Done 15 Nov 2026** (`AccountSecurityTest`, database test T37). Email verification before a company can be created; password reset with a single-use, 60-minute token; changing password or resetting it deletes all tokens; "sign out everywhere" | Tests for each |
| ~~S4~~ | **Done 15 Nov 2026** (`PermissionMatrixTest`: 9 roles x 21 routes). A permission test per route: each role in `config/permissions.php` against each route, from one table | A new route without a row fails the test |
| ~~S5~~ | **Done 17 Nov 2026** (`CorsTest`). `config/cors.php`: only `FRONTEND_URL` (no wildcard; until now the framework default answered every origin with `*`), no credentials, only the methods and headers the API uses | Request from another origin is refused |
| S6 | **Done 18 Nov 2026, with one limit** (checked in a real browser: 0 violations, scripts working). Every page sends a Content-Security-Policy:
  - scripts, images and connections only from this site;
  - styles and fonts from this site and Google Fonts only;
  - no eval, no plugins (`object-src 'none'`), no framing, and no `<base>` or form posts elsewhere;
  - every script file checked by its SHA-256 hash (`experimental.sri`).
  - 5 Dec 2026, for Report an issue (127):
    - connections may also reach Google Fonts, so the screenshot drawn from the page embeds the fonts it shows;
    - recordings play from this site or a `blob:` (`media-src 'self' blob:`);
    - the microphone is allowed for this site only (`Permissions-Policy: microphone=(self)`), and the browser asks the person first.
  The limit: inline scripts are allowed. Pages are prerendered and streamed (`cacheComponents`, Partial Prerendering), which Next.js documents as incompatible with per-request nonces, and the streamed parts are put in place by inline scripts. A nonce policy needs the app rendered fully dynamically: revisit if `cacheComponents` is ever dropped.
  The token is in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie set by the Next.js server, never readable by page script (`src/lib/session.ts`). | No token in `localStorage` or page source |
| ~~S7~~ | **Done 18 Nov 2026** (063, T89, `AttachmentTest`): files attached to invoices, bills and expenses. The type is decided by the file's first bytes (PDF, PNG, JPEG or WebP only; a PDF carrying JavaScript, launch actions, embedded files, rich media or XFA is refused), 10 MB at most, saved under the extension of what it is; stored outside the web root in `storage/app/private/attachments/<company>/<random 40 hex>` (folders 0700, files 0600), never run, resized or rewritten; the database knows each file (company, document, type, size, SHA-256, key) under row-level security, at most 20 a document, never changed or deleted (removed once, the file kept); seeing them takes the document's view permission, adding or removing its write permission (checked first), uploads limited to 60 an hour per person and refused for the shared demo accounts; served only by the API as a download (`nosniff`, `no-store`, `default-src 'none'`), passed on by the web under the user's own session (no public or signed link exists); the web's upload route takes only its own forms (SameSite=Lax session, Origin checked) and answers with fixed flags. The one other upload, a bank statement, is read as text and never kept; report and company-data CSVs neutralise formula cells. Files are not yet in the backups (`docs/runbook/backups.md`) | `AttachmentTest`: a script disguised as a PDF and a PDF with JavaScript are refused |
| ~~S8~~ | **Done 18 Nov 2026** (066, T92, `StaffConsoleTest`): the staff console, inside the API under `/api/v1/staff` and the web under `/staff`, read only. Staff have their own table (`staff_users`), never a customer account: an account is made, re-sent or deactivated only by the owner through `ledgerly:staff` (the `staff.yml` workflow, owner connection), which emails a single-use setup link valid 48 hours; the person chooses a password (14 characters or more, mixed case and digits, stored bcrypt) and enrols an authenticator (secret stored encrypted, each code usable once). Every staff route answers 404 unless the caller's address is in `STAFF_ALLOWED_IPS` (empty, the default, means closed). Sign-in takes email, password and code; the token is 64 random hex, kept hashed, checked by the database on every request, valid 8 hours, never a Sanctum token (a customer token is refused, and a staff token is not one). A support session needs one company and a reason (10–300 characters), ends after 60 minutes (2 hours at most, enforced by the database) or when ended; its view runs in a `READ ONLY` transaction (company, document counts, journal entries, trial balance, latest audit records), so nothing can be posted. Every sign-in, failed sign-in, setup, session, view and sign-out goes into `staff_log`, which is append-only; the staff tables are under row-level security and the application role can only call their functions and add log rows. The web keeps the staff token in its own `HttpOnly`, `SameSite=Strict` cookie scoped to `/staff` | `StaffConsoleTest`: closed by default, a customer token refused, a reused code refused, deactivation immediate, the log in order |
| ~~S8b~~ | **Done 5 Dec 2026** (127, T171, `IssueReportTest`, `StaffIssueTest`): Report an issue, for the testing phase. A signed-in member (`company.view`) sends a note, a screenshot and a voice message with the page's path. The path must be inside the app (no scheme, no `//`, no backslash or spaces), and query parameters that may carry a secret (`token`, `code`, `signature`, `secret`, `password`, `key`) are dropped. Browser details are kept only from a fixed list of short fields. Files are checked like attachments (S7): the type comes from the first bytes (PNG, JPEG or WebP for the screenshot; WebM, Ogg or MP4 audio for the voice), 5 MB at most, in the same private storage under `issues/`, never run, at most 20 sends an hour per person, refused for the shared demo accounts. Row-level security shows each report only to its reporter in that company; colleagues see nothing. The application cannot set a status, change or delete a report, a file or the thread. The reporter answers through `issue_report_answer()` (confirm, close, reopen with a reason, withdraw a new one). Staff read and move reports only through token-checked `staff_issue_*` functions (in progress, fixed, declined with a reason, reply); each step goes in the staff log, and the reporter is emailed. A report opens nothing else of the company's books to staff. Every reporter step is audited. The feature is switched by `ISSUE_REPORTS_ENABLED` and by each company's setting (audited) | `IssueReportTest`: another site's address, a mistyped file, a colleague and another company are all refused; T171: the application cannot mark its own report fixed |
| ~~S8c~~ | **Done 6 Dec 2026, the owner's decision for the testing phase** (128, T172, `StaffConsoleTest`): the staff console may run on a password only. `STAFF_ALLOWED_IPS=*` opens it to any address (empty still closes it, as it ships), and `STAFF_REQUIRE_CODE=false` lets a new staff account be set up and sign in without an authenticator. What stays: accounts are made only by the operator (`staff.yml`); passwords are 14 characters or more with mixed case and a number, kept as bcrypt; five wrong tries for one email lock it for 15 minutes, on top of ten sign-in requests a minute per address; tokens last 8 hours and are checked by the database; every step, failures included, is in the append-only staff log. An account that has an authenticator still needs its code, and the database refuses a secret without a password or without its first code. **Risk accepted by the owner:** a leaked staff password opens every company's issue reports and read-only support sessions. Before launch, set `STAFF_REQUIRE_CODE=true` and re-send each staff setup link (`staff.yml`, resend), and list the support addresses in `STAFF_ALLOWED_IPS` | `StaffConsoleTest` (password-only setup and sign-in, the lock, codes back on refuse a password-only account, closed when empty); T172 |
| ~~S8d~~ | **Done 10 Dec 2026, the owner's decision** (145, T189, `StaffResetAuthenticatorTest`): support staff reset a lost authenticator. Someone who lost the phone with their authenticator app and has no recovery code left writes to support; staff check who they are, then reset it in the staff console (`/staff/authenticator`). It is the console's one power to change a customer's account, and it changes only the second factor. **Who:** a signed-in staff member, from an allowed address; the database checks the staff token itself (`staff_reset_authenticator()`, `SECURITY DEFINER`, granted to the application role only), so a customer, an owner included, cannot call it, and the application role cannot do it for a staff member who is not signed in. Never the staff member's own customer account, and never an account without a working authenticator (nothing to reset). At most 10 resets an hour per staff member (database), ten requests a minute per address (API). **What is needed:** the exact email address of the account, a reason, and how the person's identity was checked, 10 to 300 characters each. The console first names the account (name, email, companies and roles, unused recovery codes) for the staff member to confirm; an address that is no account is said plainly, as elsewhere in the console (staff are signed in and every lookup is logged). **What it does:** clears the authenticator secret, its confirmation and last step, deletes the recovery codes, and ends every sign-in (all the person's API tokens, the remember token), so whoever holds the old phone or an open session is cut off; a sign-in waiting for a code fails too. **What it never touches:** the password, the email address, memberships, roles, any company's books or settings, anyone else's account. **The record:** the function itself writes the append-only staff log (who, when, whom, the reason, how identity was checked, what was ended) in the same transaction, so there is no reset without its record; each company the person is an active member of gets an audit record `authenticator_reset` (by the system, naming the member; the staff member's reason stays in the staff log); lookups and refused tries are in the staff log too (an unknown address as a hash). **The person is told** by email at the account's address: reset by support, the date, sign in with the password and set the app up again, and what to do if they did not ask; the email has no link. **Afterwards** the password alone signs in; a company that requires an authenticator for the person's role answers `MfaEnrolmentRequired` until they set one up (unchanged S2 behaviour). **Risk accepted by the owner:** until the person sets the app up again the account is protected by its password only, and a staff member who is deceived (or whose own account is taken over, see S8c) can remove a customer's second factor; that still needs the customer's password to get in, leaves the email and the two records, and is why the identity check must not rely on the mailbox that asked. Before launch, with S8c: staff codes on and the address list set | `StaffResetAuthenticatorTest`: a customer's token, a wrong and an ended staff token, a missing reason or check are refused; another person and another company are untouched; T189 |
| S9 | **Start-up check done 17 Nov 2026** (`ProductionChecksTest`, `ProductionBootTest`): in production the API refuses to start with `APP_DEBUG` on, without `APP_KEY`, or with `DB_OWNER_PASSWORD` set while serving requests or in a cached configuration (a deploy's migrations alone may have it). Still open: per-company e-invoicing and WhatsApp credentials encrypted in a secret store. Secrets: `APP_KEY`, database passwords, e-invoicing and WhatsApp credentials in the host's secret store; per-company authority credentials encrypted; `APP_DEBUG=false`; a start-up check refuses to boot in production with debug on or the owner password present | Boot check test |
| ~~S10~~ | **Done 17 Nov 2026** (`SecretsNeverLoggedTest`): a whole account life (sign-up, wrong and right passwords, authenticator, codes, recovery codes, reset link, password change) leaves no password, token, challenge, secret or code in the log; sign-ins, failed sign-ins (with a hash of the address typed and the visitor address), lockouts, wrong codes and account changes are logged; role changes, period reopening and exports are in the audit log. Alerts on repeated failures and on a `ledger_verify` or audit-chain failure belong with S12's monitoring | Log scrub test |
| S11 | **Built 17 Nov 2026, live once set up** (docs/runbook/backups.md):
  - Nightly, `pg_dump` of Evenbooks' schema is taken with the owner password over stdin (never stored on the server).
  - It is encrypted with age before it touches a disk, then uploaded to a private Cloudflare R2 bucket for 35 days.
  - Each company's audit chain head is stored beside it, out of the database administrator's reach.
  - Monthly, `restore-drill.yml` decrypts the newest copy, restores it into a throwaway PostgreSQL and runs `ledger_verify` and `audit_log_verify` for every company.
  - Rehearsed locally end to end.
  - Still open: point-in-time recovery (needs WAL archiving, which the cPanel host does not offer).
 Backups: encrypted, off-site, point-in-time recovery; a restore is tested monthly; daily audit-chain heads stored where the DBA cannot write | A restore drill on record |
| S12 | Hosting: TLS 1.2+ only, HSTS, database and Redis on a private network, PgBouncer in transaction mode, firewall or CDN rate limiting, automatic security updates | Deployment checklist signed |
| ~~S13~~ | **Done 17 Nov 2026** (`JobIsolationTest`). The one queued job (`SubmitEInvoice`) sets the tenant from the company id it was queued with, inside one transaction; queued for company A with company B's submission, it finds nothing and changes nothing; the scheduled saved-report sender reads only due ids, then works inside each report's own company | Job isolation test |
| S14 | Independent penetration test before the first paying customer; fix all high and medium findings | Report on file |
| ~~S16~~ | **Done 15 Nov 2026** (`SignInLimitsTest`). Sign-in lockout per person, not per web server: the web app signs people in from the server, so the API's per-address limits (10 sign-ins a minute, lockout after 20 failures) currently count everyone together, and 20 wrong passwords lock all users out for 15 minutes. Have the web server pass the visitor's address (from Cloudflare's `CF-Connecting-IP`) on a request the API can authenticate as coming from the web server, and limit on that. **25 Nov 2026:** without Cloudflare in front (evenbooks.net), the address is the one the server in front added last to `X-Forwarded-For`; the first entry, and `CF-Connecting-IP`, are whatever the visitor sent (`clientAddress.ts`, its test). `LEDGERLY_BEHIND_CLOUDFLARE=true` switches back to Cloudflare's header | Lockout test with two visitor addresses |
| S15 | Data protection (Ethiopia Proclamation 1321/2024): legal opinion on where data may be hosted, privacy notice, data-export and account-closure process, breach-notification procedure | Opinion and documents on file |

## 6. Rules for every change

1. No SQL built from input. Query builder or bound parameters only.
2. Every new table: `company_id`, row-level security policy, explicit grant, and a line in T35's expectations.
3. Every new route: inside `auth:sanctum` + `tenant.tx` + `company`, starts with `authorizeCompany(...)`, validates every field, and gets a two-company test and a permission test.
4. Never trust an id from the client: load it through a model (scoped) or filter by the current company.
5. The ledger, audit log, stock moves and document versions are append-only. No migration, job or support tool edits them; corrections are new entries.
6. No rule that protects the books gets a feature switch or a staff override.
7. Secrets never enter git, logs, error messages or API responses.
8. Money is a decimal string with 2 places. Never a float.
9. A security control is not done until a test fails without it.

## 7. Reporting a problem

Until a security contact address exists: tell the founder directly, do not open a public issue.
