<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Domain\Banking\BankLikeName;
use App\Domain\Inventory\Models\Item;
use App\Domain\Inventory\Models\Warehouse;
use App\Domain\Ledger\JournalReferences;
use App\Domain\Ledger\Models\Account;
use App\Domain\Ledger\Models\Dimension;
use App\Domain\Ledger\OpeningLock;
use App\Domain\Ledger\Rounding;
use App\Domain\Tenancy\Support\CountryPack;
use App\Support\DateFormat;
use Brick\Math\BigDecimal;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Module 1: customers, suppliers, items and accounts brought in from a CSV file (a spreadsheet saved as CSV), and the
 * opening trial balance (openingBalances, below). Each row goes through
 * the same endpoint as adding one by hand, so the same rules, checks and audit apply. "Check" runs every row and keeps
 * nothing; an import keeps all the rows or none: one refused row and nothing is added. The file is read, never stored.
 */
final class ImportController extends Controller
{
    private const MAX_ROWS = 2000;

    /** Step 11: how this file writes its dates (the company's Date format unless the person chose another) and in which calendar. */
    private string $dateFormat = DateFormat::DEFAULT;

    private string $calendar = 'gregorian';

    /** Step 11: the extra columns an open invoice or bill row may carry for a customer or supplier it adds. */
    private const NEW_CONTACT = ['contact_email' => 'email', 'contact_phone' => 'phone', 'contact_tax_id' => 'tax_id'];

    /** Step 11: field names for the column-matching step (the web's "Match your columns"); others are written from the field. */
    private const FIELD_LABELS = ['contact_email' => 'Email (a new customer or supplier)', 'contact_phone' => 'Phone (a new customer or supplier)',
        'contact_tax_id' => 'Tax ID (a new customer or supplier)', 'due_date' => 'Due date', 'fx_rate' => 'Exchange rate', 'tax_id' => 'Tax ID',
        'payment_terms_days' => 'Payment terms (days)', 'credit_limit' => 'Credit limit', 'sale_price' => 'Sale price', 'purchase_price' => 'Purchase price',
        'reorder_point' => 'Reorder point', 'authority_item_code' => 'Tax authority item code', 'sku' => 'Item code (SKU)',
        'address.line1' => 'Address line 1', 'address.line2' => 'Address line 2', 'address.city' => 'City', 'address.region' => 'Region',
        'address.postal_code' => 'Postal code', 'address.country' => 'Country', 'bank_details.bank_name' => 'Bank', 'bank_details.account_number' => 'Account number',
        'bank_details.branch' => 'Branch', 'bank_details.provider' => 'Wallet provider', 'bank_details.wallet_number' => 'Wallet number', 'float_amount' => 'Float',
        'parent' => 'Parent (main account)', 'expires_on' => 'Expires on', 'residual_value' => 'Residual value', 'useful_life_months' => 'Useful life (months)',
        'useful_life_years' => 'Useful life (years)', 'annual_rate' => 'Annual rate', 'opening_depreciation' => 'Depreciation to date',
        'asset_account' => 'Asset account', 'depreciation_account' => 'Accumulated depreciation account', 'expense_account' => 'Depreciation expense account',
        'depreciation_starts_on' => 'Depreciation starts on', 'debit' => 'Debit', 'credit' => 'Credit', 'memo' => 'Memo', 'description' => 'Description',
        'date' => 'Date', 'journal_number' => 'Journal number', 'account' => 'Account (code or name)', 'tax_code' => 'Tax code',
        'class' => 'Class', 'location' => 'Location', 'project' => 'Project', 'currency' => 'Currency'];

    /** 168: the kinds only the opening balances bring in, each with what to do instead once they are locked. */
    private const OPENING_KINDS = [
        'open-invoices' => 'An invoice missed then is entered as a new invoice dated after :date.',
        'open-bills' => 'A bill missed then is entered as a new bill dated after :date.',
        'stock-on-hand' => 'Stock comes in with a bill or a stock count now.',
    ];

    /** kind => [controller, permission, the controller's action, the fields a file must have] */
    private const KINDS = [
        'customers' => [CustomerController::class, 'contacts.create', 'store', ['name']],
        'suppliers' => [SupplierController::class, 'contacts.create', 'store', ['name']],
        'items' => [ItemController::class, 'inventory.items', 'store', ['name']],
        'accounts' => [ChartController::class, 'accounting.chart', 'store', ['code', 'name', 'type']],
        // Open invoices and bills from the old books (057), each through POST opening-balances/invoices or bills.
        'open-invoices' => [OpeningBalanceController::class, 'accounting.opening', 'invoice', ['contact', 'number', 'issue_date', 'amount']],
        'open-bills' => [OpeningBalanceController::class, 'accounting.opening', 'bill', ['contact', 'reference', 'issue_date', 'amount']],
        // Bank, cash and wallet accounts with their details (balances come from the opening balances), each through POST bank-accounts.
        'bank-accounts' => [BankAccountController::class, 'banking.manage', 'store', ['name', 'kind']],
        // Stock on hand at the conversion date, each row through POST stock/adjustments as opening stock (Dr inventory, Cr opening balance equity).
        'stock-on-hand' => [StockController::class, 'inventory.adjust', 'adjust', ['item', 'quantity', 'unit_cost']],
        // The fixed asset register, with the depreciation before Evenbooks, each through POST fixed-assets (nothing posts).
        'fixed-assets' => [FixedAssetController::class, 'assets.manage', 'store', ['code', 'name', 'acquired_on', 'cost']],
    ];

    /** How a missing required field is named to the person. */
    private const HEADINGS = ['name' => 'Name', 'code' => 'Code', 'type' => 'Type', 'contact' => 'Customer (or Supplier)', 'number' => 'Number',
        'reference' => 'Supplier invoice number', 'issue_date' => 'Date', 'amount' => 'Amount', 'kind' => 'Kind', 'item' => 'Item', 'quantity' => 'Quantity',
        'unit_cost' => 'Unit cost', 'acquired_on' => 'Acquired on', 'cost' => 'Cost'];

