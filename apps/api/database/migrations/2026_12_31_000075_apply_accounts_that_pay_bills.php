<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/152_accounts_that_pay_bills.sql: the balance sheet accounts an owner or admin marks as ones that can pay bills. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('152_accounts_that_pay_bills.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
