<?php

use App\Support\SchemaSql;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Applies database/schema/137_foreign_accounts.sql: only money-like accounts are kept in another currency, and a line on one carries that currency or no foreign amount. */
return new class extends Migration
{
    public function up(): void
    {
        DB::unprepared(SchemaSql::load('137_foreign_accounts.sql'));
    }

    public function down(): void
    {
        throw new RuntimeException('Ledger rules are never rolled back. Restore from backup instead.');
    }
};