    /** The headings each kind reads (lower case, spaces as underscores), with a few common other names. */
    private const COLUMNS = [
        // 096: with the headings other accounting systems export as well.
        'customers' => ['customer' => 'name', 'customer_name' => 'name', 'display_name' => 'name', 'full_name' => 'name', 'company_name' => 'name', 'ledger_name' => 'name', 'phone_number' => 'phone', 'telephone' => 'phone', 'mobile' => 'phone', 'e_mail' => 'email', 'email_address' => 'email', 'tax_registration_number' => 'tax_id', 'tax_number' => 'tax_id', 'vat_reg_no' => 'tax_id', 'vat_registration_number' => 'tax_id', 'vat_number' => 'tax_id', 'billing_address' => 'address.line1', 'billing_street' => 'address.line1', 'billing_city' => 'address.city', 'billing_state' => 'address.region', 'billing_zip' => 'address.postal_code', 'street1' => 'address.line1', 'street2' => 'address.line2', 'town' => 'address.city', 'county' => 'address.region', 'state' => 'address.region', 'post_code' => 'address.postal_code', 'postcode' => 'address.postal_code', 'pin_code' => 'address.postal_code', 'payment_terms' => 'payment_terms_days', 'credit_terms' => 'payment_terms_days', 'name' => 'name', 'tax_id' => 'tax_id', 'tin' => 'tax_id', 'email' => 'email', 'phone' => 'phone', 'website' => 'website',
            'currency' => 'currency', 'payment_terms_days' => 'payment_terms_days', 'terms' => 'payment_terms_days', 'credit_limit' => 'credit_limit',
            'notes' => 'notes', 'address' => 'address.line1', 'address_line1' => 'address.line1', 'address_line2' => 'address.line2',
            'city' => 'address.city', 'region' => 'address.region', 'postal_code' => 'address.postal_code',
            'country' => 'address.country', 'country_code' => 'address.country', 'billing_country' => 'address.country'],
        'suppliers' => ['vendor' => 'name', 'vendor_name' => 'name', 'supplier' => 'name', 'supplier_name' => 'name', 'display_name' => 'name', 'full_name' => 'name', 'company_name' => 'name', 'ledger_name' => 'name', 'phone_number' => 'phone', 'telephone' => 'phone', 'mobile' => 'phone', 'e_mail' => 'email', 'email_address' => 'email', 'tax_registration_number' => 'tax_id', 'tax_number' => 'tax_id', 'vat_reg_no' => 'tax_id', 'vat_registration_number' => 'tax_id', 'vat_number' => 'tax_id', 'billing_address' => 'address.line1', 'billing_street' => 'address.line1', 'billing_city' => 'address.city', 'billing_state' => 'address.region', 'billing_zip' => 'address.postal_code', 'street1' => 'address.line1', 'street2' => 'address.line2', 'town' => 'address.city', 'county' => 'address.region', 'state' => 'address.region', 'post_code' => 'address.postal_code', 'postcode' => 'address.postal_code', 'pin_code' => 'address.postal_code', 'payment_terms' => 'payment_terms_days', 'credit_terms' => 'payment_terms_days', 'name' => 'name', 'tax_id' => 'tax_id', 'tin' => 'tax_id', 'email' => 'email', 'phone' => 'phone', 'website' => 'website',
            'currency' => 'currency', 'payment_terms_days' => 'payment_terms_days', 'terms' => 'payment_terms_days', 'notes' => 'notes',
            'address' => 'address.line1', 'address_line1' => 'address.line1', 'address_line2' => 'address.line2', 'city' => 'address.city',
            'region' => 'address.region', 'postal_code' => 'address.postal_code',
            'country' => 'address.country', 'country_code' => 'address.country', 'billing_country' => 'address.country'],
        'items' => ['product/service_name' => 'name', 'product/service' => 'name', 'item_name' => 'name', 'item' => 'name', 'stock_item' => 'name', 'item_code' => 'sku', 'stock_code' => 'sku', 'sales_price_/_rate' => 'sale_price', 'sales_price' => 'sale_price', 'selling_price' => 'sale_price', 'rate' => 'sale_price', 'purchase_cost' => 'purchase_price', 'cost_price' => 'purchase_price', 'item_type' => 'type', 'name' => 'name', 'sku' => 'sku', 'code' => 'sku', 'type' => 'type', 'unit' => 'unit', 'sale_price' => 'sale_price', 'price' => 'sale_price',
            'purchase_price' => 'purchase_price', 'cost' => 'purchase_price', 'reorder_point' => 'reorder_point', 'authority_item_code' => 'authority_item_code'],
        // The chart: a parent is named by its code, above its accounts in the file.
        'accounts' => ['code' => 'code', 'account_code' => 'code', 'number' => 'code', 'account_number' => 'code', 'name' => 'name', 'account_name' => 'name',
            'account' => 'name', 'type' => 'type', 'account_type' => 'type', 'account_#' => 'code', 'account_no' => 'code', 'a/c' => 'code', 'ref' => 'code', 'nominal_code' => 'code', 'category' => 'type', 'group' => 'type', 'under' => 'type', 'kind' => 'kind', 'parent' => 'parent', 'parent_code' => 'parent'],
        // A customer or supplier is named as in Evenbooks; dates as 2026-06-30 or 30/06/2026; the amount is what was still open.
        'open-invoices' => ['customer' => 'contact', 'customer_name' => 'contact', 'name' => 'contact', 'number' => 'number', 'invoice_number' => 'number',
            'invoice' => 'number', 'date' => 'issue_date', 'issue_date' => 'issue_date', 'invoice_date' => 'issue_date', 'due_date' => 'due_date', 'due' => 'due_date',
            'currency' => 'currency', 'amount' => 'amount', 'open_amount' => 'amount', 'amount_due' => 'amount', 'balance' => 'amount', 'outstanding' => 'amount',
            'rate' => 'fx_rate', 'fx_rate' => 'fx_rate', 'exchange_rate' => 'fx_rate',
            // Step 11: for a customer added by the import
            'contact_email' => 'contact_email', 'email' => 'contact_email', 'customer_email' => 'contact_email', 'contact_phone' => 'contact_phone', 'phone' => 'contact_phone',
            'customer_phone' => 'contact_phone', 'contact_tax_id' => 'contact_tax_id', 'tax_id' => 'contact_tax_id', 'tin' => 'contact_tax_id'],
        'open-bills' => ['supplier' => 'contact', 'supplier_name' => 'contact', 'name' => 'contact', 'reference' => 'reference', 'supplier_invoice' => 'reference',
            'supplier_invoice_number' => 'reference', 'invoice_number' => 'reference', 'number' => 'number', 'our_number' => 'number',
            'date' => 'issue_date', 'issue_date' => 'issue_date', 'bill_date' => 'issue_date', 'due_date' => 'due_date', 'due' => 'due_date',
            'currency' => 'currency', 'amount' => 'amount', 'open_amount' => 'amount', 'amount_due' => 'amount', 'balance' => 'amount', 'outstanding' => 'amount',
            'rate' => 'fx_rate', 'fx_rate' => 'fx_rate', 'exchange_rate' => 'fx_rate',
            // Step 11: for a supplier added by the import
            'contact_email' => 'contact_email', 'email' => 'contact_email', 'supplier_email' => 'contact_email', 'contact_phone' => 'contact_phone', 'phone' => 'contact_phone',
            'supplier_phone' => 'contact_phone', 'contact_tax_id' => 'contact_tax_id', 'tax_id' => 'contact_tax_id', 'tin' => 'contact_tax_id'],
        'bank-accounts' => ['name' => 'name', 'account_name' => 'name', 'account' => 'name', 'kind' => 'kind', 'type' => 'kind', 'account_type' => 'kind',
            'currency' => 'currency', 'bank' => 'bank_details.bank_name', 'bank_name' => 'bank_details.bank_name', 'account_number' => 'bank_details.account_number',
            'account_no' => 'bank_details.account_number', 'branch' => 'bank_details.branch', 'provider' => 'bank_details.provider',
            'wallet_number' => 'bank_details.wallet_number', 'wallet' => 'bank_details.wallet_number', 'float' => 'float_amount', 'float_amount' => 'float_amount',
            // A sub-account (a savings account under the current account): its main account by code or name, above it in the file or open already.
            'sub_account_of' => 'parent', 'parent' => 'parent', 'parent_account' => 'parent', 'main_account' => 'parent', 'under' => 'parent'],
        // An item by its code (SKU) or its name; the warehouse by its name (added when new); the date the conversion date when empty.
        'stock-on-hand' => ['item' => 'item', 'item_name' => 'item', 'product' => 'item', 'name' => 'item', 'sku' => 'item', 'item_code' => 'item', 'code' => 'item',
            'warehouse' => 'warehouse', 'location' => 'warehouse', 'site' => 'warehouse', 'quantity' => 'quantity', 'qty' => 'quantity',
            'quantity_on_hand' => 'quantity', 'on_hand' => 'quantity', 'unit_cost' => 'unit_cost', 'cost' => 'unit_cost', 'average_cost' => 'unit_cost',
            'date' => 'date', 'as_of' => 'date', 'batch' => 'batch', 'batch_number' => 'batch', 'expires_on' => 'expires_on', 'expiry_date' => 'expires_on'],
        // Accounts by their codes (the standard fixed asset, accumulated depreciation and depreciation accounts when empty).
        'fixed-assets' => ['code' => 'code', 'asset_code' => 'code', 'asset_number' => 'code', 'tag' => 'code', 'name' => 'name', 'asset_name' => 'name',
            'asset' => 'name', 'description' => 'name', 'category' => 'category', 'custodian' => 'custodian', 'keeper' => 'custodian',
            'acquired_on' => 'acquired_on', 'acquired' => 'acquired_on', 'date_acquired' => 'acquired_on', 'purchase_date' => 'acquired_on',
            'acquisition_date' => 'acquired_on', 'in_service_date' => 'acquired_on', 'cost' => 'cost', 'purchase_cost' => 'cost', 'original_cost' => 'cost',
            'residual_value' => 'residual_value', 'salvage_value' => 'residual_value', 'residual' => 'residual_value', 'method' => 'method',
            'depreciation_method' => 'method', 'useful_life_(months)' => 'useful_life_months', 'useful_life_months' => 'useful_life_months',
            'life_months' => 'useful_life_months', 'useful_life_(years)' => 'useful_life_years', 'useful_life_years' => 'useful_life_years',
            'life_years' => 'useful_life_years', 'annual_rate' => 'annual_rate', 'rate' => 'annual_rate', 'depreciation_rate' => 'annual_rate',
            'depreciation_to_date' => 'opening_depreciation', 'accumulated_depreciation' => 'opening_depreciation', 'opening_depreciation' => 'opening_depreciation',
            'asset_account' => 'asset_account', 'accumulated_depreciation_account' => 'depreciation_account', 'depreciation_account' => 'depreciation_account',
            'expense_account' => 'expense_account', 'depreciation_expense_account' => 'expense_account', 'depreciation_starts_on' => 'depreciation_starts_on'],
    ];

    /** Opening balances: one line per account, by its code, as a debit and a credit or one signed balance (debit positive). */
    private const OPENING_COLUMNS = ['code' => 'code', 'account_code' => 'code', 'account' => 'code', 'number' => 'code', 'account_number' => 'code',
        'debit' => 'debit', 'dr' => 'debit', 'credit' => 'credit', 'cr' => 'credit', 'balance' => 'balance', 'amount' => 'balance', 'name' => 'name', 'account_name' => 'name'];

    /**
     * Module 6, step 12: the columns of a journal file. Rows with the same journal number are one journal, kept under that
     * number; a file without numbers makes one journal of each date. The account by its code or its name; the name of a
     * customer or supplier (required on accounts receivable or payable); class, location and project by name or code;
     * a tax code adds the tax line.
     */
    private const JOURNAL_COLUMNS = ['journal_number' => 'journal_number', 'journal_no' => 'journal_number', 'journal' => 'journal_number',
        'reference' => 'journal_number', 'ref' => 'journal_number', 'entry' => 'journal_number', 'entry_number' => 'journal_number', 'jv' => 'journal_number',
        'date' => 'date', 'journal_date' => 'date', 'entry_date' => 'date',
        'account' => 'account', 'account_code' => 'account', 'code' => 'account', 'account_number' => 'account', 'account_name' => 'account', 'gl_account' => 'account',
        'debit' => 'debit', 'dr' => 'debit', 'debits' => 'debit', 'credit' => 'credit', 'cr' => 'credit', 'credits' => 'credit',
        'description' => 'description', 'line_description' => 'description',
        'name' => 'name', 'contact' => 'name', 'customer' => 'name', 'supplier' => 'name', 'vendor' => 'name', 'customer_or_supplier' => 'name',
        'currency' => 'currency', 'currency_code' => 'currency', 'exchange_rate' => 'fx_rate', 'fx_rate' => 'fx_rate',
        'class' => 'class', 'location' => 'location', 'project' => 'project',
        'tax_code' => 'tax_code', 'tax' => 'tax_code', 'tax_rate' => 'tax_code', 'vat_code' => 'tax_code',
        'memo' => 'memo', 'narration' => 'memo',
        'contact_email' => 'contact_email', 'email' => 'contact_email', 'contact_phone' => 'contact_phone', 'phone' => 'contact_phone',
        'contact_tax_id' => 'contact_tax_id', 'tax_id' => 'contact_tax_id', 'tin' => 'contact_tax_id'];

