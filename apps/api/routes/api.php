<?php

use App\Http\Controllers\AccountController;
use App\Http\Controllers\AuthController;
use App\Http\Controllers\BankAccountController;
use App\Http\Controllers\BankDepositController;
use App\Http\Controllers\BankingController;
use App\Http\Controllers\BinController;
use App\Http\Controllers\CashCountController;
use App\Http\Controllers\ChartController;
use App\Http\Controllers\FiscalYearController;
use App\Http\Controllers\JournalController;
use App\Http\Controllers\JournalRequestController;
use App\Http\Controllers\AnalysisReportController;
use App\Http\Controllers\InvitationController;
use App\Http\Controllers\TeamController;
use App\Http\Controllers\SessionController;
use App\Http\Controllers\CompanyExportController;
use App\Http\Controllers\ImportController;
use App\Http\Controllers\SubscriptionController;
use App\Http\Controllers\ProjectMilestoneController;
use App\Http\Controllers\SavedReportController;
use App\Http\Controllers\PeopleController;
use App\Http\Controllers\StockReportController;
use App\Http\Controllers\AuditLogController;
use App\Http\Controllers\FinancialStatementController;
use App\Http\Controllers\FixedAssetController;
use App\Http\Controllers\ProjectController;
use App\Http\Controllers\StaffAccountController;
use App\Http\Controllers\StaffController;
use App\Http\Controllers\StaffIssueController;
use App\Http\Controllers\StaffAssistQuestionController;
use App\Http\Controllers\IssueReportController;
use App\Http\Controllers\AssistEventController;
use App\Http\Controllers\AssistLookupController;
use App\Http\Controllers\SearchController;
use App\Http\Controllers\AssistCheckController;
use App\Http\Controllers\AssistExplainController;
use App\Http\Controllers\AssistCollectionsController;
use App\Http\Controllers\AssistInsightController;
use App\Http\Controllers\AssistPreviewController;
use App\Http\Controllers\AssistQuestionController;
use App\Http\Controllers\AssistSuggestionController;
use App\Http\Controllers\InvoiceLinkController;
use App\Http\Controllers\QuoteLinkController;
use App\Http\Controllers\ShareController;
use App\Http\Controllers\AttachmentController;
use App\Http\Controllers\PostDatedChequeController;
use App\Http\Controllers\ScheduledPaymentController;
use App\Http\Controllers\LandedCostController;
use App\Http\Controllers\AssemblyController;
use App\Http\Controllers\BadDebtController;
use App\Http\Controllers\ExpenseClaimController;
use App\Http\Controllers\PurchaseRequisitionController;
use App\Http\Controllers\PriceListController;
use App\Http\Controllers\BatchInvoiceController;
use App\Http\Controllers\LateInterestController;
use App\Http\Controllers\BankRuleController;
use App\Http\Controllers\DeliveryNoteController;
use App\Http\Controllers\GoodsReceiptController;
use App\Http\Controllers\PurchaseOrderController;
use App\Http\Controllers\RecurringInvoiceController;
use App\Http\Controllers\SalesReceiptController;
use App\Http\Controllers\QuoteController;
use App\Http\Controllers\RecurringJournalController;
use App\Http\Controllers\ReportExportController;
use App\Http\Controllers\ReviewQueueController;
use App\Http\Controllers\RevaluationController;
use App\Http\Controllers\ChequeController;
use App\Http\Controllers\BillController;
use App\Http\Controllers\CompanyController;
use App\Http\Controllers\OnboardingDraftController;
use App\Http\Controllers\CompanySettingsController;
use App\Http\Controllers\CreditNoteController;
use App\Http\Controllers\CurrencyController;
use App\Http\Controllers\CustomerController;
use App\Http\Controllers\DemoController;
use App\Http\Controllers\DimensionController;
use App\Http\Controllers\ExpenseController;
use App\Http\Controllers\InvoiceController;
use App\Http\Controllers\RenumberController;
use App\Http\Controllers\WithholdingCertificateController;
use App\Http\Controllers\ItemController;
use App\Http\Controllers\LeaseController;
use App\Http\Controllers\LogoController;
use App\Http\Controllers\LedgerController;
use App\Http\Controllers\MfaController;
use App\Http\Controllers\ContactStatementsController;
use App\Http\Controllers\DocumentNumberController;
use App\Http\Controllers\NumberingController;
use App\Http\Controllers\PaymentMethodController;
use App\Http\Controllers\PaymentTermController;
use App\Http\Controllers\OpenItemController;
use App\Http\Controllers\OpeningBalanceController;
use App\Http\Controllers\PaymentMadeController;
use App\Http\Controllers\PaymentReceivedController;
use App\Http\Controllers\RefundController;
use App\Http\Controllers\ReconciliationController;
use App\Http\Controllers\StatementController;
use App\Http\Controllers\StockController;
use App\Http\Controllers\SupplierController;
use App\Http\Controllers\SupplierCreditController;
use App\Http\Controllers\TaxRateController;
use App\Http\Controllers\TagController;
use App\Http\Controllers\TaxReturnController;
use App\Http\Controllers\TimeEntryController;
use App\Http\Controllers\TransactionDraftController;
use App\Http\Controllers\WarehouseController;
use App\Domain\Banking\Models\BankTransaction;
use App\Domain\Banking\Models\Reconciliation;
use App\Domain\Ledger\Models\Account;
use App\Domain\Sales\Models\Document;
use App\Domain\Sales\Models\Payment;
use Illuminate\Support\Str;
use Illuminate\Support\Facades\Route;

/*
| Evenbooks public API v1. The Next.js app uses exactly this API, so every feature is API-first.
| Company-scoped routes need the X-Company-Id header (see ResolveCompany).
| Every authenticated request is one database transaction with the tenant set (RunInTenantTransaction).
| POST and PUT requests may send an Idempotency-Key header and are then safe to repeat (Idempotency).
*/

/*
| Route-model bindings ({invoice}, {quote}, {payment}…) are registered in App\Http\RouteBindings, from
| AppServiceProvider: production caches these routes, and a cached app never runs this file.
*/

