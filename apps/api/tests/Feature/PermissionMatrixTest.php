<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\User;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Routing\Middleware\ThrottleRequestsWithRedis;
use Illuminate\Routing\Route;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Tests\CompanyFixtures;
use Tests\RefreshLedgerDatabase;
use Tests\TestCase;

/**
 * SECURITY.md S4: every role against every company route, from one table.
 *
 * ROUTES says which permission each route asks for. For each role in config/permissions.php the test calls
 * every route as a member with that role: a role that lacks the permission gets 403, a role that has it gets
 * anything else (200, 201, or 422 for the empty body the test sends). A route missing from the table fails
 * the test, so a new route cannot ship without deciding who may use it.
 */
final class PermissionMatrixTest extends TestCase
{
    use CompanyFixtures;
    use RefreshLedgerDatabase;

    /**
     * "METHOD uri" => the permission its controller asks for first ("a|b": any one of them; refused, it names the first).
     * "a&b": it asks for a, then for b (the assistant's routes: assistant.use, then the permission of what they read);
     * a role needs both, and refused it names the first it lacks.
     */
    private const ROUTES = [
        'GET api/v1/company' => 'company.view',
        'GET api/v1/people' => 'company.view',
        'GET api/v1/members' => 'users.manage',
        'GET api/v1/subscription' => 'company.view',
        // 127: Report an issue, for everyone who works in the company; each sees only their own reports.
        'GET api/v1/issue-reports/status' => 'company.view',
        'GET api/v1/issue-reports' => 'company.view',
        'GET api/v1/issue-reports/{report}' => 'company.view',
        'GET api/v1/issue-reports/{report}/files/{file}' => 'company.view',
        'POST api/v1/issue-reports' => 'company.view',
        'POST api/v1/issue-reports/{report}/answer' => 'company.view',
        // 165: prepared with the assistant, for every role; the record's own view permission is asked for next.
        'POST api/v1/assist/events' => 'assistant.use',
        'POST api/v1/assist/on-device' => 'assistant.use',
        'POST api/v1/assist/questions' => 'assistant.use',
        // The assistant's lookup of a document by number, for every role; each kind's own view permission is asked for next.
        'GET api/v1/assist/documents' => 'assistant.use',
        // Ctrl+K's lookup by number (step 13), for every role; each kind is read only for a role that may open its list (DocumentSearchTest).
        'GET api/v1/search/documents' => 'company.view',
        // Suggestions for a form, and the answer to one, for every role; the form's own create permission is asked for next.
        'GET api/v1/assist/suggestions' => 'assistant.use&bills.create',   // the fixture asks for a bill's
        'POST api/v1/assist/suggestions/answer' => 'assistant.use',
        // Checks before saving, for every role; the form's own create permission is asked for next.
        'POST api/v1/assist/check' => 'assistant.use',
        // Why a profit and loss row changed, for every role; reports.view is asked for next.
        'GET api/v1/assist/explain' => 'assistant.use&reports.view',
        // What needs attention, and putting a notice aside, for every role; reports.view is asked for next, then each notice's module.
        'GET api/v1/assist/insights' => 'assistant.use&reports.view',
        'POST api/v1/assist/insights/dismiss' => 'assistant.use&reports.view',
        'GET api/v1/assist/collections' => 'assistant.use&invoices.view',
        // What a draft would post (step 11): the permission that approves or posts it, after assistant.use. The fixtures'
        // documents for these routes are drafts, so each preview is worked out for real and nothing of it is kept.
        'GET api/v1/invoices/{invoice}/posting-preview' => 'assistant.use&invoices.approve',
        'GET api/v1/bills/{bill}/posting-preview' => 'assistant.use&bills.approve',
        'GET api/v1/expenses/{expense}/posting-preview' => 'assistant.use&expenses.create',
        'GET api/v1/sales-receipts/{salesReceipt}/posting-preview' => 'assistant.use&invoices.create&payments.receive',
        'POST api/v1/members/invitations' => 'users.manage',
        'GET api/v1/company/export' => 'company.export',
        'PUT api/v1/members/{membership}' => 'users.manage',
        'PUT api/v1/members/{membership}/balances' => 'users.manage',
        'POST api/v1/members/{membership}/resend' => 'users.manage',
        'POST api/v1/members/{membership}/deactivate' => 'users.manage',
        'POST api/v1/members/{membership}/reactivate' => 'users.manage',
        'PUT api/v1/company' => 'company.manage',
        'PUT api/v1/company/period-lock' => 'periods.close',
        'GET api/v1/close-checklist' => 'periods.close',
        'GET api/v1/fiscal-years' => 'accounting.view',
        'GET api/v1/fiscal-years/{fiscalYear}/closing' => 'periods.close',
        'POST api/v1/fiscal-years/{fiscalYear}/close' => 'periods.close',
        'POST api/v1/fiscal-years/{fiscalYear}/reopen' => 'periods.reopen',
        'GET api/v1/currencies' => 'company.view',
        'PUT api/v1/currencies' => 'company.manage',
        'GET api/v1/exchange-rates' => 'company.view',
        'GET api/v1/exchange-rates/for-date' => 'company.view',
        'POST api/v1/exchange-rates' => 'accounting.rates',
        'GET api/v1/dimensions' => 'company.view',
        'POST api/v1/dimensions' => 'accounting.dimensions',
        'PUT api/v1/dimensions/{dimension}' => 'accounting.dimensions',
        'GET api/v1/numbering' => 'company.view',
        'PUT api/v1/numbering' => 'company.manage',
        // Read-only checks while a form is filled in. The other party's number is read only for a role that may enter that kind.
        'GET api/v1/numbering/check' => 'company.view',
        'GET api/v1/numbering/reference-check' => 'company.view&expenses.create',   // the fixture asks about an expense
        'GET api/v1/payment-terms' => 'company.view',
        'GET api/v1/customer-statements' => 'contacts.view',
        'GET api/v1/supplier-statements' => 'contacts.view',
        'POST api/v1/customer-statements/email' => 'invoices.create',
        'POST api/v1/payment-terms' => 'company.manage',
        'PUT api/v1/payment-terms/{paymentTerm}' => 'company.manage',
        // 173: the company's payment methods; a method of its own is added by whoever records money paid or received.
        'GET api/v1/payment-methods' => 'company.view',
        'POST api/v1/payment-methods' => 'payment_methods.create',
        'PUT api/v1/payment-methods/{paymentMethod}' => 'company.manage',
        'GET api/v1/opening-balances' => 'accounting.view',
        'PUT api/v1/opening-balances' => 'accounting.opening',
        'POST api/v1/opening-balances/invoices' => 'accounting.opening',
        'POST api/v1/opening-balances/bills' => 'accounting.opening',
        'POST api/v1/opening-balances/credits' => 'accounting.opening',
        'POST api/v1/opening-balances/lock' => 'company.lock_opening',   // 168: owner and admin only

        'GET api/v1/accounts' => 'company.view',
        'GET api/v1/chart' => 'accounting.view',
        'GET api/v1/tags' => 'company.view',
        'POST api/v1/tags' => 'accounting.dimensions',
        'PUT api/v1/tags/{tag}' => 'accounting.dimensions',
        'GET api/v1/reports/by-tag' => 'reports.view',
        'GET api/v1/invoices/{invoice}/tags' => 'invoices.view',
        'PUT api/v1/invoices/{invoice}/tags' => 'invoices.create',
        'GET api/v1/bills/{bill}/tags' => 'bills.view',
        'PUT api/v1/bills/{bill}/tags' => 'bills.create',
        'GET api/v1/expenses/{expense}/tags' => 'expenses.view',
        'PUT api/v1/expenses/{expense}/tags' => 'expenses.create',
        'GET api/v1/journal-entries/{entry}/tags' => 'accounting.view',
        'PUT api/v1/journal-entries/{entry}/tags' => 'journals.create',
        'GET api/v1/chart/industries' => 'accounting.view',
        'POST api/v1/chart/industry-accounts' => 'accounting.chart',
        'GET api/v1/chart/standard' => 'accounting.view',
        'POST api/v1/chart/standard-accounts' => 'accounting.chart',
        'POST api/v1/accounts' => 'accounting.chart',
        'PUT api/v1/accounts/{account}' => 'accounting.chart',
        'POST api/v1/accounts/{account}/make-money-account' => 'banking.manage',
        'GET api/v1/accounts/{account}/move-to-control' => 'journals.create',
        'POST api/v1/accounts/{account}/move-to-control' => 'journals.create',
        'GET api/v1/journal-entries' => 'accounting.view',
        'POST api/v1/journal-entries' => 'journals.create',
        'POST api/v1/journal-entries/reclassify' => 'journals.create',
        'GET api/v1/journal-entries/{entry}' => 'accounting.view',
        'PUT api/v1/journal-entries/{entry}' => 'journals.create',
        'GET api/v1/journal-entries/reference' => 'accounting.view',
        'GET api/v1/journal-entries/{entry}/history' => 'accounting.view',
        'GET api/v1/journal-entries/review' => 'accounting.view',
        'POST api/v1/journal-entries/{entry}/review' => 'journals.review',
        'GET api/v1/journal-requests' => 'accounting.view',
        'GET api/v1/revaluations' => 'accounting.view',
        'GET api/v1/revaluations/preview' => 'accounting.revalue',
        'POST api/v1/revaluations' => 'accounting.revalue',
        'POST api/v1/accounts/{account}/clear-remainder' => 'accounting.revalue',   // 137
        'POST api/v1/credit-applications/{application}/exchange-difference' => 'accounting.revalue',   // 169
        'GET api/v1/journal-requests/{journalRequest}' => 'accounting.view',
        'POST api/v1/journal-requests/{journalRequest}/approve' => 'journals.approve',
        'POST api/v1/journal-requests/{journalRequest}/reject' => 'journals.approve',
        'POST api/v1/journal-requests/{journalRequest}/withdraw' => 'journals.create',
        'GET api/v1/fiscal-years/{fiscalYear}/adjusted-trial-balance' => 'accounting.view',
        'POST api/v1/fiscal-years/{fiscalYear}/adjustments' => 'periods.reopen',
        'POST api/v1/fiscal-years/{fiscalYear}/finalise' => 'periods.reopen',
        'GET api/v1/recurring-journals' => 'accounting.view',
        'POST api/v1/recurring-journals' => 'journals.create',
        'POST api/v1/recurring-journals/post-due' => 'journals.create',
        'GET api/v1/recurring-journals/{recurringJournal}' => 'accounting.view',
        'PUT api/v1/recurring-journals/{recurringJournal}' => 'journals.create',
        'POST api/v1/recurring-journals/{recurringJournal}/pause' => 'journals.create',
        'POST api/v1/recurring-journals/{recurringJournal}/resume' => 'journals.create',
        'POST api/v1/journal-entries/{entry}/reverse' => 'journals.create',

        'GET api/v1/tax-rates' => 'company.view',
        'POST api/v1/tax-rates' => 'tax.manage',
        'GET api/v1/fixed-assets' => 'assets.view',
        'GET api/v1/fixed-assets/tax-depreciation' => 'assets.view',
        'POST api/v1/fixed-assets' => 'assets.manage',
        'GET api/v1/fixed-assets/{fixedAsset}' => 'assets.view',
        'PUT api/v1/fixed-assets/{fixedAsset}' => 'assets.manage',
        'POST api/v1/fixed-assets/{fixedAsset}/dispose' => 'assets.manage',
        'GET api/v1/depreciation/preview' => 'assets.view',
        'POST api/v1/depreciation-runs' => 'assets.depreciate',
        'GET api/v1/projects' => 'projects.view',
        'POST api/v1/projects' => 'projects.manage',
        'GET api/v1/projects/{project}' => 'projects.view',
        'PUT api/v1/projects/{project}' => 'projects.manage',
        'PUT api/v1/projects/{project}/grant' => 'projects.manage',
        'GET api/v1/projects/{project}/donor-report' => 'projects.view',
        'POST api/v1/projects/{project}/milestones' => 'projects.manage',
        'PUT api/v1/projects/{project}/milestones/{milestone}' => 'projects.manage',
        'DELETE api/v1/projects/{project}/milestones/{milestone}' => 'projects.manage',
        'POST api/v1/projects/{project}/milestones/{milestone}/bill' => 'projects.manage',
        'POST api/v1/projects/{project}/bill-time' => 'projects.manage',
        'GET api/v1/time-entries' => 'projects.time',
        'POST api/v1/time-entries' => 'projects.time',
        'PUT api/v1/time-entries/{timeEntry}' => 'projects.time',
        'DELETE api/v1/time-entries/{timeEntry}' => 'projects.time',
        'GET api/v1/tax/worksheet' => 'tax.view',
        'GET api/v1/tax/calendar' => 'tax.view',
        'GET api/v1/tax/audit-file' => 'tax.view',
        'GET api/v1/tax-returns' => 'tax.view',
        'POST api/v1/tax-returns' => 'tax.file',
        'GET api/v1/tax-returns/{taxReturn}' => 'tax.view',
        'POST api/v1/tax-returns/{taxReturn}/settle' => 'tax.file',
        'GET api/v1/tax-returns/{taxReturn}/settle-preview' => 'tax.file',
        'POST api/v1/tax/withholding/clear' => 'tax.file',   // 172: tax customers withheld, cleared
        'POST api/v1/tax/withholding/cleared/{entry}/reverse' => 'tax.file',

        'GET api/v1/customers' => 'contacts.view',
        'POST api/v1/customers' => 'contacts.create',
        'GET api/v1/customers/{customer}' => 'contacts.view',
        'GET api/v1/customers/{customer}/statement' => 'contacts.view',
        // 141: open items used against each other. Either payment permission opens apply and un-apply; the record's side decides.
        'GET api/v1/customers/{customer}/open-items' => 'payments.receive',
        'GET api/v1/suppliers/{supplier}/open-items' => 'payments.pay',
        'POST api/v1/open-items/apply' => 'payments.receive|payments.pay',
        'POST api/v1/open-items/unapply' => 'payments.receive|payments.pay',
        'PUT api/v1/customers/{customer}' => 'contacts.edit',

        'GET api/v1/invoices' => 'invoices.view',
        'POST api/v1/invoices' => 'invoices.create',
        'GET api/v1/invoices/{invoice}' => 'invoices.view',
        'PUT api/v1/invoices/{invoice}' => 'invoices.create',   // a draft, as here; a posted invoice asks for transactions.edit
        'POST api/v1/invoices/{invoice}/submit' => 'invoices.create',
        'POST api/v1/invoices/{invoice}/reject' => 'invoices.approve',
        'POST api/v1/invoices/{invoice}/approve' => 'invoices.approve',
        'POST api/v1/invoices/{invoice}/remind' => 'invoices.create',
        'POST api/v1/invoices/{invoice}/email' => 'invoices.create',
        'GET api/v1/invoices/{invoice}/attachments' => 'invoices.view',
        'POST api/v1/invoices/{invoice}/attachments' => 'invoices.create',
        'GET api/v1/bills/{bill}/attachments' => 'bills.view',
        'POST api/v1/bills/{bill}/attachments' => 'bills.create',
        'GET api/v1/expenses/{expense}/attachments' => 'expenses.view',
        'POST api/v1/expenses/{expense}/attachments' => 'expenses.create',
        'GET api/v1/quotes/{quote}/attachments' => 'invoices.view',
        'POST api/v1/quotes/{quote}/attachments' => 'invoices.create',
        'GET api/v1/sales-orders/{salesOrder}/attachments' => 'invoices.view',
        'POST api/v1/sales-orders/{salesOrder}/attachments' => 'invoices.create',
        'GET api/v1/purchase-orders/{purchaseOrder}/attachments' => 'bills.view',
        'POST api/v1/purchase-orders/{purchaseOrder}/attachments' => 'bills.create',
        'GET api/v1/sales-receipts/{salesReceipt}/attachments' => 'invoices.view',
        'POST api/v1/sales-receipts/{salesReceipt}/attachments' => 'invoices.create',
        'GET api/v1/attachments/{attachment}' => 'invoices.view',   // the fixture's file is on an invoice; a bill's needs bills.view
        'POST api/v1/attachments/{attachment}/remove' => 'invoices.create',
        'POST api/v1/imports/customers' => 'contacts.create',
        'POST api/v1/imports/suppliers' => 'contacts.create',
        'POST api/v1/imports/items' => 'inventory.items',
        'POST api/v1/imports/accounts' => 'accounting.chart',
        'POST api/v1/imports/opening-balances' => 'accounting.opening',
        'POST api/v1/imports/open-invoices' => 'accounting.opening',
        'POST api/v1/imports/open-bills' => 'accounting.opening',
        'POST api/v1/imports/bank-accounts' => 'banking.manage',
        'POST api/v1/imports/stock-on-hand' => 'inventory.adjust',
        'POST api/v1/imports/fixed-assets' => 'assets.manage',
        'GET api/v1/imports/customers/columns' => 'contacts.create',
        'GET api/v1/imports/suppliers/columns' => 'contacts.create',
        'GET api/v1/imports/items/columns' => 'inventory.items',
        'GET api/v1/imports/accounts/columns' => 'accounting.chart',
        'GET api/v1/imports/opening-balances/columns' => 'accounting.opening',
        'GET api/v1/imports/open-invoices/columns' => 'accounting.opening',
        'GET api/v1/imports/open-bills/columns' => 'accounting.opening',
        'GET api/v1/imports/bank-accounts/columns' => 'banking.manage',
        'GET api/v1/imports/stock-on-hand/columns' => 'inventory.adjust',
        'GET api/v1/imports/fixed-assets/columns' => 'assets.manage',
        'GET api/v1/imports/journals/columns' => 'journals.create',
        'POST api/v1/invoices/{invoice}/retention' => 'payments.receive',
        'POST api/v1/invoices/{invoice}/retention/release' => 'payments.receive',
        'POST api/v1/invoices/{invoice}/void' => 'transactions.edit',
        'POST api/v1/documents/{document}/number' => 'transactions.edit',
        'POST api/v1/documents/{document}/withholding-certificate' => 'transactions.edit',   // 181: the certificate number, once known
        'GET api/v1/invoices/{invoice}/history' => 'invoices.view',
        'GET api/v1/invoices/{invoice}/pdf' => 'invoices.view',
        'GET api/v1/invoices/{invoice}/delivery-note.pdf' => 'invoices.view',   // 153: on paper, no prices
        'GET api/v1/sales-receipts/{salesReceipt}/delivery-note.pdf' => 'invoices.view',

        'POST api/v1/invoices/{invoice}/credit-notes' => 'invoices.create',
        'GET api/v1/quotes' => 'invoices.view',
        'POST api/v1/quotes' => 'invoices.create',
        'GET api/v1/quotes/{quote}' => 'invoices.view',
        'PUT api/v1/quotes/{quote}' => 'invoices.create',
        'POST api/v1/quotes/{quote}/accept' => 'invoices.create',
        'POST api/v1/quotes/{quote}/cancel' => 'invoices.create',
        'POST api/v1/quotes/{quote}/convert' => 'invoices.create',
        'POST api/v1/quotes/{quote}/email' => 'invoices.create',
        'POST api/v1/quotes/{quote}/share' => 'invoices.create',
        'POST api/v1/invoices/{invoice}/share' => 'invoices.create',
        'GET api/v1/company/logo' => 'company.view',
        'POST api/v1/company/logo' => 'company.manage',
        'POST api/v1/company/archive' => 'company.manage',
        'POST api/v1/demo/start-fresh' => 'company.manage',
        'POST api/v1/demo/fill' => 'company.manage',
        'POST api/v1/company/logo/remove' => 'company.manage',
        'GET api/v1/quotes/{quote}/history' => 'invoices.view',
        'GET api/v1/quotes/{quote}/pdf' => 'invoices.view',
        'GET api/v1/sales-orders' => 'invoices.view',
        'POST api/v1/sales-orders' => 'invoices.create',
        'GET api/v1/sales-orders/back-orders' => 'invoices.view',
        'GET api/v1/sales-orders/{salesOrder}' => 'invoices.view',
        'POST api/v1/sales-orders/{salesOrder}/close' => 'invoices.create',
        'POST api/v1/sales-orders/{salesOrder}/deposit' => 'payments.receive',   // 161
        'PUT api/v1/sales-orders/{salesOrder}' => 'invoices.create',
        'POST api/v1/sales-orders/{salesOrder}/accept' => 'invoices.create',
        'POST api/v1/sales-orders/{salesOrder}/cancel' => 'invoices.create',
        'POST api/v1/sales-orders/{salesOrder}/convert' => 'invoices.create',
        'POST api/v1/sales-orders/{salesOrder}/email' => 'invoices.create',
        'GET api/v1/sales-orders/{salesOrder}/history' => 'invoices.view',
        'GET api/v1/sales-orders/{salesOrder}/pdf' => 'invoices.view',
        'POST api/v1/quotes/{quote}/send' => 'invoices.create',
        'POST api/v1/quotes/{quote}/decline' => 'invoices.create',
        'POST api/v1/quotes/{quote}/extend' => 'invoices.create',
        'GET api/v1/credit-notes' => 'invoices.view',
        'POST api/v1/credit-notes/{creditNote}/apply' => 'payments.receive',

        'GET api/v1/suppliers' => 'contacts.view',
        'POST api/v1/suppliers' => 'contacts.create',
        'GET api/v1/suppliers/{supplier}' => 'contacts.view',
        'PUT api/v1/suppliers/{supplier}' => 'contacts.edit',

        'GET api/v1/purchase-orders' => 'bills.view',
        'POST api/v1/purchase-orders' => 'bills.create',
        'GET api/v1/purchase-orders/open' => 'bills.view',
        'GET api/v1/purchase-orders/{purchaseOrder}' => 'bills.view',
        'PUT api/v1/purchase-orders/{purchaseOrder}' => 'bills.create',
        'POST api/v1/purchase-orders/{purchaseOrder}/issue' => 'bills.create',
        'POST api/v1/purchase-orders/{purchaseOrder}/cancel' => 'bills.create',
        'POST api/v1/purchase-orders/{purchaseOrder}/bill' => 'bills.create',
        'POST api/v1/purchase-orders/{purchaseOrder}/close' => 'bills.create',
        'GET api/v1/purchase-orders/{purchaseOrder}/history' => 'bills.view',
        'GET api/v1/purchase-orders/{purchaseOrder}/pdf' => 'bills.view',   // step 7
        'POST api/v1/purchase-orders/{purchaseOrder}/email' => 'bills.create',
        'POST api/v1/purchase-orders/{purchaseOrder}/receive' => 'inventory.receive',
        'GET api/v1/sales-receipts' => 'invoices.view',
        'POST api/v1/invoices/{invoice}/repeat' => 'invoices.create',
        'GET api/v1/recurring-invoices' => 'invoices.view',
        'GET api/v1/recurring-invoices/{recurringInvoice}' => 'invoices.view',
        'POST api/v1/recurring-invoices/{recurringInvoice}/pause' => 'invoices.create',
        'POST api/v1/recurring-invoices/{recurringInvoice}/resume' => 'invoices.create',
        'POST api/v1/recurring-invoices/{recurringInvoice}/make-due' => 'invoices.create',
        'GET api/v1/invoices/{invoice}/write-offs' => 'invoices.view',
        'POST api/v1/invoices/{invoice}/write-offs' => 'invoices.approve',
        'POST api/v1/invoices/{invoice}/write-offs/reverse' => 'invoices.approve',
        'GET api/v1/invoices/{invoice}/interest' => 'invoices.view',
        'POST api/v1/invoices/{invoice}/interest' => 'invoices.create',
        'POST api/v1/invoices/{invoice}/batch' => 'invoices.create',
        'POST api/v1/sales-receipts/{salesReceipt}/credit-notes' => 'invoices.create',
        'POST api/v1/payments-made/batch' => 'payments.pay',
        'GET api/v1/payments-made/bank-file' => 'payments.pay',
        'POST api/v1/imports/journals' => 'journals.create',
        'GET api/v1/reports/notes' => 'reports.view',
        'POST api/v1/items/{item}/variants' => 'inventory.items',
        'PUT api/v1/items/{item}/locations' => 'inventory.items',
        'POST api/v1/fixed-assets/{fixedAsset}/impair' => 'assets.manage',
        'POST api/v1/fixed-assets/{fixedAsset}/revalue' => 'assets.manage',
        'GET api/v1/leases' => 'assets.view',
        'POST api/v1/leases' => 'assets.manage',
        'GET api/v1/leases/{lease}' => 'assets.view',
        'POST api/v1/leases/{lease}/payments' => 'payments.pay',
        'POST api/v1/leases/{lease}/end' => 'assets.manage',
        'GET api/v1/items/{item}/assembly' => 'inventory.view',
        'PUT api/v1/items/{item}/assembly' => 'inventory.items',
        'POST api/v1/items/{item}/builds' => 'inventory.transfer',
        'GET api/v1/journal-entries/{entry}/attachments' => 'accounting.view',
        'POST api/v1/journal-entries/{entry}/attachments' => 'journals.create',
        'GET api/v1/purchase-requisitions' => 'bills.request',
        'POST api/v1/purchase-requisitions' => 'bills.request',
        'GET api/v1/purchase-requisitions/options' => 'bills.request',
        'GET api/v1/purchase-requisitions/{purchaseRequisition}' => 'bills.request',
        'PUT api/v1/purchase-requisitions/{purchaseRequisition}' => 'bills.request',
        'POST api/v1/purchase-requisitions/{purchaseRequisition}/submit' => 'bills.request',
        'POST api/v1/purchase-requisitions/{purchaseRequisition}/approve' => 'bills.approve',
        'POST api/v1/purchase-requisitions/{purchaseRequisition}/reject' => 'bills.approve',
        'POST api/v1/purchase-requisitions/{purchaseRequisition}/withdraw' => 'bills.request',
        'POST api/v1/purchase-requisitions/{purchaseRequisition}/order' => 'bills.create',
        'GET api/v1/expense-claims' => 'expenses.claim',
        'POST api/v1/expense-claims' => 'expenses.claim',
        'GET api/v1/expense-claims/{expenseClaim}' => 'expenses.claim',
        'GET api/v1/expense-claims/{expenseClaim}/history' => 'expenses.claim',
        'POST api/v1/expense-claims/{expenseClaim}/submit' => 'expenses.claim',
        'PUT api/v1/expense-claims/{expenseClaim}' => 'expenses.claim',   // 163
        'GET api/v1/expense-claims/{expenseClaim}/attachments' => 'expenses.claim',
        'POST api/v1/expense-claims/{expenseClaim}/attachments' => 'expenses.claim',
        'GET api/v1/price-lists' => 'inventory.view',
        'GET api/v1/price-lists/prices' => 'invoices.view',
        'POST api/v1/price-lists' => 'inventory.items',
        'GET api/v1/price-lists/{priceList}' => 'inventory.view',
        'PUT api/v1/price-lists/{priceList}' => 'inventory.items',
        'PUT api/v1/price-lists/{priceList}/prices' => 'inventory.items',
        'POST api/v1/items/{item}/units' => 'inventory.items',
        'PUT api/v1/items/{item}/components' => 'inventory.items',
        'GET api/v1/stock/batches' => 'inventory.view',
        'POST api/v1/stock/reorder/purchase-orders' => 'bills.create',
        'POST api/v1/bank-accounts/{bankAccount}/apply-rules' => 'banking.review',
        'POST api/v1/statement-lines/{statementLine}/split' => 'banking.review',
        'GET api/v1/bank-rules' => 'banking.view',
        'POST api/v1/bank-rules' => 'banking.review',
        'PUT api/v1/bank-rules/{bankRule}' => 'banking.review',
        'DELETE api/v1/bank-rules/{bankRule}' => 'banking.review',
        'POST api/v1/items/{item}/units/{unit}/archive' => 'inventory.items',
        'POST api/v1/sales-orders/{salesOrder}/deliver' => 'inventory.deliver',
        'GET api/v1/delivery-notes' => 'invoices.view',
        'GET api/v1/delivery-notes/uninvoiced' => 'invoices.view',
        'GET api/v1/delivery-notes/{deliveryNote}' => 'invoices.view',
        'GET api/v1/delivery-notes/{deliveryNote}/history' => 'invoices.view',
        'GET api/v1/delivery-notes/{deliveryNote}/pdf' => 'invoices.view',   // 153
        'POST api/v1/delivery-notes/{deliveryNote}/email' => 'invoices.create',   // step 7
        'POST api/v1/delivery-notes/{deliveryNote}/void' => 'inventory.deliver',
        'POST api/v1/delivery-notes/{deliveryNote}/received' => 'inventory.deliver',   // 162
        'POST api/v1/delivery-notes/{deliveryNote}/attachments' => 'inventory.deliver',
        'GET api/v1/delivery-notes/{deliveryNote}/attachments' => 'invoices.view',
        'POST api/v1/sales-receipts' => 'invoices.create',
        'GET api/v1/sales-receipts/{salesReceipt}' => 'invoices.view',
        'PUT api/v1/sales-receipts/{salesReceipt}' => 'invoices.create',   // a draft, as here; payments.receive too, as recording one. Posted: transactions.edit
        'POST api/v1/sales-receipts/{salesReceipt}/post' => 'invoices.create',
        'GET api/v1/sales-receipts/{salesReceipt}/history' => 'invoices.view',
        'GET api/v1/sales-receipts/{salesReceipt}/pdf' => 'invoices.view',   // step 7
        'POST api/v1/sales-receipts/{salesReceipt}/void' => 'transactions.edit',
        'GET api/v1/goods-receipts' => 'bills.view',
        'GET api/v1/goods-receipts/unbilled' => 'bills.view',
        'GET api/v1/goods-receipts/{goodsReceipt}' => 'bills.view',
        'GET api/v1/goods-receipts/{goodsReceipt}/history' => 'bills.view',
        'POST api/v1/goods-receipts/{goodsReceipt}/void' => 'inventory.receive',
        'GET api/v1/bills' => 'bills.view',
        'POST api/v1/bills' => 'bills.create',
        'GET api/v1/bills/reference-check' => 'bills.create',
        'GET api/v1/bills/{bill}' => 'bills.view',
        'PUT api/v1/bills/{bill}' => 'bills.create',   // a draft, as here; a posted bill asks for transactions.edit
        'POST api/v1/bills/{bill}/submit' => 'bills.create',
        'POST api/v1/bills/{bill}/reject' => 'bills.approve',
        'POST api/v1/bills/{bill}/approve' => 'bills.approve',
        'POST api/v1/bills/{bill}/void' => 'transactions.edit',
        'GET api/v1/bills/{bill}/history' => 'bills.view',
        'POST api/v1/bills/{bill}/credits' => 'bills.create',
        'GET api/v1/bills/{bill}/landed-costs' => 'bills.view',
        'POST api/v1/bills/{bill}/landed-costs' => 'inventory.adjust',
        'GET api/v1/supplier-credits' => 'bills.view',
        'PUT api/v1/supplier-credits/{supplierCredit}' => 'bills.create',   // the fixture's credit is a draft
        'POST api/v1/supplier-credits/{supplierCredit}/apply' => 'payments.pay',

        'GET api/v1/suppliers/{supplier}/statement' => 'contacts.view',
        'GET api/v1/expenses' => 'expenses.view',
        'POST api/v1/expenses' => 'expenses.create',
        'GET api/v1/expenses/withholding/{supplier}' => 'expenses.create',   // 172: the suggestion on the form
        'GET api/v1/bills/withholding/{supplier}' => 'bills.create',   // 180: the suggestion on a bill
        'GET api/v1/invoices/withholding' => 'invoices.create',   // 180: the suggestion on an invoice
        'GET api/v1/expenses/{expense}' => 'expenses.view',
        'PUT api/v1/expenses/{expense}' => 'transactions.edit',   // the fixture's is posted: edited in place, as here; a draft asks for expenses.create
        'POST api/v1/expenses/{expense}/post' => 'expenses.create',
        'GET api/v1/expenses/{expense}/history' => 'expenses.view',
        'POST api/v1/expenses/{expense}/void' => 'transactions.edit',
        'GET api/v1/payments-made' => 'payments.view',
        'POST api/v1/payments-made' => 'payments.pay',
        'GET api/v1/payments-made/withholding/{supplier}' => 'payments.pay',
        'GET api/v1/payments-made/{paymentMade}' => 'payments.view',
        'PUT api/v1/payments-made/{paymentMade}' => 'transactions.edit',   // 147: a posted payment edited in place
        'GET api/v1/payments-made/{paymentMade}/history' => 'payments.view',
        'POST api/v1/payments-made/{paymentMade}/reverse' => 'payments.reverse',
        'POST api/v1/payments-made/{paymentMade}/allocate' => 'payments.pay',
        'POST api/v1/payments-received/{payment}/allocate' => 'payments.receive',
        'GET api/v1/reports/ap-ageing' => 'reports.view',

        'GET api/v1/refunds' => 'payments.view',
        'POST api/v1/refunds/customer' => 'payments.pay',
        'POST api/v1/refunds/supplier' => 'payments.receive',
        'GET api/v1/refunds/{refund}' => 'payments.view',
        'PUT api/v1/refunds/{refund}' => 'transactions.edit',   // 147
        'GET api/v1/refunds/{refund}/history' => 'payments.view',
        'POST api/v1/refunds/{refund}/reverse' => 'payments.reverse',

        'GET api/v1/payments-received' => 'payments.view',
        'POST api/v1/payments-received' => 'payments.receive',
        'GET api/v1/payments-received/withholding' => 'payments.receive',   // 172: the suggestion on Receive payment and a cash sale
        'GET api/v1/payments-received/{payment}' => 'payments.view',
        'PUT api/v1/payments-received/{payment}' => 'transactions.edit',   // 147
        'GET api/v1/payments-received/{payment}/history' => 'payments.view',
        'GET api/v1/payments-received/{payment}/pdf' => 'payments.view',   // step 7
        'POST api/v1/payments-received/{payment}/reverse' => 'payments.reverse',
        'POST api/v1/payments-received/{payment}/bounce' => 'payments.reverse',

        'GET api/v1/items' => 'inventory.view',
        'POST api/v1/items' => 'inventory.items',
        'GET api/v1/items/{item}' => 'inventory.view',
        'PUT api/v1/items/{item}' => 'inventory.items',
        'GET api/v1/warehouses' => 'inventory.view',
        'POST api/v1/warehouses' => 'inventory.items',
        'PUT api/v1/warehouses/{warehouse}' => 'inventory.items',
        'GET api/v1/bins' => 'inventory.view',
        'POST api/v1/bins' => 'inventory.items',
        'PUT api/v1/bins/{bin}' => 'inventory.items',
        'PUT api/v1/bins/{bin}/items' => 'inventory.items',
        'GET api/v1/stock' => 'inventory.view',
        'GET api/v1/stock/on-hand' => 'inventory.view',
        'POST api/v1/stock/adjustments' => 'inventory.adjust',
        'POST api/v1/stock/issues' => 'inventory.adjust',
        'POST api/v1/stock/counts' => 'inventory.adjust',
        'POST api/v1/stock/transfers' => 'inventory.transfer',
        'GET api/v1/stock/reorder' => 'inventory.view',
        'GET api/v1/reports/inventory-valuation' => 'reports.view',
        'GET api/v1/reports/stock-movement' => 'reports.view',
        'GET api/v1/reports/stock-ageing' => 'reports.view',

        'GET api/v1/bank-accounts' => 'banking.view',
        'POST api/v1/bank-accounts' => 'banking.manage',
        'GET api/v1/bank-accounts/{bankAccount}' => 'banking.view',
        'PUT api/v1/bank-accounts/{bankAccount}' => 'banking.manage',
        'GET api/v1/bank-accounts/{bankAccount}/register' => 'banking.view',
        'GET api/v1/bank-accounts/{bankAccount}/cheques' => 'banking.view',
        'GET api/v1/scheduled-payments' => 'payments.view',
        'POST api/v1/scheduled-payments' => 'payments.pay',
        'GET api/v1/scheduled-payments/{scheduledPayment}' => 'payments.view',
        'PUT api/v1/scheduled-payments/{scheduledPayment}' => 'payments.pay',
        'POST api/v1/scheduled-payments/{scheduledPayment}/confirm' => 'payments.pay',
        'POST api/v1/scheduled-payments/{scheduledPayment}/cancel' => 'payments.pay',
        'GET api/v1/post-dated-cheques' => 'banking.view|payments.receive|payments.pay',   // any one: banking sees all, the others their side
        'POST api/v1/post-dated-cheques' => 'payments.receive',   // direction in, as the control call sends it; out asks for payments.pay
        'POST api/v1/post-dated-cheques/{cheque}/present' => 'payments.receive',   // the fixture's cheque is one received
        'POST api/v1/post-dated-cheques/{cheque}/cancel' => 'payments.receive',
        'GET api/v1/bank-accounts/{bankAccount}/cash-counts' => 'banking.view',
        'POST api/v1/bank-accounts/{bankAccount}/cash-counts' => 'banking.count',
        'GET api/v1/bank-accounts/{bankAccount}/statement-lines' => 'banking.view',
        'POST api/v1/bank-accounts/{bankAccount}/statements' => 'banking.review',
        'POST api/v1/statement-lines/{statementLine}/match' => 'banking.review',
        'POST api/v1/statement-lines/{statementLine}/categorise' => 'banking.review',
        'POST api/v1/statement-lines/{statementLine}/exclude' => 'banking.review',
        'POST api/v1/statement-lines/{statementLine}/undo' => 'banking.review',
        'GET api/v1/bank-accounts/{bankAccount}/reconciliations' => 'banking.view',
        'POST api/v1/bank-accounts/{bankAccount}/reconciliations' => 'banking.reconcile',
        'GET api/v1/reconciliations' => 'banking.view',
        'GET api/v1/reconciliation-changes' => 'banking.view',
        'GET api/v1/reconciliations/{reconciliation}' => 'banking.view',
        'PUT api/v1/reconciliations/{reconciliation}' => 'banking.reconcile',
        'POST api/v1/reconciliations/{reconciliation}/complete' => 'banking.reconcile',
        'POST api/v1/reconciliations/{reconciliation}/undo' => 'banking.reconcile',
        'DELETE api/v1/reconciliations/{reconciliation}' => 'banking.reconcile',
        'GET api/v1/banking/transfers' => 'banking.view',
        'POST api/v1/banking/transfers' => 'banking.transfer',
        // 148: a transfer is a record of its own; changing a posted one (an edit, a void) is transactions.edit.
        'GET api/v1/banking/transfers/{transfer}' => 'banking.view',
        'PUT api/v1/banking/transfers/{transfer}' => 'transactions.edit',
        'POST api/v1/banking/transfers/{transfer}/void' => 'transactions.edit',
        'GET api/v1/banking/transfers/{transfer}/history' => 'banking.view',
        'GET api/v1/bank-deposits' => 'banking.view',
        'GET api/v1/bank-deposits/options' => 'banking.view',
        'POST api/v1/bank-deposits' => 'banking.deposit',
        'GET api/v1/bank-deposits/{bankDeposit}' => 'banking.view',
        'PUT api/v1/bank-deposits/{bankDeposit}' => 'banking.deposit',
        'POST api/v1/bank-deposits/{bankDeposit}/void' => 'banking.deposit',
        // 138 (E2): drafts, for whoever posts any of the six kinds; each draft then needs its own kind's permission.
        'GET api/v1/transaction-drafts' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',
        'POST api/v1/transaction-drafts' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',
        'GET api/v1/transaction-drafts/{transactionDraft}' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',
        'PUT api/v1/transaction-drafts/{transactionDraft}' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',
        'DELETE api/v1/transaction-drafts/{transactionDraft}' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',
        'POST api/v1/transaction-drafts/{transactionDraft}/post' => 'journals.create|banking.deposit|payments.receive|payments.pay|banking.transfer',

        'GET api/v1/reports/trial-balance' => 'reports.view',
        'GET api/v1/reports/general-ledger' => 'reports.view',
        'GET api/v1/reports/journal' => 'reports.view',
        'GET api/v1/reports/exchange-gains/realized' => 'reports.view',
        'GET api/v1/reports/exchange-gains/unrealized' => 'reports.view',
        'GET api/v1/reports/profit-and-loss/columns' => 'reports.view',
        'GET api/v1/reports/budget-vs-actuals' => 'reports.view',
        'GET api/v1/budgets' => 'reports.view',
        'POST api/v1/budgets' => 'accounting.budgets',
        'GET api/v1/budgets/{budget}' => 'reports.view',
        'PUT api/v1/budgets/{budget}' => 'accounting.budgets',
        'DELETE api/v1/budgets/{budget}' => 'accounting.budgets',
        'GET api/v1/reports/balance-sheet' => 'reports.view',
        'GET api/v1/reports/bin-card' => 'reports.view',
        'GET api/v1/reports/ar-ageing' => 'reports.view',
        'GET api/v1/reports/payables-receivables-check' => 'reports.view',
        'GET api/v1/reports/transactions' => 'reports.view',
        'GET api/v1/reports/filter-choices' => 'reports.view',
        'GET api/v1/reports/profit-and-loss' => 'reports.view',
        'GET api/v1/reports/cash-flow' => 'reports.view',
        'GET api/v1/reports/cash-forecast' => 'reports.view',
        'GET api/v1/reports/kpis' => 'reports.view',
        'GET api/v1/reports/changes-in-equity' => 'reports.view',
        'GET api/v1/reports/financial-health' => 'reports.view',
        'GET api/v1/reports/profit-by-dimension' => 'reports.view',
        'GET api/v1/reports/custom' => 'reports.view',
        'GET api/v1/reports/sales' => 'reports.view',
        'POST api/v1/reports/exports' => 'reports.view',
        'GET api/v1/audit-log' => 'audit.view',
        'GET api/v1/saved-reports' => 'reports.view',
        'POST api/v1/saved-reports' => 'reports.view',
        'GET api/v1/saved-reports/{savedReport}' => 'reports.view',
        'PUT api/v1/saved-reports/{savedReport}' => 'reports.view',
        'DELETE api/v1/saved-reports/{savedReport}' => 'reports.view',
        'GET api/v1/audit-log/verify' => 'audit.view',
        'GET api/v1/reports/purchases' => 'reports.view',
    ];