    /** At most this many journals in one file. */
    private const MAX_JOURNALS = 500;

    /** The words a spreadsheet uses for the five account types. */
    private const TYPES = ['asset' => 'asset', 'assets' => 'asset', 'liability' => 'liability', 'liabilities' => 'liability', 'equity' => 'equity',
        'capital' => 'equity', 'income' => 'income', 'revenue' => 'income', 'revenues' => 'income', 'sales' => 'income', 'expense' => 'expense',
        'expenses' => 'expense', 'cost' => 'expense', 'costs' => 'expense'];

    /**
     * 096: the account types (and groups) other books use, as the type and kind they are here; null where the row is
     * left out, and why. Bank, cash and wallet accounts are opened under Banking with their details; the receivable and
     * payable are the one control account each that the documents keep.
     *
     * @var array<string, array{0: ?string, 1: ?string, 2?: string}>
     */
    private const FOREIGN_TYPES = [
        // Account types as one common export names them
        'bank' => [null, null, 'a bank account: open it under Banking'], 'accounts_receivable_(a/r)' => [null, null, 'the receivable: Evenbooks keeps one, from invoices'],
        'accounts_receivable' => [null, null, 'the receivable: Evenbooks keeps one, from invoices'], 'other_current_assets' => ['asset', null], 'fixed_assets' => ['asset', 'fixed_asset'],
        'other_assets' => ['asset', null], 'accounts_payable_(a/p)' => [null, null, 'the payable: Evenbooks keeps one, from bills'],
        'accounts_payable' => [null, null, 'the payable: Evenbooks keeps one, from bills'], 'credit_card' => ['liability', null], 'other_current_liabilities' => ['liability', null],
        'long_term_liabilities' => ['liability', 'loan'], 'other_income' => ['income', 'other_income'], 'cost_of_goods_sold' => ['expense', 'cogs'],
        'other_expense' => ['expense', 'operating'],
        // Another common set (nominal ledger categories)
        'purchases' => ['expense', 'cogs'], 'direct_expenses' => ['expense', 'cogs'], 'overheads' => ['expense', 'operating'], 'current_assets' => ['asset', null],
        'current_liabilities' => ['liability', null], 'capital_&_reserves' => ['equity', null], 'cost_of_sales' => ['expense', 'cogs'],
        // Account groups, for systems that file ledgers under groups
        'bank_accounts' => [null, null, 'a bank account: open it under Banking'], 'bank_od_a/c' => [null, null, 'a bank account: open it under Banking'],
        'cash_in_hand' => [null, null, 'a cash account: open it under Banking'], 'sundry_debtors' => [null, null, 'a customer: import it as a customer'],
        'sundry_creditors' => [null, null, 'a supplier: import it as a supplier'], 'investments' => ['asset', null], 'deposits_(asset)' => ['asset', 'deposit'],
        'loans_&_advances_(asset)' => ['asset', null], 'stock_in_hand' => [null, null, 'stock: it comes from the items and their opening quantities'],
        'duties_&_taxes' => ['liability', 'tax_payable'], 'provisions' => ['liability', 'accrual'], 'loans_(liability)' => ['liability', 'loan'],
        'secured_loans' => ['liability', 'loan'], 'unsecured_loans' => ['liability', 'loan'], 'capital_account' => ['equity', 'capital'],
        'reserves_&_surplus' => ['equity', 'reserve'], 'sales_accounts' => ['income', 'sales'], 'direct_incomes' => ['income', 'other_income'],
        'indirect_incomes' => ['income', 'other_income'], 'purchase_accounts' => ['expense', 'cogs'], 'indirect_expenses' => ['expense', 'operating'],
        'suspense_a/c' => [null, null, 'a suspense account: clear it in the old books first'],
    ];

    private const NUMERIC = ['payment_terms_days', 'credit_limit', 'sale_price', 'purchase_price', 'reorder_point', 'amount', 'fx_rate', 'float_amount', 'quantity',
        'unit_cost', 'cost', 'residual_value', 'opening_depreciation', 'useful_life_months', 'useful_life_years'];

    /**
     * Step 11: what an import reads, for the web's "Match your columns" step: each field with its name, whether it is
     * required and the heading that names it, and every heading it knows (lower case, spaces as underscores) with its
     * field. Nothing about the company's data; the same permission as the import itself.
     */
    public function columns(string $kind): JsonResponse
    {
        [$permission, $columns, $required] = match ($kind) {
            'journals' => ['journals.create', self::JOURNAL_COLUMNS, ['date', 'account']],
            'opening-balances' => ['accounting.opening', self::OPENING_COLUMNS, ['code']],
            default => isset(self::KINDS[$kind]) ? [self::KINDS[$kind][1], self::COLUMNS[$kind], self::KINDS[$kind][3]] : abort(404),
        };
        $this->authorizeCompany($permission);
        $company = $this->current();

        return response()->json(['fields' => $this->columnMatching([], [], $columns, $required)['fields'], 'columns' => $columns,
            'date_format' => DateFormat::of($company), 'calendar' => (string) ($company->calendar ?? 'gregorian')]);
    }

