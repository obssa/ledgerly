<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/170_deposits_any_currency.sql: a bank deposit is in its account's currency, at a rate. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('170_deposits_any_currency.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are not rolled back. Restore from backup instead.');
    }
};