    /** @var array<string, string> */
    private array $company;

    protected function setUp(): void
    {
        parent::setUp();
        // Every company route as one user per role: more than the API's limit of requests a minute. Not what this test is about.
        // The general API limit runs as ThrottleApiRequests (its own store); every class that throttles is left out.
        $this->withoutMiddleware([ThrottleRequests::class, ThrottleRequestsWithRedis::class, \App\Http\Middleware\ThrottleApiRequests::class]);
        // The browser's own AI is off by default for the deployment; on here so its route is tested like the rest.
        config(['einvoicing.force_sandbox' => true, 'queue.default' => 'sync', 'assistant.on_device' => true]);
        $this->company = $this->companyWithRecords('owner@example.test', 'Matrix Trading');
    }

    public function test_every_company_route_has_a_row_and_every_row_is_a_route(): void
    {
        $inRouter = array_map(fn (Route $r) => self::routeName($r), $this->companyRoutes());

        $this->assertSame([], array_values(array_diff($inRouter, array_keys(self::ROUTES))),
            'New company route: add it to PermissionMatrixTest::ROUTES with the permission it asks for.');
        $this->assertSame([], array_values(array_diff(array_keys(self::ROUTES), $inRouter)),
            'PermissionMatrixTest::ROUTES lists a route that no longer exists.');
    }