    public function store(Request $request, string $kind): JsonResponse
    {
        abort_unless(isset(self::KINDS[$kind]), 404);
        [$controller, $permission, $action, $required] = self::KINDS[$kind];
        $this->authorizeCompany($permission);
        // 168: what only the opening balances bring in is refused once they are locked, before a row is read.
        if (isset(self::OPENING_KINDS[$kind])) {
            OpeningLock::assertOpen($this->current()->getKey(), self::OPENING_KINDS[$kind]);
        }
        $data = $request->validate(['csv' => ['required', 'string', 'max:900000'], 'check' => ['sometimes', 'boolean'],
            // Step 11: how the file writes dates (the company's Date format when not given), and whether missing customers or suppliers are added.
            'date_format' => ['nullable', Rule::in(DateFormat::FORMATS)], 'add_contacts' => ['sometimes', 'boolean']]);
        $check = (bool) ($data['check'] ?? false);
        $this->useDates($data['date_format'] ?? null);
        $addContacts = (bool) ($data['add_contacts'] ?? false);
        $contactsAdded = [];

        [$headings, $rows, $originals] = $this->parse($data['csv']);
        $columns = self::COLUMNS[$kind];
        $used = array_values(array_filter($headings, fn ($h) => isset($columns[$h])));
        $fieldsUsed = array_map(fn ($h) => $columns[$h], $used);
        if (array_diff($required, $fieldsUsed) !== []) {
            $names = array_map(fn ($f) => '"' . self::HEADINGS[$f] . '"', $required);
            throw ValidationException::withMessages(['csv' => [count($names) === 1
                ? "The first line names the columns, and one of them is {$names[0]}."
                : 'The first line names the columns: ' . implode(', ', $names) . ' at least.']]);
        }
        $contacts = in_array($kind, ['open-invoices', 'open-bills'], true) ? $this->contactsByName($kind === 'open-bills' ? 'is_vendor' : 'is_customer') : [];
        if (count($rows) === 0 || count($rows) > self::MAX_ROWS) {
            throw ValidationException::withMessages(['csv' => ['A file has 1 to ' . self::MAX_ROWS . ' rows below its headings.']]);
        }

        $errors = [];
        $added = 0;
        $skipped = [];
        $leftOut = [];   // 096: rows of another book's that belong elsewhere here
        $bankLike = [];   // chart rows that look like a bank, wallet or cash account: imported, and reported with what to do
        $bankNames = $kind === 'accounts' ? CountryPack::load($this->current()->country_code)->bankNames : [];
        // The company's own money accounts, stock items and warehouses, by name (read through the company-scoped models).
        $banks = $kind === 'bank-accounts' ? Account::query()->whereIn('subtype', BankAccountController::KINDS)->pluck('name')
            ->mapWithKeys(fn ($name) => [mb_strtolower(trim((string) $name)) => true])->all() : [];
        $items = $kind === 'stock-on-hand' ? $this->itemsByCodeAndName() : [];
        $warehouses = $kind === 'stock-on-hand' ? Warehouse::query()->where('is_active', true)->get(['id', 'name'])
            ->mapWithKeys(fn ($w) => [mb_strtolower(trim((string) $w->name)) => (string) $w->getKey()])->all() : [];
        DB::beginTransaction();   // a savepoint inside the request's own transaction
        try {
            foreach ($rows as $n => $cells) {
                $fields = [];
                foreach ($headings as $i => $h) {
                    $value = trim((string) ($cells[$i] ?? ''));
                    if (! isset($columns[$h]) || $value === '') {
                        continue;
                    }
                    $field = $columns[$h];
                    if ($field === 'payment_terms_days' && ! ctype_digit($value)) {
                        // 096: terms as other books write them: "Net 30", "30 days", "Due on receipt".
                        $value = preg_match('/(\d+)/', $value, $m) ? $m[1] : (preg_match('/receipt|immediate|cash/i', $value) ? '0' : $value);
                    }
                    if ($field === 'address.country') {
                        // A country by its code or its English name ("KE", "Kenya"); anything else is refused by the row's check.
                        $value = \App\Support\Countries::find($value) ?? $value;
                    }
                    if (in_array($field, self::NUMERIC, true)) {
                        $value = str_replace([',', ' '], '', $value);
                    }
                    data_set($fields, $field, $field === 'type' ? strtolower(str_replace([' ', '-'], '_', $value)) : $value);
                }
                if ($kind === 'items' && isset($fields['type'])) {
                    // 096: the item types other systems export (Non-inventory and Inventory, Stock and Non-stock, stock items).
                    $fields['type'] = ['non_inventory' => 'non_inventory', 'noninventory' => 'non_inventory', 'non_stock' => 'non_inventory', 'stock' => 'inventory',
                        'stock_item' => 'inventory', 'inventory_part' => 'inventory', 'inventory' => 'inventory', 'service' => 'service', 'services' => 'service',
                        'bundle' => 'bundle', 'group' => 'bundle'][$fields['type']] ?? $fields['type'];
                }
                if ($kind === 'items' && ! isset($fields['type'])) {
                    $fields['type'] = 'service';
                }
                if ($kind === 'accounts') {
                    $fields = $this->accountRow($fields);
                    if (isset($fields['left_out'])) {
                        $leftOut[] = ['row' => $n + 2, 'name' => $fields['name'] ?? $fields['code'], 'reason' => "Left out: {$fields['left_out']}."];
                        continue;
                    }
                    $there = isset($fields['code']) ? Account::query()->where('code', $fields['code'])->first(['name']) : null;
                    if ($there !== null && mb_strtolower(trim((string) $there->name)) === mb_strtolower(trim((string) ($fields['name'] ?? $there->name)))) {
                        $skipped[] = $fields['code'];   // already in the chart (the country pack's, or an earlier import)
                        continue;
                    }
                    if ($there !== null) {
                        // Another account on that code: skipping the row would leave this account out, and later imports
                        // naming the code (opening balances, journals) would post to the other one.
                        $errors[] = ['row' => $n + 2, 'name' => $fields['name'] ?? null,
                            'messages' => ["Code {$fields['code']} is {$there->name} in your chart: re-code that account first, or use another code."]];
                        continue;
                    }
                    if (isset($fields['error'])) {
                        $errors[] = ['row' => $n + 2, 'name' => $fields['name'] ?? null, 'messages' => [$fields['error']]];
                        continue;
                    }
                    if (! isset($fields['parent_id']) && ($fields['type'] ?? null) === 'asset' && ($fields['kind'] ?? '') === ''
                        && BankLikeName::looks((string) ($fields['name'] ?? ''), $bankNames)) {
                        $bankLike[] = ['row' => $n + 2, 'name' => $fields['name'], 'reason' => BankLikeName::advice((string) $fields['name'])];
                    }
                }
                if (in_array($kind, ['open-invoices', 'open-bills'], true)) {
                    $fields = $this->openDocumentRow($fields, $contacts, $kind === 'open-bills' ? 'supplier' : 'customer', $addContacts, $request, $contactsAdded);
                    if (isset($fields['error'])) {
                        $errors[] = ['row' => $n + 2, 'name' => $fields['label'], 'messages' => [$fields['error']]];
                        continue;
                    }
                }
                if ($kind === 'bank-accounts') {
                    $fields = $this->bankRow($fields);
                    if (isset($fields['error'])) {
                        $errors[] = ['row' => $n + 2, 'name' => $fields['name'] ?? null, 'messages' => [$fields['error']]];
                        continue;
                    }
                    $key = mb_strtolower(trim((string) ($fields['name'] ?? '')));
                    if ($key !== '' && isset($banks[$key])) {
                        $skipped[] = $fields['name'];   // already open (or listed above in the file)
                        continue;
                    }
                    $banks[$key] = true;
                }
                if ($kind === 'stock-on-hand') {
                    $fields = $this->stockRow($fields, $items, $warehouses, $request);
                }
                if ($kind === 'fixed-assets') {
                    $fields = $this->assetRow($fields);
                }
                if (in_array($kind, ['stock-on-hand', 'fixed-assets'], true) && isset($fields['error'])) {
                    $errors[] = ['row' => $n + 2, 'name' => $fields['label'] ?? $fields['name'] ?? null, 'messages' => [$fields['error']]];
                    if (count($errors) >= 100) {
                        break;
                    }
                    continue;
                }
                $label = $fields['label'] ?? null;
                unset($fields['label']);
                try {
                    $this->replay($controller, $action, $fields, $request);
                    $added++;
                } catch (ValidationException $e) {
                    $errors[] = ['row' => $n + 2, 'name' => $fields['name'] ?? $label, 'messages' => array_values(array_unique(array_merge(...array_values($e->errors()))))];
                    if (count($errors) >= 100) {
                        break;
                    }
                }
            }
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $keep = ! $check && $errors === [];
        $keep ? DB::commit() : DB::rollBack();

        return response()->json([
            'kind' => $kind, 'checked' => $check, 'rows' => count($rows), 'added' => $keep ? $added : 0, 'errors' => $errors, 'skipped' => $skipped,
            'left_out' => $leftOut,
            ...($kind === 'accounts' ? ['looks_like_bank' => $bankLike] : []),
            'columns' => array_values(array_unique(array_map(fn ($h) => $columns[$h], $used))),
            'ignored_columns' => array_values(array_filter($headings, fn ($h) => $h !== '' && ! isset($columns[$h]))),
            // Step 11: the customers or suppliers added (or, on a check, that would be), and the column matching.
            'contacts_added' => $contactsAdded,
            ...$this->columnMatching($headings, $originals, $columns, $required),
            'date_format' => $this->dateFormat,
        ], $keep ? 201 : 200);
    }

    /**
     * Opening balances from a trial balance saved as CSV: each line names an account by its code, with a debit and a
     * credit or one signed balance. They go through PUT opening-balances as one set (the same checks, one entry at the
     * conversion date, any difference to opening balance equity), replacing the balances entered before.
     */
    /**
     * Module 6: manual journals from a spreadsheet (saved as CSV, or an Excel file the web turns into CSV). Each entry is
     * the rows with the same date and reference, posted as a manual journal would be (balanced, on the company's own
     * accounts and never on one kept by documents; above the approval limit it waits for approval). All are posted or
     * none; a check posts nothing and lists what would be refused, by file row.
     *
     * Once the company has a conversion date, an imported journal is dated after it: the opening balances already hold
     * everything up to the end of that day, so an earlier journal would count it twice. What the old books still lacked
     * goes into the opening balances instead.
     */
    public function journals(Request $request): JsonResponse
    {
        $this->authorizeCompany('journals.create');
        $data = $request->validate(['csv' => ['required', 'string', 'max:900000'], 'check' => ['sometimes', 'boolean'],
            'date_format' => ['nullable', Rule::in(DateFormat::FORMATS)], 'add_contacts' => ['sometimes', 'boolean']]);
        $check = (bool) ($data['check'] ?? false);
        $addContacts = (bool) ($data['add_contacts'] ?? false);
        $this->useDates($data['date_format'] ?? null);
        $company = $this->current();
        $base = $company->base_currency;

        [$headings, $rows, $originals] = $this->parse($data['csv']);
        $columns = self::JOURNAL_COLUMNS;
        $fields = array_values(array_unique(array_map(fn ($h) => $columns[$h], array_values(array_filter($headings, fn ($h) => isset($columns[$h]))))));
        if (! in_array('date', $fields, true) || ! in_array('account', $fields, true) || array_intersect(['debit', 'credit'], $fields) === []) {
            throw ValidationException::withMessages(['csv' => ['The first line names the columns: "Journal date", "Account" (its code or its name), "Debit" and "Credit"; '
                . '"Journal number", "Description", "Name", "Currency", "Exchange rate", "Class", "Location", "Project", "Tax code" and "Memo" if you have them.']]);
        }
        if (count($rows) === 0 || count($rows) > self::MAX_ROWS) {
            throw ValidationException::withMessages(['csv' => ['A file has 1 to ' . self::MAX_ROWS . ' rows below its headings.']]);
        }

        $errors = [];
        $warnings = [];
        $entries = [];   // key => journal: its number, date, memo, currency and rate, lines and file rows
        $conversion = $company->conversion_date?->format('Y-m-d');
        $last = null;
        foreach ($rows as $n => $cells) {
            $row = [];
            foreach ($headings as $i => $h) {
                if (isset($columns[$h]) && ! isset($row[$columns[$h]])) {
                    $row[$columns[$h]] = trim((string) ($cells[$i] ?? ''));
                }
            }
            $at = $n + 2;
            $number = mb_substr($row['journal_number'] ?? '', 0, 40);
            $fail = function (string $message) use (&$errors, $at, $number) {
                $errors[] = ['row' => $at, 'name' => $number !== '' ? $number : null, 'messages' => [$message]];
            };
            $amount = fn (string $f) => isset($row[$f]) && $row[$f] !== '' ? str_replace([',', ' '], '', $row[$f]) : null;
            [$debit, $credit] = [$amount('debit'), $amount('credit')];
            foreach (['debit' => $debit, 'credit' => $credit] as $f => $v) {
                if ($v !== null && ! preg_match('/^\d{1,18}(\.\d{1,2})?$/', $v)) {
                    $fail("The {$f} is not an amount with up to 2 decimals.");
                    continue 2;
                }
            }
            if (bccomp($debit ?? '0', '0', 2) === 0 && bccomp($credit ?? '0', '0', 2) === 0) {
                continue;   // a line with no amount
            }
            if (bccomp($debit ?? '0', '0', 2) !== 0 && bccomp($credit ?? '0', '0', 2) !== 0) {
                $fail('A row is a debit or a credit, not both: put each on its own row.');
                continue;
            }
            $date = DateFormat::parse($row['date'] ?? '', $this->dateFormat, $this->calendar) ?? '';
            if ($date === '') {
                $fail('The date is not a date such as ' . DateFormat::write('2026-11-30', $this->dateFormat) . ' or 2026-11-30.');
                continue;
            }
            if ($conversion !== null && $date <= $conversion) {
                $fail("The date is on or before the conversion date, {$conversion}, which the opening balances already cover. Date the journal after that day.");
                continue;
            }
            // Rows with the same journal number are one journal; a file without numbers makes one journal of each date.
            $key = $number !== '' ? 'n|' . mb_strtolower($number) : 'd|' . $date;
            if (isset($entries[$key]) && $last !== $key && ! isset($entries[$key]['apart'])) {
                $entries[$key]['apart'] = true;
                $warnings[] = ['row' => $at, 'name' => $number !== '' ? $number : null, 'messages' => [
                    'The rows of ' . ($number !== '' ? "journal {$number}" : "the journal of {$date}") . ' are not together in the file: they are put together as one journal.']];
            }
            $last = $key;
            $entries[$key] ??= ['number' => $number, 'date' => $date, 'memo' => '', 'currency' => '', 'fx_rate' => '', 'lines' => [], 'rows' => []];
            if ($entries[$key]['date'] !== $date) {
                $fail("Journal {$number} has rows dated {$entries[$key]['date']} and {$date}: a journal has one date.");
                continue;
            }
            foreach (['memo', 'currency', 'fx_rate'] as $field) {
                $value = $field === 'currency' ? strtoupper($row[$field] ?? '') : ($row[$field] ?? '');
                if ($value === '') {
                    continue;
                }
                if ($entries[$key][$field] === '') {
                    $entries[$key][$field] = $value;
                } elseif ($field !== 'memo' && $entries[$key][$field] !== $value) {
                    $fail(($field === 'currency' ? 'The currency' : 'The exchange rate') . " differs from the journal's other rows ({$entries[$key][$field]}): a journal has one.");
                }
            }
            $entries[$key]['lines'][] = ['account' => $row['account'] ?? '', 'debit' => $debit, 'credit' => $credit,
                'description' => ($row['description'] ?? '') !== '' ? mb_substr($row['description'], 0, 255) : null,
                'name' => $row['name'] ?? '', 'class' => $row['class'] ?? '', 'location' => $row['location'] ?? '', 'project' => $row['project'] ?? '',
                'tax_code' => $row['tax_code'] ?? '',
                'new' => array_filter(['email' => $row['contact_email'] ?? '', 'phone' => $row['contact_phone'] ?? '', 'tax_id' => $row['contact_tax_id'] ?? ''])];
            $entries[$key]['rows'][] = $at;
        }
        if (count($entries) > self::MAX_JOURNALS) {
            throw ValidationException::withMessages(['csv' => ['A file has at most ' . self::MAX_JOURNALS . ' journals; this one has ' . count($entries) . '. Split it in two.']]);
        }
        if ($errors === [] && $entries === []) {
            $errors[] = ['row' => 2, 'name' => null, 'messages' => ['No line in the file has an amount.']];
        }

        // What the file names, read through the company (CLAUDE.md rule 4): accounts by code or name, names, tracking, tax codes.
        $accounts = $this->accountsByCodeAndName();
        $contacts = [];
        foreach (DB::table('contacts')->where(fn ($q) => $q->where('is_customer', true)->orWhere('is_vendor', true))->get(['id', 'name']) as $c) {
            $k = mb_strtolower(trim((string) $c->name));
            $contacts[$k] = array_key_exists($k, $contacts) ? null : (string) $c->id;
        }
        $dimensions = [];
        foreach (Dimension::query()->where('is_active', true)->get(['id', 'kind', 'code', 'name']) as $d) {
            foreach (array_unique([mb_strtolower((string) $d->code), mb_strtolower(trim((string) $d->name))]) as $k) {
                $dimensions[$d->kind][$k] = array_key_exists($k, $dimensions[$d->kind] ?? []) ? null : (string) $d->getKey();
            }
        }
        $rates = DB::table('tax_rates')->where(fn ($q) => $q->whereNull('company_id')->orWhere('company_id', $company->getKey()))->where('kind', '<>', 'withholding')
            ->get(['id', 'code', 'rate', 'effective_from', 'effective_to']);

        $summary = [];
        $missing = [];   // name (lower) => [name, a supplier?, the new contact's details]
        foreach ($entries as $key => $e) {
            $before = count($errors);
            $label = $e['number'] !== '' ? $e['number'] : null;
            $currency = $e['currency'] !== '' ? $e['currency'] : $base;
            if ($label !== null && ($taken = JournalReferences::taken($company->getKey(), $label)) !== null) {
                $errors[] = ['row' => $e['rows'][0], 'name' => $label, 'messages' => ["Journal no. {$label} is already in Evenbooks (the journal of "
                    . substr((string) $taken->entry_date, 0, 10) . '): it may have been imported before. Leave it out, or give this one another number.']];
            }
            $debits = '0.00';
            $credits = '0.00';
            $taxes = '0.00';
            foreach ($e['lines'] as $i => $l) {
                $at = $e['rows'][$i];
                $fail = function (string $message) use (&$errors, $at, $label) {
                    $errors[] = ['row' => $at, 'name' => $label, 'messages' => [$message]];
                };
                [$accountId, $problem] = $this->accountIn($accounts, $l['account']);
                if ($problem !== null) {
                    $fail($problem);
                }
                $entries[$key]['lines'][$i]['account_id'] = $accountId;
                if ($l['name'] !== '') {
                    $k = mb_strtolower($l['name']);
                    if (! array_key_exists($k, $contacts)) {
                        if ($addContacts) {
                            $missing[$k] ??= [$l['name'], ($accounts['keys'][$accountId] ?? null) === 'accounts_payable', $l['new']];
                        } else {
                            $fail("No customer or supplier named \"{$l['name']}\": add or import them first, or tick \"Add customers and suppliers that are not in Evenbooks yet\".");
                        }
                    } elseif ($contacts[$k] === null) {
                        $fail("Two customers or suppliers are named \"{$l['name']}\": enter this journal by hand, where you choose the one it is for.");
                    }
                }
                foreach (['class', 'location', 'project'] as $kind) {
                    if ($l[$kind] === '') {
                        continue;
                    }
                    $found = array_key_exists(mb_strtolower($l[$kind]), $dimensions[$kind] ?? []) ? $dimensions[$kind][mb_strtolower($l[$kind])] : false;
                    if ($found === false) {
                        $fail("No active {$kind} named or coded \"{$l[$kind]}\": add it under Settings, Tracking first.");
                    } elseif ($found === null) {
                        $fail("Two of your {$kind} names are \"{$l[$kind]}\": use its code.");
                    }
                    $entries[$key]['lines'][$i]["{$kind}_id"] = $found ?: null;
                }
                $rate = null;
                if ($l['tax_code'] !== '') {
                    $rate = $rates->first(fn ($r) => mb_strtolower((string) $r->code) === mb_strtolower($l['tax_code']) && (string) $r->effective_from <= $e['date']
                        && ($r->effective_to === null || (string) $r->effective_to > $e['date']));
                    if ($rate === null) {
                        $fail("No tax code \"{$l['tax_code']}\" in effect on {$e['date']}: use a code from Settings, Taxes (withholding is recorded on payments).");
                    }
                    $entries[$key]['lines'][$i]['tax_rate_id'] = $rate?->id;
                }
                $isDebit = $l['debit'] !== null && bccomp($l['debit'], '0', 2) !== 0;
                $amount = $isDebit ? $l['debit'] : $l['credit'];
                $tax = $rate === null ? '0.00' : (string) BigDecimal::of($amount)->multipliedBy((string) $rate->rate)->toScale(2, Rounding::halfUp());
                $taxes = bcadd($taxes, $tax, 2);
                if ($isDebit) {
                    $debits = bcadd($debits, bcadd($amount, $tax, 2), 2);
                } else {
                    $credits = bcadd($credits, bcadd($amount, $tax, 2), 2);
                }
            }
            // Each journal balances before anything is saved, its tax included; the difference is stated.
            $balanced = bccomp($debits, $credits, 2) === 0;
            if (! $balanced) {
                $errors[] = ['row' => $e['rows'][0], 'name' => $label, 'messages' => [($label !== null ? "Journal {$label}" : "The journal of {$e['date']}")
                    . " does not balance: debits {$debits}, credits {$credits}" . (bccomp($taxes, '0', 2) !== 0 ? ' (the tax included)' : '')
                    . ', a difference of ' . ltrim(bcsub($debits, $credits, 2), '-') . " {$currency}."]];
            }
            $summary[] = ['journal' => $label, 'date' => $e['date'], 'rows' => [$e['rows'][0], $e['rows'][count($e['rows']) - 1]], 'lines' => count($e['lines']),
                'debit' => $debits, 'credit' => $credits, 'tax' => $taxes, 'currency' => $currency, 'balanced' => $balanced, 'ok' => count($errors) === $before];
        }

        $added = 0;
        $made = [];
        $contactsAdded = [];
        if ($errors === []) {
            DB::beginTransaction();   // a savepoint: a check, or one refused journal, keeps nothing
            try {
                // The names the file uses that are not in Evenbooks yet, added through the same endpoint as by hand (and audited there).
                foreach ($missing as $k => [$name, $supplier, $extra]) {
                    $who = $supplier ? 'supplier' : 'customer';
                    try {
                        $response = $this->replay($supplier ? SupplierController::class : CustomerController::class, 'store', ['name' => $name, ...$extra], $request);
                        $contacts[$k] = (string) ($response->getData(true)['id'] ?? '');
                        $contactsAdded[] = $name;
                    } catch (ValidationException $ex) {
                        $errors[] = ['row' => 2, 'name' => $name, 'messages' => ["The new {$who} \"{$name}\" cannot be added: "
                            . implode(' ', array_unique(array_merge(...array_values($ex->errors()))))]];
                    } catch (\Symfony\Component\HttpKernel\Exception\HttpException) {
                        $errors[] = ['row' => 2, 'name' => $name, 'messages' => ["No {$who} named \"{$name}\", and your role cannot add {$who}s: ask someone who can, or add them first."]];
                    }
                }
                foreach ($errors === [] ? $entries : [] as $e) {
                    $lines = [];
                    foreach ($e['lines'] as $l) {
                        $lines[] = array_filter(['account_id' => $l['account_id'], 'debit' => $l['debit'], 'credit' => $l['credit'], 'description' => $l['description'],
                            'contact_id' => $l['name'] !== '' ? ($contacts[mb_strtolower($l['name'])] ?? null) : null, 'class_id' => $l['class_id'] ?? null,
                            'location_id' => $l['location_id'] ?? null, 'project_id' => $l['project_id'] ?? null, 'tax_rate_id' => $l['tax_rate_id'] ?? null],
                            fn ($v) => $v !== null);
                    }
                    $label = $e['number'] !== '' ? $e['number'] : null;
                    $memo = $e['memo'] !== '' ? $e['memo'] : ($label !== null ? "Imported journal {$label}" : 'Imported journal');
                    $body = ['date' => $e['date'], 'memo' => mb_substr($memo, 0, 500), 'lines' => $lines, ...($label !== null ? ['reference' => $label] : []),
                        ...($e['currency'] !== '' ? ['currency' => $e['currency']] : []), ...($e['fx_rate'] !== '' ? ['fx_rate' => $e['fx_rate']] : [])];
                    try {
                        $result = $this->replay(JournalController::class, 'store', $body, $request)->getData(true);
                        $made[] = ['reference' => $label ?? (string) ($result['reference'] ?? ''), 'date' => $e['date'], 'status' => $result['status'] ?? null,
                            'number' => $result['number'] ?? null, 'display_number' => $result['display_number'] ?? null];
                        $added++;
                    } catch (ValidationException $ex) {
                        foreach ($ex->errors() as $field => $messages) {
                            $line = preg_match('/^lines\.(\d+)\./', $field, $m) ? (int) $m[1] : null;
                            // 140: a line on accounts receivable or payable is on one customer's or supplier's account.
                            if (preg_match('/^lines\.\d+\.contact_id$/', $field) && str_starts_with((string) ($messages[0] ?? ''), 'Choose the ')) {
                                $messages = ['A line on accounts receivable or payable goes on one customer\'s or supplier\'s account: fill in the Name column on this row.'];
                            }
                            $errors[] = ['row' => $line !== null ? ($e['rows'][$line] ?? $e['rows'][0]) : $e['rows'][0], 'name' => $label, 'messages' => array_values($messages)];
                        }
                    }
                }
            } catch (\Throwable $ex) {
                DB::rollBack();
                throw $ex;
            }
            $check || $errors !== [] ? DB::rollBack() : DB::commit();
        }
        $keep = ! $check && $errors === [];
        $failedRows = array_column($errors, 'row');
        foreach ($summary as $i => $s) {
            $summary[$i]['ok'] = $s['ok'] && array_filter($failedRows, fn ($r) => $r >= $s['rows'][0] && $r <= $s['rows'][1]) === [];
        }

        return response()->json([
            'kind' => 'journals', 'checked' => $check, 'rows' => count($rows), 'entries' => count($entries), 'added' => $keep ? $added : 0,
            'journals' => $keep ? $made : [], 'errors' => $errors, 'warnings' => $warnings, 'skipped' => [], 'summary' => $summary, 'columns' => $fields,
            'ignored_columns' => array_values(array_filter($headings, fn ($h) => $h !== '' && ! isset($columns[$h]))),
            'contacts_added' => $errors === [] ? $contactsAdded : [],
            ...$this->columnMatching($headings, $originals, $columns, ['date', 'account']),
            'date_format' => $this->dateFormat,
        ], $keep ? 201 : 200);
    }

    /**
     * The company's accounts, by code and by name (lower case; null when two share a name), and each one's system key.
     *
     * @return array{codes: array<string, string>, names: array<string, ?string>, keys: array<string, ?string>}
     */
    private function accountsByCodeAndName(): array
    {
        $out = ['codes' => [], 'names' => [], 'keys' => []];
        foreach (Account::query()->get(['id', 'code', 'name', 'system_key']) as $a) {
            $id = (string) $a->getKey();
            $out['codes'][mb_strtolower((string) $a->code)] = $id;
            $name = mb_strtolower(trim((string) $a->name));
            $out['names'][$name] = array_key_exists($name, $out['names']) ? null : $id;
            $out['keys'][$id] = $a->system_key;
        }

        return $out;
    }

    /**
     * An account as a file names it: its code, its name, or both ("1100 Bank account"), and what is wrong when none fits.
     *
     * @param array{codes: array<string, string>, names: array<string, ?string>} $accounts
     * @return array{0: ?string, 1: ?string}
     */
    private function accountIn(array $accounts, string $value): array
    {
        $v = mb_strtolower(trim($value));
        if ($v === '') {
            return [null, 'Name the account: its code or its name.'];
        }
        if (isset($accounts['codes'][$v])) {
            return [$accounts['codes'][$v], null];
        }
        if (array_key_exists($v, $accounts['names'])) {
            return $accounts['names'][$v] === null ? [null, "Two accounts are named \"{$value}\": use the account's code."] : [$accounts['names'][$v], null];
        }
        // "1100 Bank account" or "1100 - Bank account": the code before the name.
        if (preg_match('/^(\S+)\s*[-:]?\s+(.+)$/u', $v, $m) && isset($accounts['codes'][$m[1]])) {
            return [$accounts['codes'][$m[1]], null];
        }

        return [null, "No account with the code or name \"{$value}\" in the chart: add it first, or use one that is there."];
    }

    public function openingBalances(Request $request): JsonResponse
    {
        $this->authorizeCompany('accounting.opening');
        OpeningLock::assertOpen($this->current()->getKey(), 'Correct a balance with a journal dated after :date.');
        $data = $request->validate(['csv' => ['required', 'string', 'max:900000'], 'check' => ['sometimes', 'boolean']]);
        $check = (bool) ($data['check'] ?? false);

        [$headings, $rows] = $this->parse($data['csv']);
        $columns = self::OPENING_COLUMNS;
        $used = array_values(array_filter($headings, fn ($h) => isset($columns[$h])));
        $fields = array_map(fn ($h) => $columns[$h], $used);
        if (! in_array('code', $fields, true) || (! in_array('balance', $fields, true) && array_intersect(['debit', 'credit'], $fields) === [])) {
            throw ValidationException::withMessages(['csv' => ['The first line names the columns: "Code" and "Debit" and "Credit", or "Code" and "Balance".']]);
        }
        if (count($rows) === 0 || count($rows) > self::MAX_ROWS) {
            throw ValidationException::withMessages(['csv' => ['A file has 1 to ' . self::MAX_ROWS . ' rows below its headings.']]);
        }

        $errors = [];
        $lines = [];
        $rowOf = [];   // line index => file row
        foreach ($rows as $n => $cells) {
            $row = [];
            foreach ($headings as $i => $h) {
                if (isset($columns[$h])) {
                    $row[$columns[$h]] = trim((string) ($cells[$i] ?? ''));
                }
            }
            $amount = fn (string $f) => isset($row[$f]) && $row[$f] !== '' ? str_replace([',', ' '], '', $row[$f]) : null;
            [$debit, $credit, $balance] = [$amount('debit'), $amount('credit'), $amount('balance')];
            foreach (['debit' => $debit, 'credit' => $credit, 'balance' => $balance] as $f => $v) {
                if ($v !== null && ! preg_match('/^-?\d{1,18}(\.\d{1,2})?$/', $v)) {
                    $errors[] = ['row' => $n + 2, 'name' => $row['code'] ?? null, 'messages' => ["The {$f} is not an amount with up to 2 decimals."]];
                    continue 2;
                }
            }
            if ($balance !== null) {
                [$debit, $credit] = str_starts_with($balance, '-') ? [null, ltrim($balance, '-')] : [$balance, null];
            }
            if (bccomp($debit ?? '0', '0', 2) === 0 && bccomp($credit ?? '0', '0', 2) === 0) {
                continue;   // an account with no balance
            }
            $account = ($row['code'] ?? '') === '' ? null : Account::query()->where('code', $row['code'])->first(['id']);
            if ($account === null) {
                $errors[] = ['row' => $n + 2, 'name' => $row['code'] ?? null, 'messages' => ['No account with this code in the chart.']];
                continue;
            }
            $rowOf[count($lines)] = $n + 2;
            $lines[] = ['account_id' => $account->getKey(), 'debit' => $debit, 'credit' => $credit];
        }

        $added = 0;
        if ($errors === [] && $lines === []) {
            $errors[] = ['row' => 2, 'name' => null, 'messages' => ['No account in the file has a balance.']];
        }
        if ($errors === []) {
            DB::beginTransaction();   // a savepoint: a check keeps nothing
            try {
                $sub = Request::create('/', 'PUT', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], json_encode(['lines' => $lines], JSON_THROW_ON_ERROR));
                $sub->setUserResolver(fn () => $request->user());
                app()->call([app(OpeningBalanceController::class), 'update'], ['request' => $sub]);
                $added = count($lines);
            } catch (ValidationException $e) {
                foreach ($e->errors() as $key => $messages) {
                    $line = preg_match('/^lines\.(\d+)\./', $key, $m) ? (int) $m[1] : null;
                    $errors[] = ['row' => $line !== null ? ($rowOf[$line] ?? 2) : 2, 'name' => null, 'messages' => array_values($messages)];
                }
            } catch (\Throwable $e) {
                DB::rollBack();
                throw $e;
            }
            $check || $errors !== [] ? DB::rollBack() : DB::commit();
        }
        $keep = ! $check && $errors === [];

        return response()->json([
            'kind' => 'opening-balances', 'checked' => $check, 'rows' => count($rows), 'added' => $keep ? $added : 0, 'errors' => $errors, 'skipped' => [],
            'columns' => array_values(array_unique($fields)),
            'ignored_columns' => array_values(array_filter($headings, fn ($h) => $h !== '' && ! isset($columns[$h]))),
        ], $keep ? 201 : 200);
    }