Route::prefix('v1')->group(function () {
    Route::post('auth/register', [AuthController::class, 'register'])->middleware('throttle:auth');
    Route::post('auth/login', [AuthController::class, 'login'])->middleware('throttle:auth');
    Route::post('auth/login/mfa', [AuthController::class, 'loginMfa'])->middleware('throttle:auth');
    Route::post('auth/email/verify', [AccountController::class, 'verifyEmail'])->middleware('throttle:auth');
    Route::post('auth/password/forgot', [AccountController::class, 'forgotPassword'])->middleware('throttle:auth');
    Route::post('auth/password/reset', [AccountController::class, 'resetPassword'])->middleware('throttle:auth');
    Route::get('auth/invitation', [InvitationController::class, 'show'])->middleware('throttle:auth');
    Route::post('auth/invitation/accept', [InvitationController::class, 'accept'])->middleware('throttle:auth');
    // The staff console (066, SECURITY.md S8): allow-listed addresses only; a staff token the database checks.
    Route::prefix('staff')->group(function () {
        Route::middleware(['staff:open', 'throttle:auth'])->group(function () {
            Route::post('login', [StaffController::class, 'signIn']);
            Route::get('setup', [StaffController::class, 'setupShow']);
            Route::post('setup', [StaffController::class, 'setupComplete']);
        });
        Route::middleware('staff')->group(function () {
            Route::post('logout', [StaffController::class, 'signOut']);
            Route::get('me', [StaffController::class, 'me']);
            Route::get('companies', [StaffController::class, 'companies']);
            Route::post('sessions', [StaffController::class, 'startSession']);
            Route::get('sessions/{session}', [StaffController::class, 'session']);
            Route::post('sessions/{session}/end', [StaffController::class, 'endSession']);
            // 127: the reports sent with Report an issue, across companies.
            Route::get('issues', [StaffIssueController::class, 'index']);
            Route::get('issues/{report}', [StaffIssueController::class, 'show']);
            Route::get('issues/{report}/files/{file}', [StaffIssueController::class, 'file']);
            Route::post('issues/{report}', [StaffIssueController::class, 'update']);
            // 166: questions the assistant could not answer, counted together, without the company or the person.
            Route::get('assist-questions', [StaffAssistQuestionController::class, 'index']);
            // A lost authenticator, reset after checking who the person is (145, S8d): at most ten requests a minute.
            Route::post('accounts/find', [StaffAccountController::class, 'find'])->middleware('throttle:auth');
            Route::post('accounts/reset-authenticator', [StaffAccountController::class, 'resetAuthenticator'])->middleware('throttle:auth');
        });
    });
    // A quote seen and answered by the customer through its emailed link (065): no account, the token's hash checked.
    Route::get('public/quote', [QuoteLinkController::class, 'show'])->middleware('throttle:auth');
    Route::post('public/quote/answer', [QuoteLinkController::class, 'answer'])->middleware('throttle:auth');
    Route::get('public/invoice', [InvoiceLinkController::class, 'show'])->middleware('throttle:auth');   // 099: an invoice shared as a link
    Route::get('public/invoice/pdf', [InvoiceLinkController::class, 'pdf'])->middleware('throttle:auth');
    Route::get('auth/demo', [DemoController::class, 'index']);
    Route::post('auth/demo', [DemoController::class, 'login'])->middleware('throttle:auth');

    Route::middleware(['auth:sanctum', 'tenant.tx'])->group(function () {
        Route::post('auth/logout', [AuthController::class, 'logout']);
        Route::get('auth/me', [AuthController::class, 'me']);
        Route::get('companies', [CompanyController::class, 'index']);

        // Not for the shared demo accounts (config/demo.php).
        Route::middleware('not.demo')->group(function () {
            Route::post('auth/logout-everywhere', [AccountController::class, 'logoutEverywhere']);
            Route::get('auth/sessions', [SessionController::class, 'index']);
            Route::delete('auth/sessions/{session}', [SessionController::class, 'destroy']);
            Route::post('auth/email/resend', [AccountController::class, 'resendVerification']);
            Route::post('auth/password', [AccountController::class, 'changePassword']);

            Route::post('auth/mfa/enrol', [MfaController::class, 'enrol']);
            Route::post('auth/mfa/confirm', [MfaController::class, 'confirm']);
            Route::post('auth/mfa/recovery-codes', [MfaController::class, 'recoveryCodes']);
            Route::delete('auth/mfa', [MfaController::class, 'disable']);

            Route::post('companies', [CompanyController::class, 'store']);
            // 115: the company set-up form as typed so far, kept until the company is made.
            Route::get('auth/onboarding-draft', [OnboardingDraftController::class, 'show']);
            Route::put('auth/onboarding-draft', [OnboardingDraftController::class, 'update'])->middleware('throttle:120,1');
        });
        Route::get('company-options', [CompanyController::class, 'options']);

        Route::middleware(['company', 'idempotent'])->group(function () {
            Route::get('company', [CompanySettingsController::class, 'show']);
            Route::get('company/logo', [LogoController::class, 'show']);   // 100: the company's logo
            // 127: Report an issue; each person's own reports (My reports).
            Route::get('issue-reports/status', [IssueReportController::class, 'status']);
            Route::get('issue-reports', [IssueReportController::class, 'index']);
            Route::get('issue-reports/{report}', [IssueReportController::class, 'show'])->whereUuid('report');
            Route::get('issue-reports/{report}/files/{file}', [IssueReportController::class, 'file'])->whereUuid(['report', 'file']);
            Route::get('subscription', [SubscriptionController::class, 'show']);
            Route::get('people', [PeopleController::class, 'index']);
            Route::get('members', [TeamController::class, 'index']);
            // Every visitor shares the demo accounts: none of them sends invitations or changes who works in the demo.
            Route::middleware('not.demo')->group(function () {
                Route::post('members/invitations', [TeamController::class, 'invite']);
                Route::put('members/{membership}', [TeamController::class, 'update']);
                Route::put('members/{membership}/balances', [TeamController::class, 'balances']);   // 160
                Route::post('members/{membership}/resend', [TeamController::class, 'resend']);
                Route::post('members/{membership}/deactivate', [TeamController::class, 'deactivate']);
                Route::post('members/{membership}/reactivate', [TeamController::class, 'reactivate']);
                Route::get('company/export', [CompanyExportController::class, 'download']);
                Route::post('invoices/{invoice}/remind', [InvoiceController::class, 'remind']);
                Route::post('invoices/{invoice}/email', [InvoiceController::class, 'email']);
                Route::post('customer-statements/email', [ContactStatementsController::class, 'email']);
                Route::post('quotes/{quote}/email', [QuoteController::class, 'email']);
                Route::post('company/logo', [LogoController::class, 'store']);   // 100: not changed in the shared demo
                Route::post('company/logo/remove', [LogoController::class, 'remove']);
                Route::post('invoices/{invoice}/share', [ShareController::class, 'invoice']);   // by WhatsApp: a link and the message (099)
                Route::post('quotes/{quote}/share', [ShareController::class, 'quote']);
                // Files attached to documents (063): not stored for the shared demo accounts.
                foreach (['invoices' => ['invoice', 'invoice'], 'bills' => ['bill', 'bill'], 'expenses' => ['expense', 'expense'], 'expense-claims' => ['expenseClaim', 'expense_claim'],
                    'quotes' => ['quote', 'quote'], 'sales-orders' => ['salesOrder', 'sales_order'], 'purchase-orders' => ['purchaseOrder', 'purchase_order'],
                    'sales-receipts' => ['salesReceipt', 'sales_receipt']] as $path => [$param, $kind]) {
                    Route::post("{$path}/{{$param}}/attachments", [AttachmentController::class, 'store'])->defaults('kind', $kind);
                }
                Route::post('sales-orders/{salesOrder}/email', [QuoteController::class, 'email']);
                Route::post('purchase-orders/{purchaseOrder}/email', [PurchaseOrderController::class, 'email']);   // to the supplier, the PDF attached
                Route::post('delivery-notes/{deliveryNote}/email', [DeliveryNoteController::class, 'email'])->whereUuid('deliveryNote');
                Route::post('journal-entries/{entry}/attachments', [AttachmentController::class, 'storeJournal']);   // 086
                Route::post('delivery-notes/{deliveryNote}/attachments', [AttachmentController::class, 'storeDelivery'])->whereUuid('deliveryNote');   // 162
                // 127: a report and the reporter's answers carry files; not from the shared demo accounts.
                Route::post('issue-reports', [IssueReportController::class, 'store']);
                Route::post('issue-reports/{report}/answer', [IssueReportController::class, 'answer'])->whereUuid('report');
                // The company kept, read-only. Not by a shared demo account: one visitor would close the demo for all
                // (the demo's owner has Start fresh instead, below).
                Route::post('company/archive', [CompanySettingsController::class, 'archive']);
            });
            Route::put('company', [CompanySettingsController::class, 'update']);
            // 165: a record saved from a form the assistant filled in is logged as prepared with it, once.
            Route::post('assist/events', [AssistEventController::class, 'store']);
            Route::post('assist/on-device', [AssistEventController::class, 'onDevice']);
            // 166: a how-to question the guide had no good answer for, kept 90 days so the answer can be added.
            Route::post('assist/questions', [AssistQuestionController::class, 'store']);
            // The assistant's lookup of a document by its number: read-only, the kinds the role may open.
            Route::get('assist/documents', [AssistLookupController::class, 'documents']);
            // Ctrl+K's lookup by number (step 13): read-only, each kind only for a role that may open its list; no assistant needed.
            Route::get('search/documents', [SearchController::class, 'documents']);
            // Suggestions for a form from the company's own books, asked for when its customer or supplier is chosen;
            // and the person's answer to one (used or dismissed), kept for them.
            Route::get('assist/suggestions', [AssistSuggestionController::class, 'show']);
            Route::post('assist/suggestions/answer', [AssistSuggestionController::class, 'answer']);
            // Checks before saving: what a form holds, and what looks out of the ordinary in it. Read only.
            Route::post('assist/check', [AssistCheckController::class, 'store']);
            Route::get('assist/explain', [AssistExplainController::class, 'show']);
            Route::get('assist/insights', [AssistInsightController::class, 'index']);
            Route::post('assist/insights/dismiss', [AssistInsightController::class, 'dismiss']);
            Route::get('assist/collections', [AssistCollectionsController::class, 'index']);
            // What a saved draft would post (step 11): read only, each with the permission that approves or posts it.
            Route::get('invoices/{invoice}/posting-preview', [AssistPreviewController::class, 'invoice'])->whereUuid('invoice');
            Route::get('bills/{bill}/posting-preview', [AssistPreviewController::class, 'bill'])->whereUuid('bill');
            Route::get('expenses/{expense}/posting-preview', [AssistPreviewController::class, 'expense'])->whereUuid('expense');
            Route::get('sales-receipts/{salesReceipt}/posting-preview', [AssistPreviewController::class, 'salesReceipt'])->whereUuid('salesReceipt');
            Route::post('demo/start-fresh', [\App\Http\Controllers\DemoBooksController::class, 'startFresh']);   // 101: the demo's owner only
            Route::post('demo/fill', [\App\Http\Controllers\DemoBooksController::class, 'fill']);
            Route::put('company/period-lock', [CompanySettingsController::class, 'periodLock']);
            Route::get('close-checklist', [CompanySettingsController::class, 'closeChecklist']);
            Route::get('fiscal-years', [FiscalYearController::class, 'index']);
            Route::get('fiscal-years/{fiscalYear}/closing', [FiscalYearController::class, 'preview'])->whereUuid('fiscalYear');
            Route::post('fiscal-years/{fiscalYear}/close', [FiscalYearController::class, 'close'])->whereUuid('fiscalYear');
            Route::post('fiscal-years/{fiscalYear}/reopen', [FiscalYearController::class, 'reopen'])->whereUuid('fiscalYear');
            Route::get('fiscal-years/{fiscalYear}/adjusted-trial-balance', [FiscalYearController::class, 'adjustedTrialBalance'])->whereUuid('fiscalYear');
            Route::post('fiscal-years/{fiscalYear}/adjustments', [FiscalYearController::class, 'adjust'])->whereUuid('fiscalYear');
            Route::post('fiscal-years/{fiscalYear}/finalise', [FiscalYearController::class, 'finalise'])->whereUuid('fiscalYear');

            Route::get('currencies', [CurrencyController::class, 'index']);
            Route::put('currencies', [CurrencyController::class, 'update']);
            Route::get('exchange-rates', [CurrencyController::class, 'rates']);
            Route::get('exchange-rates/for-date', [CurrencyController::class, 'rateFor']);
            Route::post('exchange-rates', [CurrencyController::class, 'storeRate']);

            Route::get('tags', [TagController::class, 'index']);   // 094: custom tags on transactions
            Route::post('tags', [TagController::class, 'store']);
            Route::put('tags/{tag}', [TagController::class, 'update'])->whereUuid('tag');
            Route::get('reports/by-tag', [TagController::class, 'report']);
            foreach (['invoices' => 'invoice', 'bills' => 'bill', 'expenses' => 'expense'] as $path => $kind) {
                Route::get("{$path}/{{$kind}}/tags", [TagController::class, 'forDocument'])->defaults('kind', $kind);
                Route::put("{$path}/{{$kind}}/tags", [TagController::class, 'setDocument'])->defaults('kind', $kind);
            }
            Route::get('journal-entries/{entry}/tags', [TagController::class, 'forEntry']);
            Route::put('journal-entries/{entry}/tags', [TagController::class, 'setEntry']);
            Route::get('dimensions', [DimensionController::class, 'index']);
            Route::post('dimensions', [DimensionController::class, 'store']);
            Route::put('dimensions/{dimension}', [DimensionController::class, 'update']);

            Route::get('numbering', [NumberingController::class, 'index']);
            Route::put('numbering', [NumberingController::class, 'update']);
            // While a form is filled in: the next number for the date typed and whether a number typed is free; and
            // whether the other party's number (a receipt, a slip, a supplier's credit note) is already entered.
            Route::get('numbering/check', [DocumentNumberController::class, 'check']);
            Route::get('numbering/reference-check', [DocumentNumberController::class, 'reference']);
            Route::get('payment-terms', [PaymentTermController::class, 'index']);   // 109: The Terms list
            Route::post('payment-terms', [PaymentTermController::class, 'store']);
            Route::put('payment-terms/{paymentTerm}', [PaymentTermController::class, 'update'])->whereUuid('paymentTerm');
            Route::get('payment-methods', [PaymentMethodController::class, 'index']);   // 173: the company's payment methods
            Route::post('payment-methods', [PaymentMethodController::class, 'store']);
            Route::put('payment-methods/{paymentMethod}', [PaymentMethodController::class, 'update'])->whereUuid('paymentMethod');

            Route::get('opening-balances', [OpeningBalanceController::class, 'show']);
            Route::put('opening-balances', [OpeningBalanceController::class, 'update']);
            Route::post('opening-balances/invoices', [OpeningBalanceController::class, 'invoice']);
            Route::post('opening-balances/bills', [OpeningBalanceController::class, 'bill']);
            Route::post('opening-balances/credits', [OpeningBalanceController::class, 'credit']);   // a customer's credit or a supplier's advance at conversion (140)
            Route::post('opening-balances/lock', [OpeningBalanceController::class, 'lock']);   // finished: locked for good (168), owner or admin

            Route::get('accounts', [LedgerController::class, 'accounts']);
            Route::get('chart', [ChartController::class, 'index']);
            Route::get('chart/industries', [ChartController::class, 'industries']);   // Module 1: industry templates
            Route::post('chart/industry-accounts', [ChartController::class, 'addIndustryAccounts']);
            Route::get('chart/standard', [ChartController::class, 'standard']);   // the standard chart, for a company that began with its own
            Route::post('chart/standard-accounts', [ChartController::class, 'addStandardAccounts']);
            Route::post('accounts', [ChartController::class, 'store']);
            Route::put('accounts/{account}', [ChartController::class, 'update']);
            // A General asset opened in the chart for money in a bank, wallet or cash box becomes one (136; banking.manage).
            Route::post('accounts/{account}/make-money-account', [BankAccountController::class, 'convert']);
            // An old balance on a sub-account under accounts receivable or payable, onto the control account for one name (journals.create).
            Route::get('accounts/{account}/move-to-control', [JournalController::class, 'moveOffer']);
            Route::post('accounts/{account}/move-to-control', [JournalController::class, 'moveToControl']);
            Route::get('journal-entries', [JournalController::class, 'index']);
            Route::post('journal-entries', [JournalController::class, 'store']);
            Route::post('journal-entries/reclassify', [JournalController::class, 'reclassify']);
            Route::get('journal-entries/reference', [JournalController::class, 'reference']);   // 130: the journal number, as typed
            Route::get('journal-entries/review', [ReviewQueueController::class, 'index']);
            Route::get('journal-entries/{entry}', [JournalController::class, 'show']);
            Route::get('journal-entries/{entry}/history', [JournalController::class, 'history']);
            Route::post('journal-entries/{entry}/review', [ReviewQueueController::class, 'review']);
            Route::post('journal-entries/{entry}/reverse', [JournalController::class, 'reverse']);
            Route::put('journal-entries/{entry}', [JournalController::class, 'update']);   // 130: edit, keeping every version
            Route::get('journal-requests', [JournalRequestController::class, 'index']);
            Route::get('revaluations', [RevaluationController::class, 'index']);
            Route::get('revaluations/preview', [RevaluationController::class, 'preview']);
            Route::post('revaluations', [RevaluationController::class, 'store']);
            // 137: the value left in the company's currency at a nil foreign balance, to exchange gain or loss (accounting.revalue).
            Route::post('accounts/{account}/clear-remainder', [RevaluationController::class, 'clearRemainder']);
            // 169: a credit applied across two rates before its exchange difference was booked with it (accounting.revalue).
            Route::post('credit-applications/{application}/exchange-difference', [RevaluationController::class, 'creditDifference'])->whereUuid('application');
            Route::get('journal-requests/{journalRequest}', [JournalRequestController::class, 'show'])->whereUuid('journalRequest');
            Route::post('journal-requests/{journalRequest}/approve', [JournalRequestController::class, 'approve'])->whereUuid('journalRequest');
            Route::post('journal-requests/{journalRequest}/reject', [JournalRequestController::class, 'reject'])->whereUuid('journalRequest');
            Route::post('journal-requests/{journalRequest}/withdraw', [JournalRequestController::class, 'withdraw'])->whereUuid('journalRequest');
            Route::get('recurring-journals', [RecurringJournalController::class, 'index']);
            Route::post('invoices/{invoice}/repeat', [RecurringInvoiceController::class, 'store']);   // 077
            Route::get('recurring-invoices', [RecurringInvoiceController::class, 'index']);
            Route::get('recurring-invoices/{recurringInvoice}', [RecurringInvoiceController::class, 'show'])->whereUuid('recurringInvoice');
            Route::post('recurring-invoices/{recurringInvoice}/pause', [RecurringInvoiceController::class, 'pause'])->whereUuid('recurringInvoice');
            Route::post('recurring-invoices/{recurringInvoice}/resume', [RecurringInvoiceController::class, 'resume'])->whereUuid('recurringInvoice');
            Route::post('recurring-invoices/{recurringInvoice}/make-due', [RecurringInvoiceController::class, 'makeDue'])->whereUuid('recurringInvoice');
            Route::get('invoices/{invoice}/write-offs', [BadDebtController::class, 'index']);   // 078
            Route::post('invoices/{invoice}/write-offs', [BadDebtController::class, 'store']);
            Route::post('invoices/{invoice}/write-offs/reverse', [BadDebtController::class, 'reverse']);
            Route::get('invoices/{invoice}/interest', [LateInterestController::class, 'show']);   // 079
            Route::post('invoices/{invoice}/interest', [LateInterestController::class, 'store']);
            Route::post('invoices/{invoice}/batch', [BatchInvoiceController::class, 'store']);   // batch invoices
            Route::post('recurring-journals', [RecurringJournalController::class, 'store']);
            Route::post('recurring-journals/post-due', [RecurringJournalController::class, 'postDue']);
            Route::get('recurring-journals/{recurringJournal}', [RecurringJournalController::class, 'show'])->whereUuid('recurringJournal');
            Route::put('recurring-journals/{recurringJournal}', [RecurringJournalController::class, 'update'])->whereUuid('recurringJournal');
            Route::post('recurring-journals/{recurringJournal}/pause', [RecurringJournalController::class, 'pause'])->whereUuid('recurringJournal');
            Route::post('recurring-journals/{recurringJournal}/resume', [RecurringJournalController::class, 'resume'])->whereUuid('recurringJournal');

            Route::get('tax-rates', [TaxRateController::class, 'index']);
            Route::get('fixed-assets', [FixedAssetController::class, 'index']);
            Route::post('fixed-assets', [FixedAssetController::class, 'store']);
            Route::get('fixed-assets/tax-depreciation', [FixedAssetController::class, 'taxSchedule']);
            Route::get('fixed-assets/{fixedAsset}', [FixedAssetController::class, 'show'])->whereUuid('fixedAsset');
            Route::put('fixed-assets/{fixedAsset}', [FixedAssetController::class, 'update'])->whereUuid('fixedAsset');
            Route::post('fixed-assets/{fixedAsset}/dispose', [FixedAssetController::class, 'dispose'])->whereUuid('fixedAsset');
            Route::post('fixed-assets/{fixedAsset}/impair', [FixedAssetController::class, 'impair'])->whereUuid('fixedAsset');   // 091
            Route::post('fixed-assets/{fixedAsset}/revalue', [FixedAssetController::class, 'revalue'])->whereUuid('fixedAsset');   // 092
            Route::get('leases', [LeaseController::class, 'index']);   // 095: leases, as the lessee
            Route::post('leases', [LeaseController::class, 'store']);
            Route::get('leases/{lease}', [LeaseController::class, 'show'])->whereUuid('lease');
            Route::post('leases/{lease}/payments', [LeaseController::class, 'pay'])->whereUuid('lease');
            Route::post('leases/{lease}/end', [LeaseController::class, 'end'])->whereUuid('lease');
            Route::get('depreciation/preview', [FixedAssetController::class, 'preview']);
            Route::post('depreciation-runs', [FixedAssetController::class, 'run']);
            Route::get('projects', [ProjectController::class, 'index']);
            Route::post('projects/{project}/bill-time', [TimeEntryController::class, 'bill'])->whereUuid('project');
            Route::get('time-entries', [TimeEntryController::class, 'index']);
            Route::post('time-entries', [TimeEntryController::class, 'store']);
            Route::put('time-entries/{timeEntry}', [TimeEntryController::class, 'update'])->whereUuid('timeEntry');
            Route::delete('time-entries/{timeEntry}', [TimeEntryController::class, 'destroy'])->whereUuid('timeEntry');
            Route::post('projects', [ProjectController::class, 'store']);
            Route::get('projects/{project}', [ProjectController::class, 'show'])->whereUuid('project');
            Route::put('projects/{project}', [ProjectController::class, 'update'])->whereUuid('project');
            Route::put('projects/{project}/grant', [ProjectController::class, 'grant'])->whereUuid('project');   // 093
            Route::get('projects/{project}/donor-report', [ProjectController::class, 'donorReport'])->whereUuid('project');
            Route::post('projects/{project}/milestones', [ProjectMilestoneController::class, 'store'])->whereUuid('project');
            Route::put('projects/{project}/milestones/{milestone}', [ProjectMilestoneController::class, 'update'])->whereUuid(['project', 'milestone']);
            Route::delete('projects/{project}/milestones/{milestone}', [ProjectMilestoneController::class, 'destroy'])->whereUuid(['project', 'milestone']);
            Route::post('projects/{project}/milestones/{milestone}/bill', [ProjectMilestoneController::class, 'bill'])->whereUuid(['project', 'milestone']);
            Route::get('tax/worksheet', [TaxReturnController::class, 'worksheet']);
            Route::get('tax/calendar', [TaxReturnController::class, 'calendar']);
            Route::get('tax/audit-file', [TaxReturnController::class, 'auditFile']);
            Route::get('tax-returns', [TaxReturnController::class, 'index']);
            Route::post('tax-returns', [TaxReturnController::class, 'store']);
            Route::get('tax-returns/{taxReturn}', [TaxReturnController::class, 'show'])->whereUuid('taxReturn');
            Route::post('tax-returns/{taxReturn}/settle', [TaxReturnController::class, 'settle'])->whereUuid('taxReturn');
            Route::get('tax-returns/{taxReturn}/settle-preview', [TaxReturnController::class, 'settlePreview'])->whereUuid('taxReturn');   // 172: what settling would pay
            Route::post('tax/withholding/clear', [TaxReturnController::class, 'clear']);   // 172: tax customers withheld, cleared
            Route::post('tax/withholding/cleared/{entry}/reverse', [TaxReturnController::class, 'undoClear'])->whereUuid('entry');
            Route::post('tax-rates', [TaxRateController::class, 'store']);

            Route::get('customers', [CustomerController::class, 'index']);
            Route::post('customers', [CustomerController::class, 'store']);
            Route::post('imports/customers', [ImportController::class, 'store'])->defaults('kind', 'customers');
            Route::post('imports/suppliers', [ImportController::class, 'store'])->defaults('kind', 'suppliers');
            Route::post('imports/items', [ImportController::class, 'store'])->defaults('kind', 'items');
            Route::post('imports/accounts', [ImportController::class, 'store'])->defaults('kind', 'accounts');
            Route::post('imports/opening-balances', [ImportController::class, 'openingBalances']);
            Route::post('imports/journals', [ImportController::class, 'journals']);   // Module 6
            Route::post('imports/open-invoices', [ImportController::class, 'store'])->defaults('kind', 'open-invoices');
            Route::post('imports/open-bills', [ImportController::class, 'store'])->defaults('kind', 'open-bills');
            Route::post('imports/bank-accounts', [ImportController::class, 'store'])->defaults('kind', 'bank-accounts');
            Route::post('imports/stock-on-hand', [ImportController::class, 'store'])->defaults('kind', 'stock-on-hand');
            Route::post('imports/fixed-assets', [ImportController::class, 'store'])->defaults('kind', 'fixed-assets');
            // Step 11: the fields an import reads and the headings it knows them by, for "Match your columns".
            foreach (['customers', 'suppliers', 'items', 'accounts', 'open-invoices', 'open-bills', 'bank-accounts', 'stock-on-hand', 'fixed-assets', 'journals', 'opening-balances'] as $importKind) {
                Route::get("imports/{$importKind}/columns", [ImportController::class, 'columns'])->defaults('kind', $importKind);
            }
            Route::get('customers/{customer}', [CustomerController::class, 'show']);
            Route::get('customers/{customer}/statement', [CustomerController::class, 'statement']);
            // 141: what a customer or supplier owes next to the credits they hold; a credit applied; one settlement un-applied.
            Route::get('customers/{customer}/open-items', [OpenItemController::class, 'customer']);
            Route::get('suppliers/{supplier}/open-items', [OpenItemController::class, 'supplier']);
            Route::post('open-items/apply', [OpenItemController::class, 'apply']);
            Route::post('open-items/unapply', [OpenItemController::class, 'unapply']);
            Route::put('customers/{customer}', [CustomerController::class, 'update']);

            Route::get('invoices', [InvoiceController::class, 'index']);
            Route::post('invoices', [InvoiceController::class, 'store']);
            Route::get('invoices/withholding', [InvoiceController::class, 'withholding']);   // 180: before {invoice}
            Route::get('invoices/{invoice}', [InvoiceController::class, 'show']);
            Route::put('invoices/{invoice}', [InvoiceController::class, 'update']);
            Route::post('invoices/{invoice}/submit', [InvoiceController::class, 'submit']);
            Route::post('invoices/{invoice}/reject', [InvoiceController::class, 'reject']);
            Route::post('invoices/{invoice}/approve', [InvoiceController::class, 'approve']);
            Route::post('invoices/{invoice}/void', [InvoiceController::class, 'void']);
            Route::post('invoices/{invoice}/retention', [InvoiceController::class, 'retain']);
            Route::post('invoices/{invoice}/retention/release', [InvoiceController::class, 'releaseRetention']);
            Route::get('invoices/{invoice}/history', [InvoiceController::class, 'history']);
            // Another number for a posted invoice, credit note, bill or supplier credit, kept in its history (117).
            Route::post('documents/{document}/number', [RenumberController::class, 'update'])->whereUuid('document');
            Route::post('documents/{document}/withholding-certificate', [WithholdingCertificateController::class, 'update'])->whereUuid('document');   // 181
            Route::get('invoices/{invoice}/pdf', [InvoiceController::class, 'pdf']);
            // 153: a delivery note on paper for a posted invoice or cash sale: its goods, no prices; moves nothing.
            Route::get('invoices/{invoice}/delivery-note.pdf', [InvoiceController::class, 'deliveryNote'])->whereUuid('invoice');
            Route::get('sales-receipts/{salesReceipt}/delivery-note.pdf', [SalesReceiptController::class, 'deliveryNote'])->whereUuid('salesReceipt');

            // Quotes and sales orders (056): the same controller, each route finding only its own kind.
            Route::get('sales-orders/back-orders', [QuoteController::class, 'backOrders']);   // 067, before {salesOrder}
            foreach (['quotes' => ['quote', 'quote'], 'sales-orders' => ['sales_order', 'salesOrder']] as $path => [$kind, $param]) {
                Route::get($path, [QuoteController::class, 'index'])->defaults('kind', $kind);
                Route::post($path, [QuoteController::class, 'store'])->defaults('kind', $kind);
                Route::get("{$path}/{{$param}}", [QuoteController::class, 'show']);
                Route::put("{$path}/{{$param}}", [QuoteController::class, 'update']);
                Route::post("{$path}/{{$param}}/accept", [QuoteController::class, 'accept']);
                Route::post("{$path}/{{$param}}/cancel", [QuoteController::class, 'cancel']);
                Route::post("{$path}/{{$param}}/convert", [QuoteController::class, 'convert']);
                Route::get("{$path}/{{$param}}/history", [QuoteController::class, 'history']);
                Route::get("{$path}/{{$param}}/pdf", [QuoteController::class, 'pdf']);   // on paper, in the one layout (DocumentPdf)
            }
            Route::post('quotes/{quote}/send', [QuoteController::class, 'send']);
            Route::post('sales-orders/{salesOrder}/close', [QuoteController::class, 'close']);
            Route::post('sales-orders/{salesOrder}/deliver', [DeliveryNoteController::class, 'deliver']);
            Route::post('sales-orders/{salesOrder}/deposit', [QuoteController::class, 'deposit']);   // 161: money received before invoicing
            Route::get('delivery-notes', [DeliveryNoteController::class, 'index']);
            Route::get('delivery-notes/uninvoiced', [DeliveryNoteController::class, 'uninvoiced']);   // before {deliveryNote}
            Route::get('delivery-notes/{deliveryNote}', [DeliveryNoteController::class, 'show'])->whereUuid('deliveryNote');
            Route::get('delivery-notes/{deliveryNote}/history', [DeliveryNoteController::class, 'history'])->whereUuid('deliveryNote');
            Route::get('delivery-notes/{deliveryNote}/pdf', [DeliveryNoteController::class, 'pdf'])->whereUuid('deliveryNote');   // 153: on paper
            Route::post('delivery-notes/{deliveryNote}/void', [DeliveryNoteController::class, 'void'])->whereUuid('deliveryNote');
            // 162: proof of delivery, and the files kept with the note (the signed copy).
            Route::post('delivery-notes/{deliveryNote}/received', [DeliveryNoteController::class, 'received'])->whereUuid('deliveryNote');
            Route::get('delivery-notes/{deliveryNote}/attachments', [AttachmentController::class, 'indexDelivery'])->whereUuid('deliveryNote');
            foreach (['invoices' => ['invoice', 'invoice'], 'bills' => ['bill', 'bill'], 'expenses' => ['expense', 'expense'], 'expense-claims' => ['expenseClaim', 'expense_claim'],
                'quotes' => ['quote', 'quote'], 'sales-orders' => ['salesOrder', 'sales_order'], 'purchase-orders' => ['purchaseOrder', 'purchase_order'],
                'sales-receipts' => ['salesReceipt', 'sales_receipt']] as $path => [$param, $kind]) {
                Route::get("{$path}/{{$param}}/attachments", [AttachmentController::class, 'index'])->defaults('kind', $kind);
            }
            Route::get('journal-entries/{entry}/attachments', [AttachmentController::class, 'indexJournal']);   // 086
            Route::get('attachments/{attachment}', [AttachmentController::class, 'download'])->whereUuid('attachment');
            Route::post('attachments/{attachment}/remove', [AttachmentController::class, 'remove'])->whereUuid('attachment');
            Route::post('quotes/{quote}/decline', [QuoteController::class, 'decline']);
            Route::post('quotes/{quote}/extend', [QuoteController::class, 'extend']);

            Route::post('invoices/{invoice}/credit-notes', [CreditNoteController::class, 'store']);
            Route::get('credit-notes', [CreditNoteController::class, 'index']);
            Route::post('credit-notes/{creditNote}/apply', [CreditNoteController::class, 'apply']);

            Route::get('suppliers', [SupplierController::class, 'index']);
            Route::post('suppliers', [SupplierController::class, 'store']);
            Route::get('suppliers/{supplier}', [SupplierController::class, 'show']);
            Route::get('suppliers/{supplier}/statement', [SupplierController::class, 'statement']);
            Route::get('customer-statements', [ContactStatementsController::class, 'customers']);   // Create statements
            Route::get('supplier-statements', [ContactStatementsController::class, 'suppliers']);
            Route::put('suppliers/{supplier}', [SupplierController::class, 'update']);

            // Purchase orders (068): issued to a supplier, billed in parts, closed or cancelled; nothing posts.
            Route::get('purchase-orders', [PurchaseOrderController::class, 'index']);
            Route::post('purchase-orders', [PurchaseOrderController::class, 'store']);
            Route::get('purchase-orders/open', [PurchaseOrderController::class, 'open']);   // before {purchaseOrder}
            Route::get('purchase-orders/{purchaseOrder}', [PurchaseOrderController::class, 'show']);
            Route::put('purchase-orders/{purchaseOrder}', [PurchaseOrderController::class, 'update']);
            Route::post('purchase-orders/{purchaseOrder}/issue', [PurchaseOrderController::class, 'issue']);
            Route::post('purchase-orders/{purchaseOrder}/cancel', [PurchaseOrderController::class, 'cancel']);
            Route::post('purchase-orders/{purchaseOrder}/bill', [PurchaseOrderController::class, 'bill']);
            Route::post('purchase-orders/{purchaseOrder}/close', [PurchaseOrderController::class, 'close']);
            Route::post('purchase-orders/{purchaseOrder}/receive', [PurchaseOrderController::class, 'receive']);
            Route::get('goods-receipts', [GoodsReceiptController::class, 'index']);
            Route::get('goods-receipts/unbilled', [GoodsReceiptController::class, 'unbilled']);   // before {goodsReceipt}
            Route::get('goods-receipts/{goodsReceipt}', [GoodsReceiptController::class, 'show'])->whereUuid('goodsReceipt');
            Route::get('goods-receipts/{goodsReceipt}/history', [GoodsReceiptController::class, 'history'])->whereUuid('goodsReceipt');
            Route::post('goods-receipts/{goodsReceipt}/void', [GoodsReceiptController::class, 'void'])->whereUuid('goodsReceipt');
            Route::get('purchase-orders/{purchaseOrder}/history', [PurchaseOrderController::class, 'history']);
            Route::get('purchase-orders/{purchaseOrder}/pdf', [PurchaseOrderController::class, 'pdf']);   // on paper (DocumentPdf)
            Route::get('bills', [BillController::class, 'index']);
            Route::post('bills', [BillController::class, 'store']);
            Route::get('bills/reference-check', [BillController::class, 'referenceCheck']);
            Route::get('bills/withholding/{supplier}', [BillController::class, 'withholding'])->whereUuid('supplier');   // 180
            Route::get('bills/{bill}', [BillController::class, 'show']);
            Route::put('bills/{bill}', [BillController::class, 'update']);
            Route::post('bills/{bill}/submit', [BillController::class, 'submit']);
            Route::post('bills/{bill}/reject', [BillController::class, 'reject']);
            Route::post('bills/{bill}/approve', [BillController::class, 'approve']);
            Route::post('bills/{bill}/void', [BillController::class, 'void']);
            Route::get('bills/{bill}/history', [BillController::class, 'history']);

            Route::post('bills/{bill}/credits', [SupplierCreditController::class, 'store']);
            Route::get('bills/{bill}/landed-costs', [LandedCostController::class, 'index']);
            Route::post('bills/{bill}/landed-costs', [LandedCostController::class, 'store']);
            Route::get('supplier-credits', [SupplierCreditController::class, 'index']);
            Route::put('supplier-credits/{supplierCredit}', [SupplierCreditController::class, 'update']);   // a draft changed; voided through bills/{bill}/void
            Route::post('supplier-credits/{supplierCredit}/apply', [SupplierCreditController::class, 'apply']);

            Route::get('sales-receipts', [SalesReceiptController::class, 'index']);
            Route::post('sales-receipts', [SalesReceiptController::class, 'store']);
            Route::get('sales-receipts/{salesReceipt}', [SalesReceiptController::class, 'show']);
            Route::put('sales-receipts/{salesReceipt}', [SalesReceiptController::class, 'update']);   // a draft changed (E1); a posted one edited in place (155)
            Route::post('sales-receipts/{salesReceipt}/post', [SalesReceiptController::class, 'post']);   // a draft posted (E1)
            Route::get('sales-receipts/{salesReceipt}/history', [SalesReceiptController::class, 'history']);
            Route::get('sales-receipts/{salesReceipt}/pdf', [SalesReceiptController::class, 'pdf']);   // the receipt on paper (DocumentPdf)
            Route::post('sales-receipts/{salesReceipt}/void', [SalesReceiptController::class, 'void']);
            Route::post('sales-receipts/{salesReceipt}/credit-notes', [CreditNoteController::class, 'storeForCashSale']);   // 082

            Route::get('expenses', [ExpenseController::class, 'index']);
            Route::post('expenses', [ExpenseController::class, 'store']);
            Route::get('expenses/withholding/{supplier}', [ExpenseController::class, 'withholding'])->whereUuid('supplier');   // 172
            Route::get('expenses/{expense}', [ExpenseController::class, 'show']);
            Route::put('expenses/{expense}', [ExpenseController::class, 'update']);   // a draft changed (E1)
            Route::post('expenses/{expense}/post', [ExpenseController::class, 'post']);   // a draft posted (E1)
            Route::get('expenses/{expense}/history', [ExpenseController::class, 'history']);
            Route::post('expenses/{expense}/void', [ExpenseController::class, 'void']);

            Route::get('payments-made', [PaymentMadeController::class, 'index']);
            Route::post('payments-made', [PaymentMadeController::class, 'store']);
            Route::post('payments-made/batch', [PaymentMadeController::class, 'batch']);   // Module 3: batch payments
            Route::get('payments-made/bank-file', [PaymentMadeController::class, 'bankFile']);   // Module 3: the bank payment file
            Route::get('purchase-requisitions', [PurchaseRequisitionController::class, 'index']);   // 084
            Route::post('purchase-requisitions', [PurchaseRequisitionController::class, 'store']);
            Route::get('purchase-requisitions/options', [PurchaseRequisitionController::class, 'options']);   // 132: the form, for anyone who may ask
            Route::get('purchase-requisitions/{purchaseRequisition}', [PurchaseRequisitionController::class, 'show'])->whereUuid('purchaseRequisition');
            Route::put('purchase-requisitions/{purchaseRequisition}', [PurchaseRequisitionController::class, 'update'])->whereUuid('purchaseRequisition');
            Route::post('purchase-requisitions/{purchaseRequisition}/submit', [PurchaseRequisitionController::class, 'submit'])->whereUuid('purchaseRequisition');
            Route::post('purchase-requisitions/{purchaseRequisition}/approve', [PurchaseRequisitionController::class, 'approve'])->whereUuid('purchaseRequisition');
            Route::post('purchase-requisitions/{purchaseRequisition}/reject', [PurchaseRequisitionController::class, 'reject'])->whereUuid('purchaseRequisition');
            Route::post('purchase-requisitions/{purchaseRequisition}/withdraw', [PurchaseRequisitionController::class, 'withdraw'])->whereUuid('purchaseRequisition');
            Route::post('purchase-requisitions/{purchaseRequisition}/order', [PurchaseRequisitionController::class, 'order'])->whereUuid('purchaseRequisition');
            Route::get('expense-claims', [ExpenseClaimController::class, 'index']);   // 083
            Route::post('expense-claims', [ExpenseClaimController::class, 'store']);
            Route::get('expense-claims/{expenseClaim}', [ExpenseClaimController::class, 'show'])->whereUuid('expenseClaim');
            Route::get('expense-claims/{expenseClaim}/history', [ExpenseClaimController::class, 'history'])->whereUuid('expenseClaim');
            Route::post('expense-claims/{expenseClaim}/submit', [ExpenseClaimController::class, 'submit'])->whereUuid('expenseClaim');
            Route::put('expense-claims/{expenseClaim}', [ExpenseClaimController::class, 'update'])->whereUuid('expenseClaim');   // 163: a draft, by its claimant
            Route::get('payments-made/withholding/{supplier}', [PaymentMadeController::class, 'withholding']);
            Route::get('payments-made/{paymentMade}', [PaymentMadeController::class, 'show']);
            Route::put('payments-made/{paymentMade}', [PaymentMadeController::class, 'update']);   // 147: a posted payment edited in place, with a reason
            Route::get('payments-made/{paymentMade}/history', [PaymentMadeController::class, 'history']);
            Route::post('payments-made/{paymentMade}/reverse', [PaymentMadeController::class, 'reverse']);
            Route::post('payments-made/{paymentMade}/allocate', [PaymentMadeController::class, 'allocate']);
            // Module 3: scheduled payments (103). A plan for a later day; confirmed by hand once the money went out.
            Route::get('scheduled-payments', [ScheduledPaymentController::class, 'index']);
            Route::post('scheduled-payments', [ScheduledPaymentController::class, 'store']);
            Route::get('scheduled-payments/{scheduledPayment}', [ScheduledPaymentController::class, 'show']);
            Route::put('scheduled-payments/{scheduledPayment}', [ScheduledPaymentController::class, 'update']);
            Route::post('scheduled-payments/{scheduledPayment}/confirm', [ScheduledPaymentController::class, 'confirm']);
            Route::post('scheduled-payments/{scheduledPayment}/cancel', [ScheduledPaymentController::class, 'cancel']);

            Route::get('refunds', [RefundController::class, 'index']);
            Route::post('refunds/customer', [RefundController::class, 'storeCustomer']);
            Route::post('refunds/supplier', [RefundController::class, 'storeSupplier']);
            Route::get('refunds/{refund}', [RefundController::class, 'show']);
            Route::put('refunds/{refund}', [RefundController::class, 'update']);   // 147
            Route::get('refunds/{refund}/history', [RefundController::class, 'history']);
            Route::post('refunds/{refund}/reverse', [RefundController::class, 'reverse']);

            Route::get('payments-received', [PaymentReceivedController::class, 'index']);
            Route::post('payments-received', [PaymentReceivedController::class, 'store']);
            Route::get('payments-received/withholding', [PaymentReceivedController::class, 'withholding']);   // 172: before {payment}
            Route::get('payments-received/{payment}', [PaymentReceivedController::class, 'show']);
            Route::put('payments-received/{payment}', [PaymentReceivedController::class, 'update']);   // 147
            Route::get('payments-received/{payment}/history', [PaymentReceivedController::class, 'history']);
            Route::get('payments-received/{payment}/pdf', [PaymentReceivedController::class, 'pdf']);   // the receipt on paper
            Route::post('payments-received/{payment}/reverse', [PaymentReceivedController::class, 'reverse']);
            Route::post('payments-received/{payment}/bounce', [PaymentReceivedController::class, 'bounce']);
            Route::post('payments-received/{payment}/allocate', [PaymentReceivedController::class, 'allocate']);

            Route::get('items', [ItemController::class, 'index']);
            Route::post('items', [ItemController::class, 'store']);
            Route::get('items/{item}', [ItemController::class, 'show']);
            Route::put('items/{item}', [ItemController::class, 'update']);
            Route::post('items/{item}/units', [ItemController::class, 'addUnit']);   // 072
            Route::put('items/{item}/components', [ItemController::class, 'setComponents']);   // 073
            Route::post('items/{item}/variants', [ItemController::class, 'makeVariants']);   // 089
            Route::put('items/{item}/locations', [ItemController::class, 'setLocation']);   // 090
            Route::get('items/{item}/assembly', [AssemblyController::class, 'show']);   // 087
            Route::put('items/{item}/assembly', [AssemblyController::class, 'setParts']);
            Route::post('items/{item}/builds', [AssemblyController::class, 'build']);
            Route::get('price-lists', [PriceListController::class, 'index']);   // 080
            Route::get('price-lists/prices', [PriceListController::class, 'prices']);
            Route::post('price-lists', [PriceListController::class, 'store']);
            Route::get('price-lists/{priceList}', [PriceListController::class, 'show'])->whereUuid('priceList');
            Route::put('price-lists/{priceList}', [PriceListController::class, 'update'])->whereUuid('priceList');
            Route::put('price-lists/{priceList}/prices', [PriceListController::class, 'setPrices'])->whereUuid('priceList');
            Route::post('items/{item}/units/{unit}/archive', [ItemController::class, 'archiveUnit'])->whereUuid('unit');
            Route::get('warehouses', [WarehouseController::class, 'index']);
            Route::post('warehouses', [WarehouseController::class, 'store']);
            Route::put('warehouses/{warehouse}', [WarehouseController::class, 'update']);
            Route::get('bins', [BinController::class, 'index']);   // 098: bins inside warehouses
            Route::post('bins', [BinController::class, 'store']);
            Route::put('bins/{bin}', [BinController::class, 'update'])->whereUuid('bin');
            Route::put('bins/{bin}/items', [BinController::class, 'setItems'])->whereUuid('bin');
            Route::get('stock', [StockController::class, 'index']);
            Route::get('stock/on-hand', [StockController::class, 'onHand']);
            Route::post('stock/adjustments', [StockController::class, 'adjust']);
            Route::post('stock/issues', [StockController::class, 'issue']);
            Route::post('stock/counts', [StockController::class, 'count']);
            Route::post('stock/transfers', [StockController::class, 'transfer']);
            Route::get('stock/reorder', [StockController::class, 'reorder']);
            Route::post('stock/reorder/purchase-orders', [StockController::class, 'orderLow']);   // 075
            Route::get('stock/batches', [StockController::class, 'batches']);   // 074

            Route::get('bank-accounts', [BankAccountController::class, 'index']);
            Route::post('bank-accounts', [BankAccountController::class, 'store']);
            Route::get('bank-accounts/{bankAccount}', [BankAccountController::class, 'show']);
            Route::put('bank-accounts/{bankAccount}', [BankAccountController::class, 'update']);
            Route::get('bank-accounts/{bankAccount}/register', [BankAccountController::class, 'register']);
            Route::get('bank-accounts/{bankAccount}/cheques', [ChequeController::class, 'index']);
            // Post-dated cheques (062): held, then presented as a payment, or cancelled.
            Route::get('post-dated-cheques', [PostDatedChequeController::class, 'index']);
            Route::post('post-dated-cheques', [PostDatedChequeController::class, 'store']);
            Route::post('post-dated-cheques/{cheque}/present', [PostDatedChequeController::class, 'present']);
            Route::post('post-dated-cheques/{cheque}/cancel', [PostDatedChequeController::class, 'cancel']);
            Route::get('bank-accounts/{bankAccount}/cash-counts', [CashCountController::class, 'index']);
            Route::post('bank-accounts/{bankAccount}/cash-counts', [CashCountController::class, 'store']);
            Route::get('bank-accounts/{bankAccount}/statement-lines', [StatementController::class, 'index']);
            Route::post('bank-accounts/{bankAccount}/statements', [StatementController::class, 'import']);
            Route::post('statement-lines/{statementLine}/match', [StatementController::class, 'match']);
            Route::post('statement-lines/{statementLine}/categorise', [StatementController::class, 'categorise']);
            Route::post('statement-lines/{statementLine}/split', [StatementController::class, 'split']);   // 077
            Route::post('statement-lines/{statementLine}/exclude', [StatementController::class, 'exclude']);
            Route::post('statement-lines/{statementLine}/undo', [StatementController::class, 'undo']);
            Route::post('bank-accounts/{bankAccount}/apply-rules', [StatementController::class, 'applyRules']);   // 076
            Route::get('bank-rules', [BankRuleController::class, 'index']);
            Route::post('bank-rules', [BankRuleController::class, 'store']);
            Route::put('bank-rules/{bankRule}', [BankRuleController::class, 'update'])->whereUuid('bankRule');
            Route::delete('bank-rules/{bankRule}', [BankRuleController::class, 'destroy'])->whereUuid('bankRule');
            Route::get('bank-accounts/{bankAccount}/reconciliations', [ReconciliationController::class, 'index']);
            Route::post('bank-accounts/{bankAccount}/reconciliations', [ReconciliationController::class, 'store']);
            Route::get('reconciliations', [ReconciliationController::class, 'all']);   // every account's, to find a report
            Route::get('reconciliation-changes', [ReconciliationController::class, 'changes']);   // 150: changes to reconciled transactions
            Route::get('reconciliations/{reconciliation}', [ReconciliationController::class, 'show']);
            Route::put('reconciliations/{reconciliation}', [ReconciliationController::class, 'update']);
            Route::post('reconciliations/{reconciliation}/complete', [ReconciliationController::class, 'complete']);
            Route::post('reconciliations/{reconciliation}/undo', [ReconciliationController::class, 'undo']);
            Route::delete('reconciliations/{reconciliation}', [ReconciliationController::class, 'destroy']);

            Route::get('banking/transfers', [BankingController::class, 'index']);
            Route::post('banking/transfers', [BankingController::class, 'transfer']);
            Route::get('banking/transfers/{transfer}', [BankingController::class, 'show']);
            Route::put('banking/transfers/{transfer}', [BankingController::class, 'update']);
            Route::post('banking/transfers/{transfer}/void', [BankingController::class, 'void']);
            Route::get('banking/transfers/{transfer}/history', [BankingController::class, 'history']);
            Route::get('bank-deposits', [BankDepositController::class, 'index']);
            Route::get('bank-deposits/options', [BankDepositController::class, 'options']);
            Route::post('bank-deposits', [BankDepositController::class, 'store']);
            Route::get('bank-deposits/{bankDeposit}', [BankDepositController::class, 'show']);
            Route::put('bank-deposits/{bankDeposit}', [BankDepositController::class, 'update']);
            Route::post('bank-deposits/{bankDeposit}/void', [BankDepositController::class, 'void']);
            // 138 (E2): journals, deposits, payments, refunds and transfers kept as drafts, posted through their own forms' endpoints.
            Route::get('transaction-drafts', [TransactionDraftController::class, 'index']);
            Route::post('transaction-drafts', [TransactionDraftController::class, 'store']);
            Route::get('transaction-drafts/{transactionDraft}', [TransactionDraftController::class, 'show'])->whereUuid('transactionDraft');
            Route::put('transaction-drafts/{transactionDraft}', [TransactionDraftController::class, 'update'])->whereUuid('transactionDraft');
            Route::delete('transaction-drafts/{transactionDraft}', [TransactionDraftController::class, 'destroy'])->whereUuid('transactionDraft');
            Route::post('transaction-drafts/{transactionDraft}/post', [TransactionDraftController::class, 'post'])->whereUuid('transactionDraft');

            Route::get('reports/trial-balance', [LedgerController::class, 'trialBalance']);
            Route::get('reports/general-ledger', [LedgerController::class, 'generalLedger']);
            Route::get('reports/journal', [LedgerController::class, 'journal']);   // every entry with its lines
            Route::get('reports/filter-choices', [\App\Http\Controllers\ReportFilterController::class, 'choices']);   // step 11: the Filter bar's names, tags, people
            Route::get('reports/exchange-gains/realized', [\App\Http\Controllers\ExchangeGainsController::class, 'realized']);
            Route::get('reports/exchange-gains/unrealized', [\App\Http\Controllers\ExchangeGainsController::class, 'unrealized']);
            Route::get('reports/balance-sheet', [LedgerController::class, 'balanceSheet']);
            Route::get('reports/bin-card', [LedgerController::class, 'binCard']);
            Route::get('reports/inventory-valuation', [LedgerController::class, 'inventoryValuation']);
            Route::get('reports/stock-movement', [StockReportController::class, 'movement']);
            Route::get('reports/stock-ageing', [StockReportController::class, 'ageing']);
            Route::get('reports/ar-ageing', [LedgerController::class, 'arAgeing']);
            Route::get('reports/transactions', [\App\Http\Controllers\TransactionReportController::class, 'index']);   // invoice, bill, payment and transaction lists
            Route::get('reports/ap-ageing', [LedgerController::class, 'apAgeing']);
            Route::get('reports/payables-receivables-check', [LedgerController::class, 'payablesReceivablesCheck']);   // 139: control accounts against open items
            Route::get('reports/profit-and-loss', [LedgerController::class, 'profitAndLoss']);
            Route::get('reports/profit-and-loss/columns', [LedgerController::class, 'profitAndLossColumns']);   // Display columns by
            Route::get('reports/budget-vs-actuals', [\App\Http\Controllers\BudgetController::class, 'vsActuals']);   // 119
            Route::get('budgets', [\App\Http\Controllers\BudgetController::class, 'index']);   // 119: Budgeting
            Route::post('budgets', [\App\Http\Controllers\BudgetController::class, 'store']);
            Route::get('budgets/{budget}', [\App\Http\Controllers\BudgetController::class, 'show'])->whereUuid('budget');
            Route::put('budgets/{budget}', [\App\Http\Controllers\BudgetController::class, 'update'])->whereUuid('budget');
            Route::delete('budgets/{budget}', [\App\Http\Controllers\BudgetController::class, 'destroy'])->whereUuid('budget');
            Route::get('reports/cash-flow', [FinancialStatementController::class, 'cashFlow']);
            Route::get('reports/cash-forecast', [FinancialStatementController::class, 'cashForecast']);
            Route::get('reports/kpis', [FinancialStatementController::class, 'kpis']);
            Route::get('reports/changes-in-equity', [FinancialStatementController::class, 'changesInEquity']);
            Route::get('reports/notes', [FinancialStatementController::class, 'notes']);   // Module 10: the notes pack
            Route::get('reports/financial-health', [FinancialStatementController::class, 'health']);
            Route::get('reports/profit-by-dimension', [AnalysisReportController::class, 'profitByDimension']);
            Route::get('reports/custom', [AnalysisReportController::class, 'custom']);
            Route::get('reports/sales', [AnalysisReportController::class, 'sales']);
            Route::post('reports/exports', [ReportExportController::class, 'store']);
            Route::get('saved-reports', [SavedReportController::class, 'index']);
            Route::post('saved-reports', [SavedReportController::class, 'store']);
            Route::get('saved-reports/{savedReport}', [SavedReportController::class, 'show']);
            Route::put('saved-reports/{savedReport}', [SavedReportController::class, 'update']);
            Route::delete('saved-reports/{savedReport}', [SavedReportController::class, 'destroy']);
            Route::get('audit-log', [AuditLogController::class, 'index']);
            Route::get('audit-log/verify', [AuditLogController::class, 'verify']);
            Route::get('reports/purchases', [AnalysisReportController::class, 'purchases']);
        });
    });
});