    public function test_each_role_reaches_exactly_the_routes_its_permissions_allow(): void
    {
        $roles = array_keys(config('permissions.roles'));
        $this->assertSame(['owner', 'admin', 'accountant', 'bookkeeper', 'sales', 'purchasing', 'approver', 'viewer', 'custom'], $roles);
        $headers = ['X-Company-Id' => $this->company['company']];
        $routes = collect($this->companyRoutes())->keyBy(fn (Route $r) => self::routeName($r));

        $checked = 0;
        foreach ($roles as $role) {
            $this->actingAs($this->member($role), 'sanctum');

            foreach (self::ROUTES as $name => $permission) {
                // Each step the controller takes, in order; a step is passed with any one of its alternatives.
                $missing = null;
                foreach (explode('&', $permission) as $step) {
                    $alternatives = explode('|', $step);
                    if (array_filter($alternatives, fn (string $p) => self::grants(config("permissions.roles.{$role}"), $p)) === []) {
                        $missing = $alternatives[0];
                        break;
                    }
                }
                $allowed = $missing === null;

                // Rolled back, so a role that may approve or void does not change what the next role meets.
                DB::beginTransaction();
                try {
                    $response = $this->callRoute($routes[$name], $this->company, $headers);
                } finally {
                    DB::rollBack();
                }

                if ($allowed) {
                    $this->assertNotSame(403, $response->getStatusCode(), "{$role} has {$permission} but was refused on {$name}: " . $response->getContent());
                    $this->assertLessThan(500, $response->getStatusCode(), "{$name} as {$role}: " . substr((string) $response->getContent(), 0, 300));
                } else {
                    $this->assertSame(403, $response->getStatusCode(), "{$role} lacks {$permission} but got {$response->getStatusCode()} on {$name}");
                    $this->assertStringContainsString($missing, (string) $response->json('message'));
                }
                $checked++;
            }
        }

        $this->assertSame(count($roles) * count(self::ROUTES), $checked);
    }