    /**
     * An account row as POST accounts takes it: the type from the words a spreadsheet uses, the kind as a key, and the
     * parent's code turned into its id (the company's own account; listed above in the file, or already in the chart).
     *
     * @param array<string, string> $fields
     * @return array<string, string>
     */
    private function accountRow(array $fields): array
    {
        $key = fn (string $v) => strtolower(trim(preg_replace('/[\s-]+/', '_', $v) ?? ''));
        if (isset($fields['type'])) {
            $t = $key($fields['type']);
            if (! isset(self::TYPES[$t]) && isset(self::FOREIGN_TYPES[$t])) {
                [$type, $kind] = self::FOREIGN_TYPES[$t];
                if ($type === null) {
                    return ['left_out' => self::FOREIGN_TYPES[$t][2], 'name' => $fields['name'] ?? null, 'code' => $fields['code'] ?? null];
                }
                $fields['type'] = $type;
                if ($kind !== null && ! isset($fields['kind'])) {
                    $fields['kind'] = $kind;
                }
            } else {
                $fields['type'] = self::TYPES[$t] ?? $t;
            }
        }
        if (isset($fields['kind'])) {
            $fields['kind'] = $key($fields['kind']);
        }
        if (isset($fields['parent'])) {
            $parent = Account::query()->where('code', $fields['parent'])->value('id');
            if ($parent === null) {
                $fields['error'] = "Parent {$fields['parent']} is not in the chart: list a parent above its accounts.";
            } else {
                $fields['parent_id'] = (string) $parent;
            }
            unset($fields['parent']);
        }

        return $fields;
    }

