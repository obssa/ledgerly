<?php

declare(strict_types=1);

namespace App\Domain\Identity;

use App\Domain\Receivables\UnallocatedMoney;
use App\Models\User;
use App\Support\FiscalCalendar;
use DateTimeImmutable;
use Illuminate\Contracts\Http\Kernel as HttpKernel;
use Illuminate\Database\ConnectionInterface;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use RuntimeException;

/**
 * Sets up the demo company and one shared account per role (`php artisan ledgerly:demo-setup`, run by the deploy
 * as the owner role when DEMO_LOGINS=true). Safe to run on every deploy: it adds only what is missing.
 *
 * Only the accounts and the demo list are written with the owner role. Everything in the company (settings,
 * customers, invoices, payments) goes through the API as the demo owner, so every rule a real user meets applies.
 *
 * A demo account is always a new user with a random password nobody knows. It never takes over an existing
 * account with the same email, so registering a demo address first cannot make someone a demo account holder.
 */
final class DemoSetup
{
    /** Who signs in for each role: shown in the user menu. */
    private const NAMES = [
        'owner' => 'Selam Tesfaye', 'admin' => 'Bereket Assefa', 'accountant' => 'Dawit Bekele', 'bookkeeper' => 'Meron Alemu',
        'sales' => 'Yonas Girma', 'purchasing' => 'Liya Mekonnen', 'approver' => 'Hirut Kebede', 'viewer' => 'Abel Haile',
    ];

    private string $token = '';

    private string $company = '';

    /** Who the sample books are written as: the owner who pressed Fill (a test company), else the demo's owner. */
    private ?string $actingUser = null;

    public function __construct(private readonly HttpKernel $kernel)
    {
    }

    /** @param callable(string): void $say */
    public function run(callable $say): void
    {
        $owner = DB::connection('owner');
        $roles = array_keys((array) config('demo.roles'));
        if (! in_array('owner', $roles, true)) {
            throw new RuntimeException('config/demo.php must offer the owner role: it creates the demo company.');
        }

        $company = $owner->table('demo_accounts')->value('company_id');
        if ($company === null) {
            $company = $this->createCompany($owner);
            $say("Created the demo company {$company}.");
        }

        // A demo company started fresh (101) stays empty until its owner fills it ("Fill with demo data").
        if (! $owner->table('demo_fresh_starts')->where('company_id', $company)->exists()) {
            $this->addSamples($owner, $company, $say);
        }
        $this->putAwayGettingStarted($owner, $company, $say);

        foreach ($roles as $role) {
            if ($owner->table('demo_accounts')->where('role', $role)->exists()) {
                continue;
            }
            $user = $this->newUser($owner, $role);
            $owner->table('memberships')->insert(['company_id' => $company, 'user_id' => $user, 'role' => $role, 'status' => 'active']);
            $owner->table('demo_accounts')->insert(['user_id' => $user, 'company_id' => $company, 'role' => $role]);
            $say("Added the demo {$role}.");
        }
        $say('Demo sign-in is ready: ' . implode(', ', $roles) . '.');
    }