    public function test_a_custom_role_gets_only_the_permissions_stored_on_the_membership(): void
    {
        $member = $this->member('custom', ['invoices.view', 'reports.*']);
        $this->actingAs($member, 'sanctum');
        $headers = ['X-Company-Id' => $this->company['company']];

        $this->getJson('/api/v1/invoices', $headers)->assertOk();
        $this->getJson('/api/v1/reports/trial-balance?as_of=2026-12-31', $headers)->assertOk();
        $this->getJson('/api/v1/accounts', $headers)->assertForbidden();
        $this->postJson('/api/v1/invoices', [], $headers)->assertForbidden();
    }

    /**
     * Ctrl+K's lookup by number (step 13), role by role: the posted bill, by the supplier's number R-100 or by ours, is
     * found only by a role that may open the list of bills; a role that may not finds no bill, and nothing else either.
     */
    public function test_finding_by_number_names_no_bill_to_a_role_that_may_not_see_bills(): void
    {
        $headers = ['X-Company-Id' => $this->company['company']];
        $bill = $this->company['posted_bill'];
        $ours = (string) $this->owner()->table('documents')->where('id', $bill)->value('number');
        $withoutBills = 0;
        foreach (array_keys(config('permissions.roles')) as $role) {
            $this->actingAs($this->member($role), 'sanctum');
            $grants = config("permissions.roles.{$role}");
            foreach (['R-100', $ours] as $number) {
                $response = $this->getJson('/api/v1/search/documents?' . http_build_query(['number' => $number]), $headers);
                if (! self::grants($grants, 'company.view')) {
                    $response->assertForbidden();
                    $this->assertStringNotContainsString($bill, (string) $response->getContent());
                    continue;
                }
                $found = array_map(fn (array $r) => [$r['kind'], $r['id']], $response->assertOk()->json('data'));
                $this->assertSame(self::grants($grants, 'bills.view') ? [['bill', $bill]] : [], $found, "{$role} for {$number}");
            }
            $withoutBills += self::grants($grants, 'company.view') && ! self::grants($grants, 'bills.view') ? 1 : 0;
        }
        $this->assertGreaterThan(0, $withoutBills, 'control: some role may not see bills (sales)');
    }