    /**
     * The company's customers or suppliers by name, lower case (read through row-level security). A name two of them
     * share maps to null: such a row is entered on the opening balances page instead.
     *
     * @return array<string, ?string>
     */
    private function contactsByName(string $flag): array
    {
        $map = [];
        foreach (DB::table('contacts')->where($flag, true)->get(['id', 'name']) as $c) {
            $key = mb_strtolower(trim((string) $c->name));
            $map[$key] = array_key_exists($key, $map) ? null : (string) $c->id;
        }

        return $map === [] ? ['' => null] : $map;
    }

    /**
     * An open invoice or bill row as POST opening-balances/invoices or bills takes it: the customer or supplier by
     * name (added first when asked, step 11), dates as Y-m-d or the file's date format, the base currency when none is given.
     *
     * @param array<string, string> $fields
     * @param array<string, ?string> $contacts
     * @return array<string, mixed>
     */
    private function openDocumentRow(array $fields, array &$contacts, string $who, bool $add, Request $request, array &$added): array
    {
        $name = trim((string) ($fields['contact'] ?? ''));
        $fields['label'] = trim($name . ' ' . ($fields['number'] ?? $fields['reference'] ?? ''));
        $key = mb_strtolower($name);
        $extra = [];
        foreach (self::NEW_CONTACT as $column => $field) {
            if (isset($fields[$column])) {
                $extra[$field] = $fields[$column];
            }
            unset($fields[$column]);
        }
        if ($name !== '' && ! array_key_exists($key, $contacts) && $add) {
            // Step 11: added through the same endpoint as by hand (its checks and its audit record), with what the row says about them.
            $base = $this->current()->base_currency;
            $currency = strtoupper(trim((string) ($fields['currency'] ?? '')));
            $body = ['name' => $name, ...$extra, ...($currency !== '' && $currency !== $base ? ['currency' => $currency] : [])];
            try {
                $made = $this->replay($who === 'supplier' ? SupplierController::class : CustomerController::class, 'store', $body, $request);
            } catch (ValidationException $e) {
                return [...$fields, 'error' => "The new {$who} \"{$name}\" cannot be added: " . implode(' ', array_unique(array_merge(...array_values($e->errors()))))];
            } catch (\Symfony\Component\HttpKernel\Exception\HttpException $e) {
                return [...$fields, 'error' => "No {$who} named \"{$name}\", and your role cannot add {$who}s: ask someone who can, or add them first."];
            }
            $contacts[$key] = (string) ($made->getData(true)['id'] ?? '');
            unset($contacts['']);
            $added[] = $name;
        }
        if ($name === '' || ! array_key_exists($key, $contacts)) {
            return [...$fields, 'error' => "No {$who} named \"{$name}\": add or import the {$who}s first, or tick \"Add {$who}s that are not in Evenbooks yet\"."];
        }
        if ($contacts[$key] === null) {
            return [...$fields, 'error' => "Two {$who}s are named \"{$name}\": enter this one on the opening balances page."];
        }
        $fields['contact_id'] = $contacts[$key];
        foreach (['issue_date', 'due_date'] as $date) {
            if (isset($fields[$date])) {
                $fields[$date] = $this->ymd((string) $fields[$date]);   // step 11: ISO, else the file's date format
            }
        }
        $fields['currency'] = strtoupper($fields['currency'] ?? $this->current()->base_currency);
        unset($fields['contact']);

        return $fields;
    }