    /**
     * The demo company is a business long under way, so its owner has put the Getting started list of the Overview
     * away (Settings, Company brings it back). Chosen once: a visitor's own choice is left as it is.
     */
    private function putAwayGettingStarted(ConnectionInterface $owner, string $company, callable $say): void
    {
        $settings = (array) json_decode((string) $owner->table('companies')->where('id', $company)->value('settings'), true);
        if (array_key_exists('getting_started', (array) ($settings['assistant'] ?? []))) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $this->call('PUT', 'company', ['version' => $this->call('GET', 'company')['version'], 'assistant' => ['getting_started' => false]]);
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Put the demo company\'s Getting started list away.');
    }

    /** Every part of the sample books a demo company is missing. */
    private function addSamples(ConnectionInterface $db, string $company, callable $say): void
    {
        $this->addPurchases($db, $company, $say);
        $this->addPaymentsMade($db, $company, $say);
        $this->addExpenses($db, $company, $say);
        $this->addSupplierCredit($db, $company, $say);
        $this->addInventory($db, $company, $say);
        $this->addStatement($db, $company, $say);
        $this->addPlans($db, $company, $say);
        $this->addOperations($db, $company, $say);
        $this->addControls($db, $company, $say);
    }

    /**
     * "Fill with sample data" (FillDemoData): the whole sample into an empty demo or test company, as the owner who asked, from inside a
     * tenant transaction on the application's own connection (no owner role at run time).
     */
    public function fill(string $company, string $ownerUserId): void
    {
        $user = User::query()->findOrFail($ownerUserId);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;
        try {
            $today = new DateTimeImmutable('today');
            $row = DB::table('companies')->where('id', $company)->first(['calendar', 'fiscal_year_start_month']);
            $this->books($today, (new FiscalCalendar((string) $row->calendar, (int) $row->fiscal_year_start_month))->yearContaining($today)['start']);
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $this->actingUser = $ownerUserId;
        try {
            $this->addSamples(DB::connection(), $company, fn (string $m) => null);
        } finally {
            $this->actingUser = null;
        }
    }

    private function sampleUser(ConnectionInterface $owner): User
    {
        return User::query()->findOrFail($this->actingUser ?? $owner->table('demo_accounts')->where('role', 'owner')->value('user_id'));
    }

    private function newUser(ConnectionInterface $owner, string $role): string
    {
        $id = (string) Str::uuid();
        $owner->table('users')->insert([
            'id' => $id,
            'name' => self::NAMES[$role] ?? ucfirst($role),
            'email' => "{$role}@demo.ledgerly.invalid", // .invalid never delivers (RFC 2606)
            'password' => Hash::make(Str::random(64)),
            'email_verified_at' => now(),
        ]);

        return $id;
    }

    /** The owner, the company and its sample books. */
    private function createCompany(ConnectionInterface $owner): string
    {
        $userId = $this->newUser($owner, 'owner');
        $user = User::query()->findOrFail($userId);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;

        try {
            $today = new DateTimeImmutable('today');
            $fiscalStart = (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start'];
            $this->company = $this->call('POST', 'companies', [
                'legal_name' => config('demo.company'), 'trading_name' => 'Abyssinia Coffee', 'legal_form' => 'private_limited',
                'country_code' => 'ET', 'base_currency' => 'ETB', 'calendar' => 'gregorian', 'fiscal_year_start_month' => 7,
                'conversion_date' => $fiscalStart->format('Y-m-d'), 'vat_registered' => true, 'vat_number' => '0045678912', 'tin' => '0045678912',
                'address_line1' => 'Bole Road, Woreda 03', 'city' => 'Addis Ababa', 'phone' => '+251 11 661 0000',
            ], company: false)['id'];

            // On the list before the books go in: the list is what lets a shared owner work without an authenticator.
            $owner->table('demo_accounts')->insert(['user_id' => $userId, 'company_id' => $this->company, 'role' => 'owner']);
            try {
                $this->books($today, $fiscalStart);
            } catch (\Throwable $e) {
                // Half-filled books are not offered: the next run starts a new demo company.
                $owner->table('demo_accounts')->where('user_id', $userId)->delete();
                throw $e;
            }
        } finally {
            $user->tokens()->delete();
        }

        return $this->company;
    }

    /** A date inside the sample window (the last 85 days, within the current fiscal year): 0 is its start, 1 today. */
    private function dayIn(DateTimeImmutable $today, DateTimeImmutable $fiscalStart): \Closure
    {
        $from = max($fiscalStart, $today->modify('-85 days'));
        $span = (int) $from->diff($today)->days;

        return fn (float $f): string => $from->modify('+' . (int) floor($f * $span) . ' days')->format('Y-m-d');
    }

    /**
     * Module 3 sample: suppliers and bills. Added to a demo company that has no supplier yet, so a demo set up before
     * suppliers existed gets them on the next deploy.
     */
    private function addPurchases(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('contacts')->where(['company_id' => $company, 'is_vendor' => true])->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $day = $this->dayIn($today, (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start']);
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];
            $vat = collect($this->call('GET', 'tax-rates')['data'])->firstWhere('code', 'VAT15')['id'];

            $supplier = fn (array $s): string => $this->call('POST', 'suppliers', $s)['id'];
            $telecom = $supplier(['name' => 'Ethio Telecom', 'tax_id' => '0000030603', 'payment_terms_days' => 15, 'default_expense_account_id' => $account('6300'),
                'payout' => ['bank_name' => 'Commercial Bank of Ethiopia', 'account_name' => 'Ethio Telecom', 'account_number' => '1000004567891']]);
            $farmers = $supplier(['name' => 'Yirgacheffe Coffee Farmers Cooperative Union', 'tax_id' => '0011223344', 'payment_terms_days' => 30,
                'default_expense_account_id' => $account('5000'), 'payout' => ['bank_name' => 'Cooperative Bank of Oromia', 'account_number' => '1023400098765'],
                'withholding_exempt' => true, 'withholding_exempt_reason' => 'Cooperative exemption certificate WHT-EX-2026-031']);
            $packaging = $supplier(['name' => 'Addis Packaging PLC', 'payment_terms_days' => 30, 'default_expense_account_id' => $account('6800'),
                'payout' => ['mobile_money_provider' => 'telebirr', 'mobile_money_number' => '+251 911 234 567']]);

            $bill = function (string $contact, float $f, int $terms, string $ref, array $lines, bool $post = true, bool $submit = false) use ($day): void {
                $issued = $day($f);
                $id = $this->call('POST', 'bills', ['contact_id' => $contact, 'issue_date' => $issued, 'reference' => $ref, 'currency' => 'ETB',
                    'due_date' => (new DateTimeImmutable($issued))->modify("+{$terms} days")->format('Y-m-d'), 'lines' => $lines])['id'];
                if ($submit) {
                    $this->call('POST', "bills/{$id}/submit");
                } elseif ($post) {
                    $this->call('POST', "bills/{$id}/approve");
                }
            };
            $line = fn (string $what, string $qty, string $price, string $acc, ?string $tax) => [
                'description' => $what, 'quantity' => $qty, 'unit_price' => $price, 'account_id' => $account($acc), 'tax_rate_id' => $tax,
            ];

            $bill($farmers, 0.1, 30, 'YCFCU-2291', [$line('Green coffee, Yirgacheffe grade 1 (kg)', '400', '450', '5000', null)]);   // 180,000.00, overdue
            $bill($telecom, 0.35, 15, 'ET-8823140', [$line('Internet and phone lines', '1', '3200', '6300', $vat)]);                   // 3,680.00, overdue
            $bill($telecom, 0.7, 15, 'ET-8869902', [$line('Internet and phone lines', '1', '3200', '6300', $vat)]);                    // 3,680.00
            $bill($packaging, 0.9, 30, 'AP-0457', [$line('Coffee bags, 1 kg, printed', '2000', '12', '6800', $vat)], submit: true);   // awaiting approval
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo suppliers and bills.');
    }

    /** Module 3 sample: two bills paid, one in full and one in part. Added once, to a demo company with no payment made yet. */
    private function addPaymentsMade(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('payments')->where(['company_id' => $company, 'direction' => 'out'])->exists()) {
            return;
        }
        $bills = $owner->table('documents')->where(['company_id' => $company, 'type' => 'bill', 'status' => 'posted'])
            ->whereIn('reference', ['ET-8823140', 'YCFCU-2291'])->get(['id', 'contact_id', 'reference', 'issue_date', 'amount_due'])->keyBy('reference');
        if ($bills->count() < 2) {
            return; // the sample bills were changed by visitors: leave the demo as it is
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $bank = collect($this->call('GET', 'accounts')['data'])->firstWhere('code', '1100')['id'];
            $pay = fn (object $bill, string $amount, string $ref) => $this->call('POST', 'payments-made', [
                'contact_id' => $bill->contact_id, 'account_id' => $bank, 'method' => 'bank_transfer', 'currency' => 'ETB', 'reference' => $ref,
                'payment_date' => min(now()->format('Y-m-d'), (new DateTimeImmutable((string) $bill->issue_date))->modify('+5 days')->format('Y-m-d')),
                'amount' => $amount, 'allocations' => [['bill_id' => $bill->id, 'amount' => $amount]],
            ]);
            $pay($bills['ET-8823140'], (string) $bills['ET-8823140']->amount_due, 'TT-310045');   // in full
            $pay($bills['YCFCU-2291'], '120000.00', 'TT-310046');                                  // in part; the union is withholding-exempt
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo payments made.');
    }

    /** Module 3 sample: a supplier credit for a day of internet outage on Ethio Telecom's open bill. Added once. */
    private function addSupplierCredit(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('documents')->where(['company_id' => $company, 'type' => 'vendor_credit'])->exists()) {
            return;
        }
        $bill = $owner->table('documents')->where(['company_id' => $company, 'type' => 'bill', 'reference' => 'ET-8869902'])
            ->whereIn('status', ['posted', 'part_paid'])->first(['id', 'issue_date']);
        if ($bill === null) {
            return; // the sample bill was paid or changed by visitors
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $lines = $this->call('GET', "bills/{$bill->id}")['lines'];
            $credit = $this->call('POST', "bills/{$bill->id}/credits", [
                'issue_date' => min(now()->format('Y-m-d'), (new DateTimeImmutable((string) $bill->issue_date))->modify('+3 days')->format('Y-m-d')),
                'reference' => 'ET-CR-55120', 'notes' => 'Two days of internet outage credited',
                'lines' => [['description' => 'Outage credit, 2 days', 'quantity' => '1', 'unit_price' => '213.33',
                    'account_id' => $lines[0]['account_id'], 'tax_rate_id' => $lines[0]['tax_rate_id']]],
            ])['id'];
            $this->call('POST', "bills/{$credit}/approve");
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo supplier credit.');
    }

    /** Module 4 sample: two warehouses, three stock items with opening stock at the conversion date, and a service. Added once. */
    private function addInventory(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('items')->where(['company_id' => $company, 'type' => 'inventory'])->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $opening = (string) ($owner->table('companies')->where('id', $company)->value('conversion_date') ?? now()->format('Y-m-d'));
            $accounts = collect($this->call('GET', 'accounts')['data']);
            // 151: a company starts with "Main warehouse"; in the sample it is the roastery, so the sample keeps its two warehouses.
            $main = collect($this->call('GET', 'warehouses')['data'])->first(fn ($w) => $w['is_default'] && $w['name'] === 'Main warehouse');
            $roastery = ($main !== null ? $this->call('PUT', "warehouses/{$main['id']}", ['name' => 'Bole roastery']) : $this->call('POST', 'warehouses', ['name' => 'Bole roastery']))['id'];
            $shop = $this->call('POST', 'warehouses', ['name' => 'Hawassa shop'])['id'];
            $item = fn (array $i) => $this->call('POST', 'items', $i)['id'];
            $roasted = $item(['name' => 'Roasted coffee, Yirgacheffe 1 kg', 'sku' => 'RC-YRG-1K', 'type' => 'inventory', 'unit' => 'bag', 'sale_price' => '1150', 'reorder_point' => '40',
                'income_account_id' => $accounts->firstWhere('code', '4000')['id']]);
            $green = $item(['name' => 'Green coffee, Sidama grade 2', 'sku' => 'GC-SID-2', 'type' => 'inventory', 'unit' => 'kg', 'sale_price' => '780', 'purchase_price' => '450']);
            $bags = $item(['name' => 'Coffee bags, 1 kg, printed', 'sku' => 'PK-BAG-1K', 'type' => 'inventory', 'unit' => 'bag', 'purchase_price' => '12', 'reorder_point' => '500']);
            $item(['name' => 'Coffee ceremony catering (per event)', 'sku' => 'SV-CER', 'type' => 'service', 'sale_price' => '6500', 'income_account_id' => $accounts->firstWhere('code', '4100')['id']]);

            $stock = fn (string $it, string $wh, string $qty, string $cost) => $this->call('POST', 'stock/adjustments', [
                'item_id' => $it, 'warehouse_id' => $wh, 'date' => $opening, 'quantity' => $qty, 'unit_cost' => $cost, 'opening' => true, 'reason' => 'Opening count',
            ]);
            $stock($roasted, $roastery, '180', '640');
            $stock($roasted, $shop, '35', '640');
            $stock($green, $roastery, '900', '450');
            $stock($bags, $roastery, '1200', '12');
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo items and opening stock.');
    }

    /** Module 3 sample: expenses paid on the spot, from cash and from the bank. Added once. */
    private function addExpenses(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('documents')->where(['company_id' => $company, 'type' => 'expense'])->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $day = $this->dayIn($today, (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start']);
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];
            $vat = collect($this->call('GET', 'tax-rates')['data'])->firstWhere('code', 'VAT15')['id'];
            $fuel = $this->call('POST', 'suppliers', ['name' => 'TotalEnergies Bole', 'default_expense_account_id' => $account('6400')])['id'];
            $power = $this->call('POST', 'suppliers', ['name' => 'Ethiopian Electric Utility', 'tax_id' => '0000011223', 'default_expense_account_id' => $account('6200')])['id'];

            $expense = fn (string $contact, float $f, string $from, string $method, string $ref, string $what, string $price, string $acc) => $this->call('POST', 'expenses', [
                'contact_id' => $contact, 'paid_from_account_id' => $account($from), 'payment_method' => $method, 'reference' => $ref,
                'issue_date' => $day($f), 'currency' => 'ETB',
                'lines' => [['description' => $what, 'quantity' => '1', 'unit_price' => $price, 'account_id' => $account($acc), 'tax_rate_id' => $vat]],
            ]);
            $expense($fuel, 0.5, '1000', 'cash', 'TE-44871', 'Diesel for the delivery van', '4200', '6400');
            $expense($power, 0.85, '1100', 'mobile_money', 'EEU-2027-118834', 'Electricity, roastery', '6800', '6200');
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo expenses.');
    }

    /**
     * Module 5 sample: the bank's statement for the sample window. It carries the bank side of what is already in the
     * books (to match), and the charges and interest only the bank knew about (to categorise). One charge is categorised
     * already, so every tab has a line. Imported once.
     */
    private function addStatement(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('bank_transactions')->where('company_id', $company)->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $bank = $accounts->firstWhere('code', '1100')['id'] ?? null;
            if ($bank === null) {
                return;
            }
            $register = $this->call('GET', "bank-accounts/{$bank}/register?from={$today->modify('-85 days')->format('Y-m-d')}&to={$today->format('Y-m-d')}");
            $rows = ['Txn Date,Particulars,Reference,Debit,Credit'];
            $n = 0;
            foreach ($register['lines'] as $line) {
                $what = mb_strtoupper(trim(($line['contact'] ? "TRF {$line['contact']} " : '') . ($line['memo'] ?? $line['description'] ?? '')));
                $rows[] = implode(',', [(new DateTimeImmutable($line['date']))->format('d/m/Y'), '"' . str_replace('"', "'", Str::limit($what, 60, '')) . '"',
                    'FT' . $today->format('y') . sprintf('%06d', 310000 + ++$n), $line['out'] === '0.00' ? '' : $line['out'], $line['in'] === '0.00' ? '' : $line['in']]);
            }
            $charge = $today->modify('-20 days')->format('d/m/Y');
            $rows[] = "{$charge},SERVICE CHARGE MONTHLY,,25.00,";
            $rows[] = "{$charge},SMS ALERT CHARGE,,2.50,";
            $rows[] = "{$today->modify('-3 days')->format('d/m/Y')},INTEREST ON SAVINGS,,,48.12";
            $this->call('POST', "bank-accounts/{$bank}/statements", ['csv' => implode("\n", $rows) . "\n", 'file_name' => 'cbe-statement.csv']);

            $charges = $accounts->firstWhere('system_key', 'bank_charges')['id'] ?? null;
            $service = collect($this->call('GET', "bank-accounts/{$bank}/statement-lines")['data'])->firstWhere('description', 'SERVICE CHARGE MONTHLY');
            if ($charges !== null && $service !== null) {
                $this->call('POST', "statement-lines/{$service['id']}/categorise", ['account_id' => $charges, 'memo' => 'Monthly account fee']);
            }
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo bank statement.');
    }

    /** Sample books inside the current fiscal year: opening balances, customers, invoices in every state, payments. */
    /**
     * What a business plans before it posts: a quote and a sales order, a
     * purchase order, a cash sale, a wholesale price list, a monthly recurring journal, a supplier payment scheduled for
     * next week, an expense claim, a purchase request, and a budget for the year. Added once, to a demo company with no
     * budget yet.
     */
    private function addPlans(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('budgets')->where('company_id', $company)->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $yearStart = (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start'];
            $day = $this->dayIn($today, $yearStart);
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];
            // Suppliers charge VAT whatever the company's registration; the company charges it only when registered.
            $vatIn = collect($this->call('GET', 'tax-rates')['data'])->firstWhere('code', 'VAT15')['id'];
            $vat = $this->salesRate($vatIn, $yearStart);
            $customers = collect($this->call('GET', 'customers')['data']);
            $suppliers = collect($this->call('GET', 'suppliers')['data']);
            $customer = fn (string $name): string => $customers->firstWhere('name', $name)['id'];
            $supplier = fn (string $name): string => $suppliers->firstWhere('name', $name)['id'];
            $line = fn (string $what, string $qty, string $price, string $acc, bool $purchase = false) => [
                'description' => $what, 'quantity' => $qty, 'unit_price' => $price, 'account_id' => $account($acc), 'tax_rate_id' => $purchase ? $vatIn : $vat,
            ];

            // Sales: a quote for a new hotel order, an order from the supermarket, and a cash sale over the counter.
            $this->call('POST', 'quotes', ['contact_id' => $customer('Sheger Grand Hotel'), 'issue_date' => $day(0.85), 'currency' => 'ETB',
                'due_date' => $today->modify('+14 days')->format('Y-m-d'), 'lines' => [$line('Roasted coffee, Yirgacheffe 1 kg (monthly supply)', '50', '1100', '4000')]]);
            $this->call('POST', 'sales-orders', ['contact_id' => $customer('Ethio Retail Supermarkets'), 'issue_date' => $day(0.9), 'currency' => 'ETB',
                'lines' => [$line('Ground coffee 500 g', '200', '320', '4000')]]);
            $this->call('POST', 'sales-receipts', ['contact_id' => $customer('Tomoca Café Bole'), 'paid_from_account_id' => $account('1100'), 'payment_method' => 'cash',
                'issue_date' => $day(0.92), 'currency' => 'ETB', 'lines' => [$line('Roasted coffee, Yirgacheffe 1 kg', '5', '1150', '4000')]]);
            $this->call('POST', 'price-lists', ['name' => 'Wholesale', 'notes' => 'Cafes and hotels buying 20 kg or more a month']);

            // Purchases: an order for packaging, a request for cups from the shop, and the telephone bill paid next week.
            // The bags the roastery keeps in stock, to be received there: a line of the product, quantity and price kept.
            $bags = collect($this->call('GET', 'items')['data'])->firstWhere('sku', 'PK-BAG-1K')['id'];
            $roastery = collect($this->call('GET', 'warehouses')['data'])->firstWhere('name', 'Bole roastery')['id'];
            $this->call('POST', 'purchase-orders', ['contact_id' => $supplier('Addis Packaging PLC'), 'issue_date' => $day(0.88), 'currency' => 'ETB', 'reference' => 'PO-REQ-88',
                'warehouse_id' => $roastery, 'lines' => [[...$line('Coffee bags, 1 kg, printed', '3000', '12', '6800', purchase: true), 'item_id' => $bags]]]);
            // A requisition (132) as the shop writes it: from the usual packaging supplier, each line what it is bought as, submitted.
            $this->call('POST', 'purchase-requisitions', ['reason' => 'Takeaway cups for the Hawassa shop', 'contact_id' => $supplier('Addis Packaging PLC'),
                'currency' => 'ETB', 'needed_by' => $today->modify('+10 days')->format('Y-m-d'), 'submit' => true, 'lines' => [
                    ['description' => 'Paper cups, box of 1,000', 'quantity' => '4', 'unit_price' => '350', 'account_id' => $account('6800')],
                    ['description' => 'Napkins, pack of 500', 'quantity' => '10', 'unit_price' => '25', 'account_id' => $account('6800')],
                ]]);
            $issued = $day(0.93);
            $bill = $this->call('POST', 'bills', ['contact_id' => $supplier('Ethio Telecom'), 'issue_date' => $issued, 'reference' => 'ET-8901177', 'currency' => 'ETB',
                'due_date' => (new DateTimeImmutable($issued))->modify('+15 days')->format('Y-m-d'), 'lines' => [$line('Internet and phone lines', '1', '3200', '6300', purchase: true)]])['id'];
            $this->call('POST', "bills/{$bill}/approve");
            $this->call('POST', 'scheduled-payments', ['contact_id' => $supplier('Ethio Telecom'), 'account_id' => $account('1100'), 'currency' => 'ETB',
                'pay_on' => $today->modify('+7 days')->format('Y-m-d'), 'method' => 'bank_transfer', 'bills' => [['bill_id' => $bill, 'amount' => '3680.00']]]);
            $this->call('POST', 'expense-claims', ['issue_date' => $day(0.94), 'notes' => 'Visit to the Sidama washing stations', 'lines' => [
                ['description' => 'Bus to Hawassa and back', 'amount' => '900', 'account_id' => $account('6400')],
                ['description' => 'Lunch with the cooperative', 'amount' => '640', 'account_id' => $account('6400')],
            ]]);

            // The books: warehouse rent accrued each month, and a budget for the year.
            $this->call('POST', 'recurring-journals', ['name' => 'Warehouse rent', 'memo' => 'Warehouse rent for the month', 'frequency' => 'monthly',
                'next_on' => $today->modify('first day of next month')->format('Y-m-d'), 'ends_on' => null,
                'lines' => [['account_id' => $account('6100'), 'debit' => '25000.00'], ['account_id' => $account('1100'), 'credit' => '25000.00']]]);
            $year = $this->call('GET', 'budgets')['years'][1];
            $budget = $this->call('POST', 'budgets', ['name' => "Budget {$year['label']}", 'fiscal_year_start' => $year['start']])['id'];
            $every = fn (string $amount) => array_fill(0, 12, $amount);
            $this->call('PUT', "budgets/{$budget}", ['lines' => [
                ['account_id' => $account('4000'), 'amounts' => $every('150000.00')],
                ['account_id' => $account('4100'), 'amounts' => $every('12000.00')],
                ['account_id' => $account('5000'), 'amounts' => $every('70000.00')],
                ['account_id' => $account('6100'), 'amounts' => $every('25000.00')],
                ['account_id' => $account('6300'), 'amounts' => $every('3500.00')],
            ]]);
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo quote, orders, cash sale, plans and budget.');
    }

    /**
     * The register and the warehouse at work: the roaster on the fixed asset register, the Hawassa shop's lease, part of
     * the supermarket's order delivered and part of the packaging order received. Added once, keyed on the asset.
     */
    private function addOperations(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('fixed_assets')->where('company_id', $company)->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $day = $this->dayIn($today, (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start']);
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];

            $this->call('POST', 'fixed-assets', ['code' => 'RST-01', 'name' => 'Coffee roaster, 15 kg batch', 'asset_account_id' => $account('1500'),
                'depreciation_account_id' => $account('1590'), 'expense_account_id' => $account('6700'), 'acquired_on' => $day(0.05), 'cost' => '1850000',
                'method' => 'straight_line', 'useful_life_months' => 120]);
            $this->call('POST', 'leases', ['code' => 'L-HWS', 'name' => 'Hawassa shop premises', 'kind' => 'operating', 'starts_on' => $day(0.05),
                'months' => 24, 'payment' => '18000', 'expense_account_id' => $account('6100')]);

            // 20 of the 60 bags of roasted coffee the supermarket ordered leave the roastery.
            $roasted = collect($this->call('GET', 'items')['data'])->firstWhere('sku', 'RC-YRG-1K')['id'];
            $roastery = collect($this->call('GET', 'warehouses')['data'])->firstWhere('name', 'Bole roastery')['id'];
            $customer = collect($this->call('GET', 'customers')['data'])->firstWhere('name', 'Ethio Retail Supermarkets')['id'];
            $order = $this->call('POST', 'sales-orders', ['contact_id' => $customer, 'issue_date' => $day(0.95), 'currency' => 'ETB', 'warehouse_id' => $roastery,
                'lines' => [['description' => 'Roasted coffee, Yirgacheffe 1 kg', 'quantity' => '60', 'unit_price' => '1100', 'account_id' => $account('4000'), 'item_id' => $roasted]]]);
            $this->call('POST', "sales-orders/{$order['id']}/accept");
            // The roastery delivers orders in parts, so it records delivery notes (153: off for a new company).
            $this->call('PUT', 'company', ['version' => $this->call('GET', 'company')['version'], 'delivery_notes' => true]);
            $this->call('POST', "sales-orders/{$order['id']}/deliver", ['delivered_on' => $day(0.97), 'reference' => 'WB-0412',
                'lines' => [['line_id' => $order['lines'][0]['id'], 'quantity' => '20']]]);

            // 1,000 of the 3,000 printed bags on order arrive.
            // (Not from the list: it shows a period, and the order may be older than its default. An order keeps no reference.)
            $po = $owner->table('documents as d')->join('contacts as c', 'c.id', '=', 'd.contact_id')
                ->where(['d.company_id' => $company, 'd.type' => 'purchase_order', 'c.name' => 'Addis Packaging PLC'])->value('d.id');
            if ($po !== null) {
                $lines = $this->call('GET', "purchase-orders/{$po}")['lines'];
                $this->call('POST', "purchase-orders/{$po}/issue");
                $this->call('POST', "purchase-orders/{$po}/receive", ['received_on' => $day(0.98), 'reference' => 'APP-DN-3310',
                    'lines' => [['line_id' => $lines[0]['id'], 'quantity' => '1000']]]);
            }
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo fixed asset, lease, delivery and goods received.');
    }

    /**
     * The checks a bookkeeper runs: a hotel's payment made twice and refunded, the bank account reconciled to an early
     * statement, the wallet's statement half ticked, last month's VAT return filed, and a large accrual waiting for someone else to approve it (journals above
     * 500,000 need approval). Added once, keyed on the reconciliation.
     */
    private function addControls(ConnectionInterface $owner, string $company, callable $say): void
    {
        if ($owner->table('reconciliations')->where('company_id', $company)->exists()) {
            return;
        }
        $user = $this->sampleUser($owner);
        $this->token = $user->createToken('demo-setup', ['*'], now()->addMinutes(30))->plainTextToken;
        $this->company = $company;

        try {
            $today = new DateTimeImmutable('today');
            $day = $this->dayIn($today, (new FiscalCalendar('gregorian', 7))->yearContaining($today)['start']);
            $accounts = collect($this->call('GET', 'accounts')['data']);
            $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];
            $bank = $account('1100');

            // The hotel paid an invoice twice; the second payment goes back to it. Left unallocated on purpose, as a credit
            // until the refund, so the API's question about money left over is answered (UnallocatedMoney).
            $hotel = collect($this->call('GET', 'customers')['data'])->firstWhere('name', 'Sheger Grand Hotel')['id'];
            $twice = $this->call('POST', 'payments-received', ['contact_id' => $hotel, 'account_id' => $bank, 'payment_date' => $day(0.62),
                'method' => 'bank_transfer', 'reference' => 'SGH-TT-7781', 'currency' => 'ETB', 'amount' => '5000.00',
                'acknowledge' => [UnallocatedMoney::KIND]])['id'];
            $this->call('POST', 'refunds/customer', ['contact_id' => $hotel, 'account_id' => $bank, 'payment_date' => $day(0.64), 'method' => 'bank_transfer',
                'reference' => 'Paid twice, returned', 'currency' => 'ETB', 'amount' => '5000.00', 'payment_id' => $twice]);

            // The bank account reconciled to its statement of the first weeks: every entry to that day ticked.
            $work = $this->call('POST', "bank-accounts/{$bank}/reconciliations", ['statement_date' => $day(0.35), 'ending_balance' => '0.00']);
            $work = $this->call('PUT', "reconciliations/{$work['id']}", ['cleared' => array_column($work['lines'], 'journal_line_id')]);
            $work = $this->call('PUT', "reconciliations/{$work['id']}", ['ending_balance' => $work['cleared_balance']]);
            if ($work['difference'] === '0.00') {
                $this->call('POST', "reconciliations/{$work['id']}/complete");
            }

            // The mobile money wallet, half way through its statement: two entries ticked, the last not on it yet.
            $wallet = $account('1150');
            $move = fn (float $f, string $from, string $to, string $amount, string $memo) => $this->call('POST', 'banking/transfers',
                ['date' => $day($f), 'from_account_id' => $from, 'to_account_id' => $to, 'amount' => $amount, 'memo' => $memo]);
            $move(0.5, $bank, $wallet, '12000.00', 'Top up for deliveries');
            $move(0.6, $wallet, $account('1000'), '3000.00', 'Cash drawn at an agent');
            $move(0.86, $bank, $wallet, '5000.00', 'Top up for deliveries');
            $work = $this->call('POST', "bank-accounts/{$wallet}/reconciliations", ['statement_date' => $day(0.9), 'ending_balance' => '9000.00']);
            $this->call('PUT', "reconciliations/{$work['id']}", ['cleared' => collect($work['lines'])->whereIn('amount', ['12000.00', '-3000.00'])->pluck('journal_line_id')->all()]);

            // Journals above 500,000 wait for someone else's approval: the year's audit fee, accrued.
            $version = $this->call('GET', 'company')['version'];
            $this->call('PUT', 'company', ['version' => $version, 'approval' => ['journal_above' => '500000.00']]);
            $this->call('POST', 'journal-entries', ['date' => $day(0.9), 'memo' => "Audit fee for the year, accrued", 'lines' => [
                ['account_id' => $account('6900'), 'debit' => '650000.00'],
                ['account_id' => $account('2100'), 'credit' => '650000.00'],
            ]]);

            // Last month's VAT, filed with the revenue authority.
            $month = $today->modify('first day of last month');
            $this->call('POST', 'tax-returns', ['kind' => 'vat', 'period_start' => $month->format('Y-m-d'),
                'period_end' => $month->modify('last day of this month')->format('Y-m-d'), 'filed_on' => $today->format('Y-m-d'), 'reference' => 'ERCA-VAT-'.$month->format('Ym')]);
        } finally {
            $user->tokens()->where('name', 'demo-setup')->delete();
        }
        $say('Added the demo refund, reconciliation, VAT return and journal awaiting approval.');
    }

    private function books(DateTimeImmutable $today, DateTimeImmutable $fiscalStart): void
    {
        $day = $this->dayIn($today, $fiscalStart);

        $accounts = collect($this->call('GET', 'accounts')['data']);
        $account = fn (string $code): string => $accounts->firstWhere('code', $code)['id'];
        $tax = collect($this->call('GET', 'tax-rates')['data']);
        $vat = $this->salesRate($tax->firstWhere('code', 'VAT15')['id'], $fiscalStart);
        $zero = $this->salesRate($tax->firstWhere('code', 'VAT0')['id'], $fiscalStart);

        $this->call('PUT', 'opening-balances', ['lines' => [
            ['account_id' => $account('1100'), 'debit' => '420000.00'],
            ['account_id' => $account('1000'), 'debit' => '15000.00'],
            ['account_id' => $account('3000'), 'credit' => '435000.00'],
        ]]);

        $hq = $this->call('POST', 'dimensions', ['kind' => 'location', 'code' => 'ADD', 'name' => 'Addis Ababa head office'])['id'];
        $this->call('POST', 'dimensions', ['kind' => 'location', 'code' => 'HWS', 'name' => 'Hawassa branch']);
        $this->call('POST', 'dimensions', ['kind' => 'project', 'code' => 'EXP', 'name' => 'Export season']);

        $this->call('PUT', 'currencies', ['currency' => 'USD', 'enabled' => true]);
        $this->call('POST', 'exchange-rates', ['currency' => 'USD', 'rate_date' => $day(0.6), 'rate' => '128.450000']);

        $customer = fn (array $c): string => $this->call('POST', 'customers', $c)['id'];
        $hotel = $customer(['name' => 'Sheger Grand Hotel', 'tax_id' => '0012345678', 'email' => 'accounts@sheger-hotel.example', 'payment_terms_days' => 30, 'credit_limit' => '120000.00']);
        $cafe = $customer(['name' => 'Tomoca Café Bole', 'payment_terms_days' => 15]);
        $retail = $customer(['name' => 'Ethio Retail Supermarkets', 'tax_id' => '0023456789', 'payment_terms_days' => 30, 'credit_limit' => '40000.00']);
        $venue = $customer(['name' => 'Addis Conference Centre', 'payment_terms_days' => 30]);
        $export = $customer(['name' => 'Hamburg Kaffee Import GmbH', 'currency' => 'USD', 'payment_terms_days' => 45]);

        $line = fn (string $what, string $qty, string $price, string $acc, ?string $rate) => [
            'description' => $what, 'quantity' => $qty, 'unit_price' => $price, 'account_id' => $account($acc), 'tax_rate_id' => $rate,
        ];
        $invoice = function (string $contact, float $f, int $terms, array $lines, string $currency = 'ETB', bool $post = true) use ($day): string {
            $issued = $day($f);
            $id = $this->call('POST', 'invoices', ['contact_id' => $contact, 'issue_date' => $issued, 'currency' => $currency,
                'due_date' => (new DateTimeImmutable($issued))->modify("+{$terms} days")->format('Y-m-d'), 'lines' => $lines])['id'];
            if ($post) {
                $this->call('POST', "invoices/{$id}/approve");
            }

            return $id;
        };
        $pay = fn (string $contact, float $f, string $method, string $amount, string $inv) => $this->call('POST', 'payments-received', [
            'contact_id' => $contact, 'account_id' => $account('1100'), 'payment_date' => $day($f), 'method' => $method,
            'currency' => 'ETB', 'amount' => $amount, 'allocations' => [['invoice_id' => $inv, 'amount' => $amount]],
        ]);

        $i1 = $invoice($hotel, 0.05, 30, [$line('Roasted coffee, Yirgacheffe 1 kg', '40', '1150', '4000', $vat)]);          // 52,900.00
        $pay($hotel, 0.30, 'bank_transfer', (string) $this->call('GET', "invoices/{$i1}")['total'], $i1);   // paid in full (52,900.00 with VAT)
        $i2 = $invoice($cafe, 0.15, 15, [$line('Green coffee, Sidama grade 2 (kg)', '25', '780', '4000', $vat)]);          // 22,425.00
        $pay($cafe, 0.40, 'mobile_money', '10000.00', $i2);
        $invoice($retail, 0.25, 30, [$line('Ground coffee 500 g', '120', '320', '4000', $vat)]);                           // 44,160.00, overdue
        $i4 = $invoice($venue, 0.45, 30, [$line('Coffee ceremony catering (per event)', '3', '6500', '4100', $vat)]);    // 22,425.00
        $credit = $this->call('POST', "invoices/{$i4}/credit-notes", ['issue_date' => $day(0.55), 'notes' => 'One event cancelled',
            'lines' => [$line('Coffee ceremony catering, cancelled event', '1', '6500', '4100', $vat)]])['id'];
        $this->call('POST', "invoices/{$credit}/approve");
        $invoice($export, 0.6, 45, [$line('Green coffee export, Guji natural (kg)', '600', '6.40', '4000', $zero)], 'USD'); // 3,840.00 USD
        $invoice($hotel, 0.8, 30, [$line('Roasted coffee, Yirgacheffe 1 kg', '30', '1150', '4000', $vat)]);                // 39,675.00
        $invoice($cafe, 0.95, 15, [$line('Green coffee, Sidama grade 2 (kg)', '40', '780', '4000', $vat)], post: false);   // draft

        $this->call('POST', 'journal-entries', ['date' => $day(0.5), 'memo' => 'Warehouse rent', 'lines' => [
            ['account_id' => $account('6100'), 'debit' => '25000.00', 'location_id' => $hq],
            ['account_id' => $account('1100'), 'credit' => '25000.00'],
        ]]);
    }

    /** One API request as the demo owner, through the full middleware stack. Anything but success stops the setup. */
    /**
     * 120: a VAT rate for the sample sales, only when the company is registered for VAT from the start of the sample
     * year (a test company may not be): otherwise the samples are sold without VAT, as the company itself would be.
     */
    private function salesRate(?string $rate, DateTimeImmutable $from): ?string
    {
        $company = $this->call('GET', 'company');
        $since = $company['vat_registered_on'] ?? null;

        return ($company['vat_registered'] ?? false) && ($since === null || $since <= $from->format('Y-m-d')) ? $rate : null;
    }

    private function call(string $method, string $uri, array $body = [], bool $company = true): array
    {
        $server = ['HTTP_ACCEPT' => 'application/json', 'CONTENT_TYPE' => 'application/json', 'HTTP_AUTHORIZATION' => 'Bearer ' . $this->token, 'REMOTE_ADDR' => '127.0.0.1'];
        if ($company) {
            $server['HTTP_X_COMPANY_ID'] = $this->company;
        }
        $request = Request::create('/api/v1/' . $uri, $method, [], [], [], $server, $body === [] ? null : json_encode($body, JSON_THROW_ON_ERROR));
        $response = $this->kernel->handle($request);
        $this->kernel->terminate($request, $response);
        app('auth')->forgetGuards();

        if ($response->getStatusCode() >= 300) {
            throw new RuntimeException("Demo setup: {$method} {$uri} answered {$response->getStatusCode()}: " . Str::limit((string) $response->getContent(), 400));
        }

        return (array) json_decode((string) $response->getContent(), true);
    }
}