    public function test_a_member_of_another_company_has_no_role_here(): void
    {
        $outsider = $this->createUser('Outsider', 'outsider@example.test');
        $this->actingAs($outsider, 'sanctum');

        $this->getJson('/api/v1/invoices', ['X-Company-Id' => $this->company['company']])->assertForbidden();
    }

    /** @param list<string>|null $permissions extra grants stored on the membership (custom role) */
    private function member(string $role, ?array $permissions = null): User
    {
        if ($role === 'owner') {
            return $this->lastUser; // the company's own owner
        }
        $user = $this->createUser(ucfirst($role), "{$role}-" . Str::random(6) . '@example.test');
        $this->owner()->table('memberships')->insert([
            'id' => (string) Str::uuid(),
            'company_id' => $this->company['company'],
            'user_id' => $user->getKey(),
            'role' => $role,
        ] + ($permissions === null ? [] : ['permissions' => json_encode($permissions)]));

        return $user;
    }

    /**
     * The grant rule, written again here on purpose: the test must not pass just because it asks the code
     * under test what the answer is. @param list<string> $grants
     */
    private static function grants(array $grants, string $permission): bool
    {
        [$module] = explode('.', $permission);

        return in_array('*', $grants, true) || in_array($permission, $grants, true) || in_array("{$module}.*", $grants, true);
    }

    private static function routeName(Route $route): string
    {
        return collect($route->methods())->reject(fn (string $m) => $m === 'HEAD')->first() . ' ' . $route->uri();
    }
}