    /** A row through the same endpoint as adding it by hand, as the person importing. */
    private function replay(string $controller, string $action, array $fields, Request $request): JsonResponse
    {
        $sub = Request::create('/', 'POST', [], [], [], ['CONTENT_TYPE' => 'application/json', 'HTTP_ACCEPT' => 'application/json'], json_encode($fields, JSON_THROW_ON_ERROR));
        $sub->setUserResolver(fn () => $request->user());

        return app()->call([app($controller), $action], ['request' => $sub]);
    }

    /**
     * A date as 2026-06-30, or as the file writes dates (the company's Date format unless the person chose another,
     * step 11). One that cannot be read is passed on as it is, for the endpoint to refuse in its own words.
     */
    private function ymd(string $date): string
    {
        return DateFormat::parse($date, $this->dateFormat, $this->calendar) ?? trim($date);
    }

    /** Step 11: the date format of this file: the one chosen, else the company's; and the company's calendar. */
    private function useDates(?string $given): void
    {
        $company = $this->current();
        $this->dateFormat = $given ?? DateFormat::of($company);
        $this->calendar = (string) ($company->calendar ?? 'gregorian');
    }

    /**
     * Step 11: what the web's "Match your columns" step needs: each heading of the file as written, with the field it
     * is read as (null: not read), and every field this kind takes, with its name, whether it is required, and the
     * heading that names it (the web writes that heading over the file's when the person matches a column).
     *
     * @param list<string> $headings
     * @param list<string> $originals
     * @param array<string, string> $columns
     * @param list<string> $required
     * @return array{headings: list<array{heading: string, field: ?string}>, fields: list<array{field: string, label: string, required: bool, heading: string}>}
     */
    private function columnMatching(array $headings, array $originals, array $columns, array $required): array
    {
        $fields = [];
        foreach ($columns as $heading => $field) {
            if (! isset($fields[$field]) || $heading === $field) {
                $fields[$field] = ['field' => $field, 'label' => self::HEADINGS[$field] ?? self::FIELD_LABELS[$field] ?? ucfirst(str_replace('_', ' ', $field)),
                    'required' => in_array($field, $required, true), 'heading' => $heading];
            }
        }

        return [
            'headings' => array_map(fn (int $i) => ['heading' => $originals[$i] ?? $headings[$i], 'field' => $columns[$headings[$i]] ?? null], array_keys($headings)),
            'fields' => array_values($fields),
        ];
    }

    /**
     * A bank, cash or wallet account row as POST bank-accounts takes it: the kind from the words a spreadsheet uses.
     *
     * @param array<string, mixed> $fields
     * @return array<string, mixed>
     */
    private function bankRow(array $fields): array
    {
        if (isset($fields['kind'])) {
            $k = strtolower(trim(preg_replace('/[\s-]+/', '_', (string) $fields['kind']) ?? ''));
            $fields['kind'] = ['bank' => 'bank', 'bank_account' => 'bank', 'current' => 'bank', 'current_account' => 'bank', 'savings' => 'bank',
                'savings_account' => 'bank', 'cash' => 'cash', 'petty_cash' => 'cash', 'cash_box' => 'cash', 'cash_on_hand' => 'cash', 'cash_in_hand' => 'cash',
                'mobile_money' => 'mobile_money', 'mobile' => 'mobile_money', 'wallet' => 'mobile_money', 'mobile_wallet' => 'mobile_money'][$k] ?? $k;
        }
        if (isset($fields['currency'])) {
            $fields['currency'] = strtoupper((string) $fields['currency']);
        }
        if (isset($fields['parent'])) {
            // Its main account by code or name: one of the company's bank, wallet and cash accounts (company-scoped model).
            $named = trim((string) $fields['parent']);
            $parent = Account::query()->whereIn('subtype', BankAccountController::KINDS)->where('code', $named)->first()
                ?? Account::query()->whereIn('subtype', BankAccountController::KINDS)->get(['id', 'name'])
                    ->first(fn (Account $a) => mb_strtolower(trim((string) $a->name)) === mb_strtolower($named));
            unset($fields['parent']);
            if ($parent === null) {
                return [...$fields, 'error' => "Sub-account of \"{$named}\": no bank, wallet or cash account has that code or name. List it above its sub-accounts, or open it under Banking first."];
            }
            $fields['parent_id'] = (string) $parent->getKey();
        }

        return $fields;
    }

    /**
     * The company's active items by code (SKU) and by name, lower case; a name two items share maps to null.
     *
     * @return array{code: array<string, Item>, name: array<string, ?Item>}
     */
    private function itemsByCodeAndName(): array
    {
        $map = ['code' => [], 'name' => []];
        foreach (Item::query()->where('is_active', true)->get() as $item) {
            if ($item->sku !== null && $item->sku !== '') {
                $map['code'][mb_strtolower(trim((string) $item->sku))] = $item;
            }
            $key = mb_strtolower(trim((string) $item->name));
            $map['name'][$key] = array_key_exists($key, $map['name']) ? null : $item;
        }

        return $map;
    }

    /**
     * A stock on hand row as POST stock/adjustments takes opening stock: the item by its code or name, the warehouse by
     * its name (added when the company has none of that name; the only one when the column is empty), the date the
     * conversion date when empty.
     *
     * @param array<string, mixed> $fields
     * @param array{code: array<string, Item>, name: array<string, ?Item>} $items
     * @param array<string, string> $warehouses lower-case name => id, added to as warehouses are added
     * @return array<string, mixed>
     */
    private function stockRow(array $fields, array $items, array &$warehouses, Request $request): array
    {
        $name = trim((string) ($fields['item'] ?? ''));
        $key = mb_strtolower($name);
        $item = $items['code'][$key] ?? $items['name'][$key] ?? null;
        $fields['label'] = $name;
        if ($item === null) {
            return [...$fields, 'error' => array_key_exists($key, $items['name'])
                ? "Two products are named \"{$name}\": name it by its code."
                : "No product with the code or name \"{$name}\": import the products first."];
        }
        if (! $item->isStock()) {
            return [...$fields, 'error' => "{$item->name} is not a stock item: only inventory items have stock on hand."];
        }

        $place = trim((string) ($fields['warehouse'] ?? ''));
        if ($place === '' && count($warehouses) > 1) {
            return [...$fields, 'error' => 'Name the warehouse: the company keeps stock in more than one.'];
        }
        $place = $place === '' ? (array_key_first($warehouses) ?? 'Main warehouse') : $place;
        $warehouseId = $warehouses[mb_strtolower($place)] ?? null;
        if ($warehouseId === null) {
            try {
                $warehouseId = (string) $this->replay(WarehouseController::class, 'store', ['name' => $place], $request)->getData(true)['id'];
            } catch (ValidationException $e) {
                return [...$fields, 'error' => 'The warehouse ' . $place . ': ' . implode(' ', array_merge(...array_values($e->errors())))];
            }
            $warehouses[mb_strtolower($place)] = $warehouseId;
        }

        $date = isset($fields['date']) ? $this->ymd((string) $fields['date']) : $this->current()->conversion_date?->format('Y-m-d');
        if ($date === null) {
            return [...$fields, 'error' => 'Set the conversion date under Settings, Accounting first, or give each row its date: opening stock is as at that date.'];
        }
        if (isset($fields['expires_on'])) {
            $fields['expires_on'] = $this->ymd((string) $fields['expires_on']);
        }
        unset($fields['item'], $fields['warehouse']);

        return [...$fields, 'item_id' => (string) $item->getKey(), 'warehouse_id' => $warehouseId, 'date' => $date, 'opening' => true,
            'reason' => 'Opening stock (import)'];
    }

    /**
     * A fixed asset row as POST fixed-assets takes it: the method from the words a register uses (straight line when
     * empty), a life in years as months, a rate as 25% or 0.25, accounts by their codes (the standard fixed asset,
     * accumulated depreciation and depreciation expense accounts when empty).
     *
     * @param array<string, mixed> $fields
     * @return array<string, mixed>
     */
    private function assetRow(array $fields): array
    {
        $fields['label'] = trim(($fields['code'] ?? '') . ' ' . ($fields['name'] ?? ''));
        $method = strtolower(trim(preg_replace('/[\s-]+/', '_', (string) ($fields['method'] ?? 'straight_line')) ?? ''));
        $fields['method'] = ['straight_line' => 'straight_line', 'straight' => 'straight_line', 'sl' => 'straight_line', 'reducing_balance' => 'reducing_balance',
            'declining_balance' => 'reducing_balance', 'diminishing_balance' => 'reducing_balance', 'written_down_value' => 'reducing_balance',
            'wdv' => 'reducing_balance', 'rb' => 'reducing_balance', 'db' => 'reducing_balance'][$method] ?? $method;
        if (isset($fields['useful_life_years'])) {
            if (! isset($fields['useful_life_months']) && is_numeric($fields['useful_life_years'])) {
                $fields['useful_life_months'] = (string) (int) round((float) $fields['useful_life_years'] * 12);
            }
            unset($fields['useful_life_years']);
        }
        if (isset($fields['annual_rate'])) {
            $rate = str_replace([' ', ','], '', (string) $fields['annual_rate']);
            $percent = str_ends_with($rate, '%');
            $rate = rtrim($rate, '%');
            if (is_numeric($rate) && ($percent || (float) $rate >= 1)) {
                $rate = bcdiv($rate, '100', 6);
            }
            $fields['annual_rate'] = $rate;
        }
        foreach (['acquired_on', 'depreciation_starts_on'] as $date) {
            if (isset($fields[$date])) {
                $fields[$date] = $this->ymd((string) $fields[$date]);
            }
        }
        // Bought before the books began here: the old books' depreciation is the depreciation to date, so the
        // monthly run starts after the conversion date (never charging those months twice).
        $conversion = $this->current()->conversion_date?->format('Y-m-d');
        if (! isset($fields['depreciation_starts_on']) && $conversion !== null && preg_match('/^\d{4}-\d{2}-\d{2}$/', (string) ($fields['acquired_on'] ?? ''))
            && $fields['acquired_on'] <= $conversion) {
            $fields['depreciation_starts_on'] = (new \DateTimeImmutable($conversion))->modify('first day of next month')->format('Y-m-d');
        }
        // Accounts by code, the company's own (CLAUDE.md rule 4); the asset endpoint checks each is of the right kind.
        // When empty: the first fixed asset account, the first contra asset coded after it (its accumulated
        // depreciation, not an allowance for doubtful debts), the depreciation expense.
        $assetCode = '';
        $standard = [
            // 137: in the company's currency, as the asset register asks.
            'asset_account' => fn () => Account::query()->where(['is_active' => true, 'subtype' => 'fixed_asset'])->whereNull('currency')->orderBy('code')->first(['id', 'code']),
            'depreciation_account' => fn (string $after) => Account::query()->where(['is_active' => true, 'subtype' => 'contra_asset'])->whereNull('currency')->orderBy('code')->get(['id', 'code'])
                ->first(fn ($a) => strcmp(str_pad((string) $a->code, 12, '0', STR_PAD_LEFT), str_pad($after, 12, '0', STR_PAD_LEFT)) > 0),
            'expense_account' => fn () => Account::query()->where(['is_active' => true, 'type' => 'expense', 'subtype' => 'depreciation'])->orderBy('code')->first(['id', 'code']),
        ];
        foreach ($standard as $field => $find) {
            $code = trim((string) ($fields[$field] ?? ''));
            unset($fields[$field]);
            $account = $code === '' ? $find($assetCode) : Account::query()->where('code', $code)->first(['id', 'code']);
            if ($field === 'asset_account') {
                $assetCode = (string) ($account?->code ?? '');
            }
            $id = $account?->getKey();
            if ($id === null) {
                return [...$fields, 'error' => $code === ''
                    ? 'Give the ' . str_replace('_', ' ', $field) . "'s code: the chart has no standard one."
                    : "Account {$code} is not in the chart."];
            }
            $fields["{$field}_id"] = (string) $id;
        }

        return $fields;
    }

    private function current(): \App\Domain\Tenancy\Models\Company
    {
        return app(\App\Domain\Tenancy\Support\CurrentCompany::class)->get();
    }

    /** @return array{0: list<string>, 1: list<list<string>>, 2: list<string>} headings (lower case, spaces as underscores), the rows below, and the headings as written */
    private function parse(string $csv): array
    {
        $csv = preg_replace('/^\x{FEFF}/u', '', $csv) ?? $csv;   // a spreadsheet's byte order mark
        $stream = fopen('php://temp', 'r+');
        fwrite($stream, $csv);
        rewind($stream);
        $first = fgets($stream) ?: '';
        $delimiter = substr_count($first, ';') > substr_count($first, ',') ? ';' : ',';
        rewind($stream);
        $headings = null;
        $originals = [];
        $rows = [];
        while (($cells = fgetcsv($stream, 0, $delimiter, '"', '')) !== false) {
            if ($cells === [null] || array_filter($cells, fn ($c) => trim((string) $c) !== '') === []) {
                continue;   // a blank line
            }
            if ($headings === null) {
                $originals = array_map(fn ($h) => trim((string) $h), $cells);
                $headings = array_map(fn ($h) => trim(preg_replace('/[\s-]+/', '_', strtolower(trim((string) $h))) ?? '', '_'), $cells);
                continue;
            }
            $rows[] = array_map(fn ($c) => (string) $c, $cells);
            if (count($rows) > self::MAX_ROWS) {
                break;
            }
        }
        fclose($stream);

        return [$headings ?? [], $rows, $originals];
    }
}
